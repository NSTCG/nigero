import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PlayerAvatar } from '../src/game/playerController';
import { generateLabLayout } from '../src/procgen/labGenerator';

describe('downed lying-flat pose', () => {
  it('collapses the partner body flat on the floor with hands grounded', () => {
    const layout = generateLabLayout(1, 314159);
    const tex = new THREE.Texture();
    const p = new PlayerAvatar(1, 9, 12, tex, true);

    // settle standing first
    for (let i = 0; i < 30; i++) p.updateVisuals(0.016, layout, false, false);

    p.downed = true;
    // run ~2.5s of frames so the collapse blend fully settles
    for (let i = 0; i < 160; i++) p.updateVisuals(0.016, layout, false, false);

    p.bodyGroup.updateMatrixWorld(true);

    const box = new THREE.Box3();
    const tmp = new THREE.Box3();
    let meshCount = 0;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    p.bodyGroup.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
      // skip the SOS ring (flat floor beacon, not body)
      if (obj.geometry.type === 'RingGeometry') return;
      tmp.setFromObject(obj);
      box.union(tmp);
      meshCount++;
      minY = Math.min(minY, tmp.min.y);
      maxY = Math.max(maxY, tmp.max.y);
      minZ = Math.min(minZ, tmp.min.z);
      maxZ = Math.max(maxZ, tmp.max.z);
    });

    expect(meshCount).toBeGreaterThan(10);
    // Nothing buried under the floor (tiny tolerance for contact)
    expect(minY).toBeGreaterThanOrEqual(-0.08);
    // Flat: the body is much longer along z than tall in y
    const height = maxY - minY;
    const length = maxZ - minZ;
    expect(height).toBeLessThan(0.55);
    expect(length).toBeGreaterThan(1.2);
    // Head end is the far -z end and low to the ground (relative to body root)
    expect(minZ - p.bodyGroup.position.z).toBeLessThan(-1.3);
    expect(maxY).toBeLessThan(0.55);
  });

  it('restores the standing pose after a revive', () => {
    const layout = generateLabLayout(1, 314159);
    const tex = new THREE.Texture();
    const p = new PlayerAvatar(1, 9, 12, tex, true);
    for (let i = 0; i < 30; i++) p.updateVisuals(0.016, layout, false, false);

    p.downed = true;
    for (let i = 0; i < 160; i++) p.updateVisuals(0.016, layout, false, false);
    p.downed = false;
    for (let i = 0; i < 200; i++) p.updateVisuals(0.016, layout, false, false);

    p.bodyGroup.updateMatrixWorld(true);
    const box = new THREE.Box3();
    p.bodyGroup.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
      if (obj.geometry.type === 'RingGeometry') return;
      box.union(new THREE.Box3().setFromObject(obj));
    });
    // Standing body reaches ~1.6m tall
    expect(box.max.y).toBeGreaterThan(1.3);
    expect(box.min.y).toBeGreaterThanOrEqual(-0.08);
  });
});
