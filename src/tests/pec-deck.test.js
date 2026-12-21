// Pec deck / reverse pec deck: the arms are rigid (shape does not change, they only rotate about the pivot's vertical axis), handle in the palm,
// arm in the dark frame colour (not blue) and not entering the head / torso.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { gripPoint, thumbAxis } from '../motion/hands.js';
import { createProp, placeProp } from '../motion/props.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const jointsOf = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
const N = 24;

function segDist(p, a, b) {
  const ab = new THREE.Vector3().subVectors(b, a), t = THREE.MathUtils.clamp(new THREE.Vector3().subVectors(p, a).dot(ab) / (ab.lengthSq() || 1), 0, 1);
  return a.clone().addScaledVector(ab, t).distanceTo(p);
}
/** World vertices of the arm (handle excluded). */
function leverPoints(lever) {
  lever.updateMatrixWorld(true);
  const out = [];
  lever.traverse((m) => {
    if (!m.isMesh || /^handle_/.test(m.parent?.name ?? '')) return;
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 3) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
  });
  return out;
}

for (const id of ['pec_deck_fly', 'reverse_pec_deck']) {
  describe(`${id}: rigid lever`, () => {
    const m = motionOf(id);
    const spec = m.props.find((p) => p.type === 'machine');
    const obj = createProp(spec);
    const frames = Array.from({ length: N }, (_, f) => fk(samplePose(m.keys, f / N)));

    it('the vertical handle at each lever end sits in the palm in every phase', () => {
      for (const [f, F] of frames.entries()) {
        placeProp(obj, jointsOf(F));
        for (const { side, a, b } of obj.userData.grips) {
          const g = gripPoint(F, side, new THREE.Vector3());
          const c = a.clone().lerp(b, 0.5);
          expect(g.distanceTo(c), `f${f} ${side} palm → handle centre (m)`).toBeLessThan(0.015);
          const axis = b.clone().sub(a).normalize();
          expect(axis.y, `f${f} ${side} handle vertical`).toBeGreaterThan(0.999);
          expect(Math.abs(axis.dot(thumbAxis(F, side, new THREE.Vector3()))), `f${f} ${side} handle across the palm`).toBeGreaterThan(0.9);
        }
      }
    });

    it('the lever keeps its shape: it only turns about the vertical axis of its pivot', () => {
      const ref = {};
      for (const F of frames) {
        placeProp(obj, jointsOf(F));
        for (const s of ['L', 'R']) {
          const lever = obj.getObjectByName(`lever_${s}`);
          const p = new THREE.Vector3(...spec.pivots[s]);
          expect(lever.position.distanceTo(p)).toBeLessThan(1e-6);
          const e = new THREE.Euler().setFromQuaternion(lever.quaternion, 'YXZ');
          expect(Math.abs(e.x) + Math.abs(e.z), `${s} tilts`).toBeLessThan(1e-6);
          // End point: horizontal distance from the pivot and height difference are constant.
          const end = lever.userData.end.clone().applyMatrix4(lever.matrix);
          const r = Math.hypot(end.x - p.x, end.z - p.z), dy = end.y - p.y;
          ref[s] ??= { r, dy };
          expect(r).toBeCloseTo(ref[s].r, 6);
          expect(dy).toBeCloseTo(ref[s].dy, 6);
          expect(lever.scale.x * lever.scale.y * lever.scale.z).toBeCloseTo(1, 6);
        }
      }
    });

    it('the hands travel a horizontal arc around the pivot axis (shoulder height, constant radius)', () => {
      for (const F of frames) for (const s of ['L', 'R']) {
        const g = gripPoint(F, s, new THREE.Vector3()), p = new THREE.Vector3(...spec.pivots[s]);
        expect(Math.abs(Math.hypot(g.x - p.x, g.z - p.z) - spec.lever.radius), `${s} radius`).toBeLessThan(0.01);
        expect(Math.abs(g.y - p.y - spec.lever.drop), `${s} height`).toBeLessThan(0.01);
        // Palm at shoulder level (not above, not far below).
        const sh = F.pos[`upperarm_${s}`];
        expect(g.y).toBeLessThanOrEqual(sh.y);
        expect(g.y).toBeGreaterThan(sh.y - 0.12);
      }
      // In the closed pose the hands meet in front of the chest, in the open pose they are at the sides at shoulder level.
      const gx = frames.map((F) => gripPoint(F, 'L', new THREE.Vector3()));
      const sh = frames[0].pos.upperarm_L;
      expect(Math.min(...gx.map((g) => g.x))).toBeLessThan(0.1);
      const open = gx.reduce((a, g) => (g.x > a.x ? g : a));
      expect(open.x - sh.x).toBeGreaterThan(0.5);
      expect(Math.abs(open.z - sh.z)).toBeLessThan(0.12);
    });

    it('the lever is dark frame metal, not blue', () => {
      for (const s of ['L', 'R']) {
        obj.getObjectByName(`lever_${s}`).traverse((o) => {
          if (!o.isMesh || /^handle_/.test(o.parent?.name ?? '')) return; // excluding the handle's chrome caps
          const { r, g, b } = o.material.color;
          expect(b - Math.max(r, g), `${o.name || s} blue tint`).toBeLessThan(0.05);
          expect(Math.max(r, g, b), `${s} dark`).toBeLessThan(0.3);
        });
      }
    });

    it('the lever stays clear of the head, neck, torso and arms in every phase', () => {
      const SEG = [['neck', 'head', 0.13], ['chest', 'neck', 0.1], ['spine', 'chest', 0.12],
        ...['L', 'R'].flatMap((s) => [[`upperarm_${s}`, `forearm_${s}`, 0.05], [`forearm_${s}`, `hand_${s}`, 0.04]])];
      for (const [f, F] of frames.entries()) {
        placeProp(obj, jointsOf(F));
        for (const s of ['L', 'R']) for (const q of leverPoints(obj.getObjectByName(`lever_${s}`))) {
          for (const [a, b, r] of SEG) expect(segDist(q, F.pos[a], F.pos[b]), `f${f} lever_${s} vs ${a}-${b}`).toBeGreaterThan(r);
          // Top of the head: up to ~20 cm above the head joint.
          const top = F.pos.head.clone().add(new THREE.Vector3(0, 0.12, 0));
          expect(segDist(q, F.pos.head, top), `f${f} lever_${s} vs skull`).toBeGreaterThan(0.11);
        }
      }
    });
  });
}

// All hand-held machine arms (equipment.js HANDLED) use the same rigid arm logic: in presses about the side axis.
for (const id of ['machine_chest_press', 'machine_shoulder_press']) {
  describe(`${id}: rigid lever`, () => {
    const m = motionOf(id);
    const spec = m.props.find((p) => p.type === 'machine');
    const obj = createProp(spec);
    const frames = Array.from({ length: N }, (_, f) => fk(samplePose(m.keys, f / N)));
    it('each lever turns only about its pivot axis, keeps its shape, and its handle sits in the palm', () => {
      const ref = {};
      for (const [f, F] of frames.entries()) {
        placeProp(obj, jointsOf(F));
        for (const { side, a, b } of obj.userData.grips) {
          const lever = obj.getObjectByName(`lever_${side}`);
          expect(lever.position.distanceTo(new THREE.Vector3(...spec.pivots[side]))).toBeLessThan(1e-6);
          const ax = new THREE.Vector3(...spec.lever.axis);
          expect(new THREE.Vector3(1, 0, 0).applyQuaternion(lever.quaternion).dot(ax)).toBeCloseTo(1, 6);
          const c = a.clone().lerp(b, 0.5);
          expect(gripPoint(F, side, new THREE.Vector3()).distanceTo(c), `f${f} ${side} palm → handle (m)`).toBeLessThan(0.015);
          const d = c.distanceTo(lever.position);
          ref[side] ??= d;
          expect(d).toBeCloseTo(ref[side], 6);
        }
      }
    });
    it('the lever is dark, not blue', () => {
      obj.traverse((o) => {
        if (!o.isMesh || !/^lever_/.test(o.parent?.name ?? '')) return;
        const { r, g, b } = o.material.color;
        expect(b - Math.max(r, g)).toBeLessThan(0.05);
      });
    });
  });
}
