/**
 * Minimal zero-dependency MQTT v3.1.1 over WSS relay client.
 * Provides NAT/firewall-proof fallback whenever direct WebRTC P2P ICE stalls
 * behind symmetric NAT, mobile CGNAT, or strict firewalls.
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function encodeMqttString(str: string): Uint8Array {
  const bytes = textEncoder.encode(str);
  const out = new Uint8Array(2 + bytes.length);
  out[0] = (bytes.length >> 8) & 0xff;
  out[1] = bytes.length & 0xff;
  out.set(bytes, 2);
  return out;
}

export function encodeRemainingLength(len: number): Uint8Array {
  const bytes: number[] = [];
  let rem = len;
  do {
    let digit = rem % 128;
    rem = Math.floor(rem / 128);
    if (rem > 0) digit |= 0x80;
    bytes.push(digit);
  } while (rem > 0);
  return new Uint8Array(bytes);
}

export function buildMqttConnectPacket(clientId: string): Uint8Array {
  const proto = encodeMqttString('MQTT');
  const vh = new Uint8Array(proto.length + 4);
  vh.set(proto, 0);
  vh[proto.length] = 4; // Protocol level 4 (3.1.1)
  vh[proto.length + 1] = 2; // Clean session
  vh[proto.length + 2] = 0; // Keepalive MSB
  vh[proto.length + 3] = 45; // Keepalive 45s

  const pl = encodeMqttString(clientId);
  const rem = encodeRemainingLength(vh.length + pl.length);
  const pkt = new Uint8Array(1 + rem.length + vh.length + pl.length);
  pkt[0] = 0x10;
  pkt.set(rem, 1);
  pkt.set(vh, 1 + rem.length);
  pkt.set(pl, 1 + rem.length + vh.length);
  return pkt;
}

export function buildMqttSubscribePacket(packetId: number, topic: string): Uint8Array {
  const vh = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
  const t = encodeMqttString(topic);
  const pl = new Uint8Array(t.length + 1);
  pl.set(t, 0);
  pl[t.length] = 0; // QoS 0

  const rem = encodeRemainingLength(vh.length + pl.length);
  const pkt = new Uint8Array(1 + rem.length + vh.length + pl.length);
  pkt[0] = 0x82;
  pkt.set(rem, 1);
  pkt.set(vh, 1 + rem.length);
  pkt.set(pl, 1 + rem.length + vh.length);
  return pkt;
}

export function buildMqttPublishPacket(topic: string, payloadText: string): Uint8Array {
  const t = encodeMqttString(topic);
  const p = textEncoder.encode(payloadText);
  const rem = encodeRemainingLength(t.length + p.length);
  const pkt = new Uint8Array(1 + rem.length + t.length + p.length);
  pkt[0] = 0x30; // PUBLISH QoS 0
  pkt.set(rem, 1);
  pkt.set(t, 1 + rem.length);
  pkt.set(p, 1 + rem.length + t.length);
  return pkt;
}

export interface ParsedMqttPublish {
  topic: string;
  payload: string;
}

/**
 * Decodes complete MQTT packets from an arbitrary incoming byte buffer,
 * returning parsed PUBLISH messages plus any leftover trailing bytes.
 */
export function parseMqttPackets(buffer: Uint8Array): {
  connack: boolean;
  publishes: ParsedMqttPublish[];
  rest: Uint8Array;
} {
  let offset = 0;
  let connack = false;
  const publishes: ParsedMqttPublish[] = [];

  while (offset < buffer.length) {
    const header = buffer[offset];
    const packetType = header >> 4;
    const qos = (header >> 1) & 0x03;

    // Decode variable remaining length
    let multiplier = 1;
    let remLen = 0;
    let pos = offset + 1;
    let lenDone = false;
    while (pos < buffer.length) {
      const encodedByte = buffer[pos++];
      remLen += (encodedByte & 127) * multiplier;
      if ((encodedByte & 128) === 0) {
        lenDone = true;
        break;
      }
      multiplier *= 128;
      if (multiplier > 128 * 128 * 128) break;
    }

    if (!lenDone || pos + remLen > buffer.length) {
      break; // Wait for more bytes
    }

    const bodyStart = pos;
    const bodyEnd = pos + remLen;

    if (packetType === 2) {
      connack = true;
    } else if (packetType === 3) {
      const topicLen = (buffer[bodyStart] << 8) | buffer[bodyStart + 1];
      const topicStart = bodyStart + 2;
      const topicEnd = topicStart + topicLen;
      const topic = textDecoder.decode(buffer.subarray(topicStart, topicEnd));
      const payloadStart = qos > 0 ? topicEnd + 2 : topicEnd;
      const payload = textDecoder.decode(buffer.subarray(payloadStart, bodyEnd));
      publishes.push({ topic, payload });
    }

    offset = bodyEnd;
  }

  return {
    connack,
    publishes,
    rest: buffer.slice(offset),
  };
}

const BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://test.mosquitto.org:8081',
];

export class WssRelayClient {
  private ws: WebSocket | null = null;
  private rxBuffer: Uint8Array = new Uint8Array(0);
  private pingTimer: number | null = null;
  private brokerIdx = 0;
  private closed = false;
  public ready = false;

  private subTopic: string;
  private pubTopic: string;
  private onMessage: (data: unknown) => void;
  private onReady: () => void;

  constructor(
    subTopic: string,
    pubTopic: string,
    onMessage: (data: unknown) => void,
    onReady: () => void
  ) {
    this.subTopic = subTopic;
    this.pubTopic = pubTopic;
    this.onMessage = onMessage;
    this.onReady = onReady;
    this.connectNextBroker();
  }

  private connectNextBroker(): void {
    if (this.closed || this.brokerIdx >= BROKERS.length) return;
    const url = BROKERS[this.brokerIdx];
    const ws = new WebSocket(url, 'mqtt');
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    const connectGuard = window.setTimeout(() => {
      if (!this.ready && !this.closed && this.ws === ws) {
        try {
          ws.close();
        } catch {
          // Ignore
        }
        this.brokerIdx += 1;
        this.connectNextBroker();
      }
    }, 3000);

    ws.onopen = () => {
      if (this.closed || this.ws !== ws) return;
      const cid = `laz-${Math.random().toString(36).slice(2, 10)}`;
      ws.send(buildMqttConnectPacket(cid));
    };

    ws.onmessage = (ev) => {
      if (this.closed || this.ws !== ws) return;
      const chunk = new Uint8Array(ev.data as ArrayBuffer);
      const merged = new Uint8Array(this.rxBuffer.length + chunk.length);
      merged.set(this.rxBuffer, 0);
      merged.set(chunk, this.rxBuffer.length);

      const parsed = parseMqttPackets(merged);
      this.rxBuffer = parsed.rest;

      if (parsed.connack && !this.ready) {
        clearTimeout(connectGuard);
        this.ready = true;
        ws.send(buildMqttSubscribePacket(1, this.subTopic));
        this.startKeepAlive();
        this.onReady();
      }

      for (const pub of parsed.publishes) {
        try {
          const obj = JSON.parse(pub.payload);
          this.onMessage(obj);
        } catch {
          // Ignore malformed JSON
        }
      }
    };

    ws.onerror = () => {
      clearTimeout(connectGuard);
      if (!this.ready && !this.closed && this.ws === ws) {
        this.brokerIdx += 1;
        this.connectNextBroker();
      }
    };

    ws.onclose = () => {
      clearTimeout(connectGuard);
    };
  }

  private startKeepAlive(): void {
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    this.pingTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        // MQTT PINGREQ
        this.ws.send(new Uint8Array([0xc0, 0x00]));
      }
    }, 22000);
  }

  public publish(obj: unknown): void {
    if (!this.ready || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(buildMqttPublishPacket(this.pubTopic, JSON.stringify(obj)));
  }

  public close(): void {
    this.closed = true;
    this.ready = false;
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    try {
      this.ws?.close();
    } catch {
      // Ignore
    }
    this.ws = null;
  }
}
