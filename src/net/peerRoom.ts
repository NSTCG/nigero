import Peer, { DataConnection } from 'peerjs';
import { MonsterAIState } from '../types';
import { WssRelayClient } from './wssRelay';

export type PeerRole = 'none' | 'host' | 'guest';

export type HandPoseNet = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
]; // [px, py, pz, qx, qy, qz, qw, trigger01]

export interface HostSnapshotMsg {
  type: 'snapshot';
  t: number;
  levelTimeRemaining: number;
  levelElapsedSec: number;
  hasKey: boolean;
  exitDiscovered: boolean;
  authProgress: number;
  escaping?: boolean;
  boardedBoat?: boolean;
  monster: {
    x: number;
    z: number;
    yaw: number;
    state: MonsterAIState;
    enraged: boolean;
    screamTimer: number;
  };
  p1: {
    x: number;
    z: number;
    yaw: number;
    pitch?: number;
    lHand?: HandPoseNet;
    rHand?: HandPoseNet;
    alive: boolean;
    downed: boolean;
    bleedTimer: number;
    hidingSpotId: string | null;
    scanningExit: boolean;
    discoveredCells: string[];
  };
  p2State: {
    alive: boolean;
    downed: boolean;
    bleedTimer: number;
    hidingSpotId: string | null;
    invulnTimer: number;
  };
  shelves: { id: string; opened: boolean; keyTaken: boolean }[];
  hidingSpots: { id: string; occupants: number[] }[];
}

export interface GuestStateMsg {
  type: 'guest-state';
  x: number;
  z: number;
  yaw: number;
  pitch?: number;
  lHand?: HandPoseNet;
  rHand?: HandPoseNet;
  scanningExit: boolean;
  watchRaised: boolean;
  discoveredCells: string[];
  revivingMate: boolean;
}

export type NetMessage =
  | { type: 'hello'; name: string }
  | { type: 'bc-ping'; role: PeerRole; name: string }
  | { type: 'relay-hello'; name: string }
  | { type: 'relay-ack'; name: string }
  | { type: 'start-level'; level: number; seed: number; teamName: string }
  | { type: 'guest-interact' }
  | { type: 'toast'; msg: string; duration?: number }
  | {
      type: 'sound';
      event: 'detect' | 'hit' | 'revive' | 'key' | 'exit' | 'shelf' | 'victory';
      prox?: number;
    }
  | {
      type: 'level-complete';
      level: number;
      levelMs: number;
      totalRunTimeMs: number;
      levelsCleared: number;
      teamName: string;
    }
  | { type: 'game-over'; title: string; reason: string }
  | { type: 'return-menu' }
  | HostSnapshotMsg
  | GuestStateMsg;

const PEER_PREFIX = 'lazarus-lab-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeRoomCode(len = 5): string {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

/**
 * Triple-Transport Room Manager:
 * 1) BroadcastChannel (instant same-browser tabs)
 * 2) PeerJS WebRTC P2P (direct UDP when NAT allows)
 * 3) WSS Cloud Relay fallback (auto-activates within ~3.2s if WebRTC ICE stalls
 *    in "Negotiating P2P WebRTC..." behind symmetric NAT / cellular / firewalls)
 */
export class PeerRoomManager {
  public role: PeerRole = 'none';
  public roomCode = '';
  public connected = false;
  public guestName = 'PLAYER 2';

  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private bc: BroadcastChannel | null = null;
  private relay: WssRelayClient | null = null;
  private transport: 'none' | 'peerjs' | 'broadcast' | 'relay' = 'none';

  private connectTimeoutId: number | null = null;
  private relayFallbackTimerId: number | null = null;
  private relayPingIntervalId: number | null = null;
  private bcPingIntervalId: number | null = null;
  private myName = 'PLAYER';

  private onMessageCb: ((msg: NetMessage) => void) | null = null;
  private onStatusCb:
    | ((status: string, isReady: boolean, isError?: boolean) => void)
    | null = null;
  private onRoomCodeCb: ((code: string) => void) | null = null;

  public setCallbacks(
    onMessage: (msg: NetMessage) => void,
    onStatus: (status: string, isReady: boolean, isError?: boolean) => void,
    onRoomCode?: (code: string) => void
  ): void {
    this.onMessageCb = onMessage;
    this.onStatusCb = onStatus;
    this.onRoomCodeCb = onRoomCode ?? null;
  }

  public getSendIntervalSec(): number {
    return this.transport === 'relay' ? 0.066 : 0.04;
  }

  private getPeerOptions() {
    return {
      debug: 1,
      config: {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
          { urls: 'stun:stun2.l.google.com:19302' },
          { urls: 'stun:stun.cloudflare.com:3478' },
        ],
        iceCandidatePoolSize: 4,
      },
    };
  }

  public createRoom(teamName: string): string {
    this.disconnect();
    this.role = 'host';
    this.myName = teamName.trim() || 'ALPHA';
    const code = makeRoomCode(5);
    this.startHostWithCode(code, 0);
    return code;
  }

  private startHostWithCode(code: string, attempt: number): void {
    this.roomCode = code;
    this.onRoomCodeCb?.(code);
    const peerId = `${PEER_PREFIX}${code}`;

    this.onStatusCb?.(`Registering Room ${code}...`, false);
    this.setupBroadcastChannel(code);
    this.setupHostRelay(code);

    let peer: Peer;
    try {
      peer = new Peer(peerId, this.getPeerOptions());
      this.peer = peer;
    } catch {
      return;
    }

    peer.on('open', () => {
      if (this.peer !== peer) return;
      if (!this.connected) {
        this.onStatusCb?.(
          `Room ${code} LIVE — Waiting for Player 2 to join...`,
          false
        );
      }
    });

    peer.on('disconnected', () => {
      if (this.peer !== peer || peer.destroyed) return;
      if (!this.connected) {
        try {
          peer.reconnect();
        } catch {
          // Ignore
        }
      }
    });

    peer.on('connection', (conn) => {
      if (this.peer !== peer) return;
      if (this.connected && this.transport !== 'none') {
        conn.close();
        return;
      }
      if (this.conn) {
        try {
          this.conn.close();
        } catch {
          // Ignore
        }
      }
      this.conn = conn;
      this.onStatusCb?.(`Player 2 dialing Room ${code}...`, false);
      this.bindPeerConnection(conn);
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (err.type === 'unavailable-id' && attempt < 3) {
        try {
          peer.destroy();
        } catch {
          // Ignore
        }
        this.startHostWithCode(makeRoomCode(5), attempt + 1);
        return;
      }
      // Don't fail Host if WSS relay is live!
      if (!this.relay?.ready && !this.connected) {
        this.onStatusCb?.(
          `Host signaling error (${err.type || err.message}), relay active for Room ${code}...`,
          false
        );
      }
    });
  }

  private setupHostRelay(code: string): void {
    this.relay?.close();
    this.relay = new WssRelayClient(
      `nigero-lazarus/v1/${code}/c2h`,
      `nigero-lazarus/v1/${code}/h2c`,
      (raw) => {
        const msg = raw as NetMessage;
        if (!msg) return;
        if (msg.type === 'relay-hello') {
          if (this.transport === 'none' || this.transport === 'relay') {
            this.transport = 'relay';
            this.guestName = msg.name || 'PLAYER 2';
            this.relay?.publish({ type: 'relay-ack', name: this.myName } satisfies NetMessage);
            this.markConnected(this.guestName);
          }
          return;
        }
        if (this.transport === 'relay') {
          this.handleIncomingData(msg);
        }
      },
      () => {
        if (this.role === 'host' && !this.connected) {
          this.onStatusCb?.(
            `Room ${code} LIVE — Waiting for Player 2 to join...`,
            false
          );
        }
      }
    );
  }

  public joinRoom(code: string, guestTeamName: string): void {
    const clean = code.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (clean.length < 3) {
      this.onStatusCb?.('Please enter a valid Room Code.', false, true);
      return;
    }

    this.disconnect();
    this.role = 'guest';
    this.roomCode = clean;
    this.myName = guestTeamName.trim() || 'PLAYER 2';
    this.onStatusCb?.(`Connecting to Room ${clean}...`, false);

    // 1. Instant same-browser tab discovery via BroadcastChannel
    this.setupBroadcastChannel(clean);
    const sendBcPing = () => {
      if (!this.connected && this.role === 'guest') {
        this.bc?.postMessage({
          type: 'bc-ping',
          role: 'guest',
          name: this.myName,
        } satisfies NetMessage);
      }
    };
    sendBcPing();
    this.bcPingIntervalId = window.setInterval(sendBcPing, 1100);

    // 2. Prepare WSS Cloud Relay fallback in parallel (takes ~1.2s to connect)
    const startRelayFallback = () => {
      if (this.connected || this.role !== 'guest') return;
      if (this.relayPingIntervalId !== null) return;
      this.onStatusCb?.(
        `Direct P2P blocked — switching to cloud relay for Room ${clean}...`,
        false
      );
      const sendRelayHello = () => {
        if (!this.connected && this.role === 'guest') {
          this.relay?.publish({
            type: 'relay-hello',
            name: this.myName,
          } satisfies NetMessage);
        }
      };
      sendRelayHello();
      this.relayPingIntervalId = window.setInterval(sendRelayHello, 1200);
    };

    this.relay = new WssRelayClient(
      `nigero-lazarus/v1/${clean}/h2c`,
      `nigero-lazarus/v1/${clean}/c2h`,
      (raw) => {
        const msg = raw as NetMessage;
        if (!msg) return;
        if (msg.type === 'relay-ack') {
          if (this.transport === 'none' || this.transport === 'relay') {
            this.transport = 'relay';
            this.markConnected(msg.name);
          }
          return;
        }
        if (this.transport === 'relay') {
          this.handleIncomingData(msg);
        }
      },
      () => {
        // Relay ready; if WebRTC hasn't connected after 3.2s, startRelayFallback kicks in!
        if (this.relayFallbackTimerId === null && !this.connected) {
          this.relayFallbackTimerId = window.setTimeout(startRelayFallback, 3200);
        }
      }
    );

    // If WebRTC hasn't connected by 3.2s, activate cloud relay automatically
    this.relayFallbackTimerId = window.setTimeout(startRelayFallback, 3200);

    let peer: Peer;
    try {
      peer = new Peer(this.getPeerOptions());
      this.peer = peer;
    } catch {
      startRelayFallback();
      return;
    }

    this.connectTimeoutId = window.setTimeout(() => {
      if (!this.connected && this.role === 'guest') {
        this.onStatusCb?.(
          `Timed out connecting to Room ${clean}. Check that the Room Code matches and Host still has the room open.`,
          false,
          true
        );
      }
    }, 25000);

    peer.on('open', () => {
      if (this.peer !== peer || this.connected) return;
      this.onStatusCb?.(`Dialing Room ${clean}...`, false);
      try {
        const conn = peer.connect(`${PEER_PREFIX}${clean}`, {
          serialization: 'json',
        });
        this.conn = conn;
        this.bindPeerConnection(conn, startRelayFallback);
      } catch {
        startRelayFallback();
      }
    });

    peer.on('error', () => {
      if (this.peer !== peer || this.connected) return;
      // Immediately try cloud relay if PeerJS signaling fails or peer-unavailable
      startRelayFallback();
    });
  }

  private setupBroadcastChannel(code: string): void {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.bc?.close();
    } catch {
      // Ignore
    }
    const bc = new BroadcastChannel(`lazarus-bc-${code}`);
    this.bc = bc;
    bc.onmessage = (ev) => {
      const msg = ev.data as NetMessage;
      if (!msg) return;

      if (msg.type === 'bc-ping') {
        if (this.role === 'host' && msg.role === 'guest') {
          this.guestName = msg.name || 'PLAYER 2';
          if (this.transport === 'none' || this.transport === 'broadcast') {
            this.transport = 'broadcast';
            this.markConnected(this.guestName);
            bc.postMessage({
              type: 'bc-ping',
              role: 'host',
              name: this.myName,
            } satisfies NetMessage);
          }
        } else if (this.role === 'guest' && msg.role === 'host') {
          if (this.transport === 'none' || this.transport === 'broadcast') {
            this.transport = 'broadcast';
            this.markConnected(msg.name);
          }
        }
        return;
      }

      if (this.transport === 'broadcast') {
        this.handleIncomingData(msg);
      }
    };
  }

  private bindPeerConnection(
    conn: DataConnection,
    onStallOrFail?: () => void
  ): void {
    const onOpen = () => {
      if (this.conn !== conn) return;
      if (this.transport !== 'none' && this.transport !== 'peerjs') return;
      this.transport = 'peerjs';
      this.markConnected();
      this.send({ type: 'hello', name: this.myName });
    };

    if (conn.open) {
      onOpen();
    } else {
      conn.on('open', onOpen);
    }

    conn.on('iceStateChanged', (iceState) => {
      if (this.conn !== conn || this.connected) return;
      if (iceState === 'checking') {
        this.onStatusCb?.(
          `Negotiating P2P WebRTC for Room ${this.roomCode}...`,
          false
        );
      } else if (iceState === 'failed') {
        onStallOrFail?.();
      }
    });

    conn.on('data', (raw) => {
      if (this.transport === 'none') {
        this.transport = 'peerjs';
      }
      if (this.transport !== 'peerjs') return;
      this.handleIncomingData(raw as NetMessage);
    });

    conn.on('close', () => {
      if (this.conn !== conn) return;
      if (this.transport === 'peerjs') {
        this.connected = false;
        this.onStatusCb?.('Partner disconnected from room.', false, true);
      }
    });

    conn.on('error', () => {
      if (this.conn !== conn) return;
      if (!this.connected) {
        onStallOrFail?.();
      }
    });
  }

  private markConnected(partnerName?: string): void {
    this.clearTimers();
    this.connected = true;

    // Close unused secondary transports cleanly once active transport is locked in
    if (this.transport !== 'relay' && this.relay) {
      this.relay.close();
      this.relay = null;
    }

    const via =
      this.transport === 'peerjs'
        ? 'P2P'
        : this.transport === 'broadcast'
          ? 'Local Tab'
          : 'Cloud Relay';

    if (this.role === 'host') {
      const label = partnerName || this.guestName;
      this.onStatusCb?.(
        `Player 2 (${label}) connected (${via})! Ready to start.`,
        true
      );
    } else {
      this.onStatusCb?.(
        `Joined Room ${this.roomCode} (${via})! Waiting for Host to start...`,
        true
      );
    }
  }

  private handleIncomingData(msg: NetMessage): void {
    if (!msg) return;
    if (msg.type === 'hello') {
      this.guestName = msg.name;
      if (!this.connected) {
        this.markConnected(msg.name);
      } else if (this.role === 'host') {
        this.onStatusCb?.(
          `Player 2 (${msg.name}) connected! Ready to start.`,
          true
        );
      }
    }
    this.onMessageCb?.(msg);
  }

  public send(msg: NetMessage): void {
    if (this.transport === 'broadcast' && this.bc) {
      this.bc.postMessage(msg);
      return;
    }
    if (this.transport === 'relay' && this.relay) {
      this.relay.publish(msg);
      return;
    }
    if (this.conn && this.conn.open) {
      this.conn.send(msg);
    }
  }

  private clearTimers(): void {
    if (this.connectTimeoutId !== null) {
      clearTimeout(this.connectTimeoutId);
      this.connectTimeoutId = null;
    }
    if (this.relayFallbackTimerId !== null) {
      clearTimeout(this.relayFallbackTimerId);
      this.relayFallbackTimerId = null;
    }
    if (this.relayPingIntervalId !== null) {
      clearInterval(this.relayPingIntervalId);
      this.relayPingIntervalId = null;
    }
    if (this.bcPingIntervalId !== null) {
      clearInterval(this.bcPingIntervalId);
      this.bcPingIntervalId = null;
    }
  }

  public disconnect(): void {
    this.clearTimers();
    this.connected = false;
    this.role = 'none';
    this.roomCode = '';
    this.transport = 'none';
    try {
      this.relay?.close();
    } catch {
      // Ignore
    }
    try {
      this.bc?.close();
    } catch {
      // Ignore
    }
    try {
      this.conn?.close();
    } catch {
      // Ignore
    }
    try {
      this.peer?.destroy();
    } catch {
      // Ignore
    }
    this.relay = null;
    this.bc = null;
    this.conn = null;
    this.peer = null;
  }
}
