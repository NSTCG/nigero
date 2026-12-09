import * as THREE from 'three';
import { LabLayout, PlayerSnapshot } from '../types';

/**
 * Renders the circular rotating Wrist Watch radar map:
 * - Rotates with the player's facing direction so whatever direction the player
 *   looks is ALWAYS straight UP (12 o'clock) on the circular map.
 * - Shows discovered rooms, shelves, hiding lockers, and ONLY players (never the monster).
 * - Shows the Exit Door icon ONLY AFTER the exit door has been discovered.
 */
export class WristWatchRenderer {
  public readonly canvas: HTMLCanvasElement;
  public readonly ctx: CanvasRenderingContext2D;
  public readonly texture: THREE.CanvasTexture;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 256;
    this.canvas.height = 256;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
  }

  public render(
    layout: LabLayout,
    players: PlayerSnapshot[],
    exitDiscovered: boolean,
    hasKey: boolean,
    hudMirrorCanvas?: HTMLCanvasElement | null,
    localPlayerIndex = 0
  ): void {
    const { ctx, canvas } = this;
    const size = canvas.width;
    const cx = size / 2;
    const cy = size / 2;
    const radius = size / 2 - 6;

    const localP = players[localPlayerIndex] ?? players[0];
    const pxCenter = localP ? localP.x : 9;
    const pzCenter = localP ? localP.z : 9;
    const playerYaw = localP ? localP.yaw : 0;

    // Pixels per world meter on the circular watch radar
    const pxPerMeter = 4.6;
    const cellPx = layout.cellSize * pxPerMeter;

    ctx.clearRect(0, 0, size, size);

    // Circular radar background + clipping mask
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#040d14';
    ctx.fill();
    ctx.clip();

    // Subtle concentric radar rings
    ctx.strokeStyle = 'rgba(57, 229, 198, 0.12)';
    ctx.lineWidth = 1;
    for (const r of [radius * 0.35, radius * 0.68]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Rotate & translate world around the local player's position and facing yaw
    // so player's forward view (-sin(yaw), -cos(yaw)) always points UP!
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(playerYaw);
    ctx.translate(-pxCenter * pxPerMeter, -pzCenter * pxPerMeter);

    const allDiscovered = new Set<string>();
    for (const p of players) {
      for (const k of p.discoveredCells) allDiscovered.add(k);
    }

    // Draw maze cells
    for (let z = 0; z < layout.gridSize; z++) {
      for (let x = 0; x < layout.gridSize; x++) {
        const kind = layout.cells[z][x];
        if (kind === 'wall') continue;

        const rx = x * cellPx;
        const rz = z * cellPx;
        const disc = allDiscovered.has(`${x},${z}`);
        ctx.fillStyle =
          kind === 'pod-room'
            ? disc
              ? '#154450'
              : '#0b222a'
            : disc
              ? '#183f4f'
              : '#0a1c25';
        ctx.fillRect(rx + 0.5, rz + 0.5, cellPx - 1, cellPx - 1);

        if (disc) {
          ctx.strokeStyle = 'rgba(57, 229, 198, 0.34)';
          ctx.lineWidth = 1;
          ctx.strokeRect(rx + 0.5, rz + 0.5, cellPx - 1, cellPx - 1);
        }
      }
    }

    // Draw discovered Shelves & Hiding Spots
    for (const s of layout.shelves) {
      if (!allDiscovered.has(`${s.cellX},${s.cellZ}`)) continue;
      const sx = s.x * pxPerMeter;
      const sz = s.z * pxPerMeter;
      ctx.fillStyle = s.opened ? '#576574' : '#ffa502';
      ctx.fillRect(sx - 3, sz - 3, 6, 6);
    }

    for (const h of layout.hidingSpots) {
      if (!allDiscovered.has(`${h.cellX},${h.cellZ}`)) continue;
      const hx = h.x * pxPerMeter;
      const hz = h.z * pxPerMeter;
      ctx.strokeStyle = '#2ed573';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(hx - 3, hz - 3, 6, 6);
    }

    // Exit door marker ONLY visible after discovery!
    if (exitDiscovered) {
      const ex = layout.exitPosition.x * pxPerMeter;
      const ez = layout.exitPosition.z * pxPerMeter;
      ctx.fillStyle = hasKey ? '#2ed573' : '#ffa502';
      ctx.beginPath();
      ctx.arc(ex, ez, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Draw Teammates (never monster!)
    for (const p of players) {
      if (p.index === localPlayerIndex) continue;
      const px = p.x * pxPerMeter;
      const pz = p.z * pxPerMeter;
      ctx.save();
      ctx.translate(px, pz);
      ctx.rotate(-p.yaw);
      if (p.downed) {
        ctx.fillStyle = '#ff4757';
        ctx.beginPath();
        ctx.arc(0, 0, 6, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#54a0ff';
        ctx.beginPath();
        ctx.moveTo(0, -7);
        ctx.lineTo(5, 5);
        ctx.lineTo(0, 2.5);
        ctx.lineTo(-5, 5);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.restore(); // Restore world transform

    // Fixed forward cone & center chevron for Local Player (always facing UP!)
    const coneGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, 46);
    coneGrad.addColorStop(0, 'rgba(57, 229, 198, 0.28)');
    coneGrad.addColorStop(1, 'rgba(57, 229, 198, 0)');
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, 46, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = localP?.downed ? '#ff4757' : '#39e5c6';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 8);
    ctx.lineTo(cx + 5.5, cy + 6);
    ctx.lineTo(cx, cy + 3);
    ctx.lineTo(cx - 5.5, cy + 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Rotating North indicator on outer ring
    const northAngle = -Math.PI / 2 + playerYaw;
    const nx = cx + Math.cos(northAngle) * (radius - 10);
    const ny = cy + Math.sin(northAngle) * (radius - 10);
    ctx.fillStyle = '#ffa502';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny);

    ctx.restore(); // Restore circular clip

    // Outer metallic bezel ring
    ctx.strokeStyle = '#39e5c6';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    this.texture.needsUpdate = true;

    if (hudMirrorCanvas) {
      const hCtx = hudMirrorCanvas.getContext('2d');
      if (hCtx) {
        hCtx.clearRect(0, 0, hudMirrorCanvas.width, hudMirrorCanvas.height);
        hCtx.drawImage(canvas, 0, 0, hudMirrorCanvas.width, hudMirrorCanvas.height);
      }
    }
  }
}
