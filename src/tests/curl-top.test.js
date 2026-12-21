// The top of a curl does not reach the face (visual review preacher_curl 2026-12-19: at the top the EZ bar was at nose-eye height, right in front of the face).
// Rule: in every curl, at the top the grip (middle of the bar / dumbbell) is at least 12 cm below the eye and the bar at least 5 cm from the face surface (head hull).
// In the preacher curl also: torso upright to slightly forward, at the top the forearm near vertical (inner angle ~45–60°): upper arm on the sloped pad, bar below the chin.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { envelopeDepth } from '../motion/envelope.js';
import { gripPoint } from '../motion/hands.js';

/** Eye, in the head joint's frame (in the bind pose the eye is ~1.62 m, 1 cm behind the face surface; measured from the head hull). */
const EYE = new THREE.Vector3(0, 0.079, 0.08);
const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const frames = (m, n = 16) => Array.from({ length: n + 1 }, (_, i) => fk(samplePose(m.keys, i / n)));
const curls = Object.keys(catalog).filter((id) => catalog[id].pattern === 'curl');

describe('the top of a curl stays below the face', () => {
  for (const id of curls) {
    it(`${id}: the load stays at least 12 cm below the eyes and 5 cm off the face`, () => {
      const m = motionOf(id);
      const both = (m.props ?? []).some((p) => p.attach === 'hands');
      for (const [i, F] of frames(m).entries()) {
        const eye = EYE.clone().applyQuaternion(F.quat.head).add(F.pos.head);
        const gL = gripPoint(F, 'L', new THREE.Vector3()), gR = gripPoint(F, 'R', new THREE.Vector3());
        const loads = both ? [gL.clone().lerp(gR, 0.5)] : [gL, gR];
        for (const c of loads) expect(eye.y - c.y, `${i}/16 eye − load (m)`).toBeGreaterThan(0.12);
        if (!both) continue;
        let face = -Infinity;
        for (let k = 0; k <= 20; k++) {
          const p = gL.clone().lerp(gR, k / 20);
          for (const b of ['head', 'neck']) { const d = envelopeDepth(F, b, p); if (d !== null) face = Math.max(face, d); }
        }
        expect(face, `${i}/16 bar into the face zone (m)`).toBeLessThan(-0.05);
      }
    });
  }
});

describe('preacher curl: upright trunk, forearm near vertical at the top', () => {
  const m = motionOf('preacher_curl');
  const top = fk(samplePose(m.keys, 0.5));
  it('the trunk is upright or slightly forward (≤ 20°), the head is not over the pad', () => {
    const t = top.pos.neck.clone().sub(top.pos.pelvis).normalize();
    expect((Math.acos(t.y) * 180) / Math.PI, 'trunk lean (°)').toBeLessThan(20);
    const e = top.pos.forearm_L.z;
    expect(top.pos.head.z, 'head behind the elbows').toBeLessThan(e - 0.12);
  });
  it('at the top the forearm is near vertical, the elbow bent to ~45–60° (not fully curled into the face)', () => {
    for (const s of ['L', 'R']) {
      const u = top.pos[`upperarm_${s}`].clone().sub(top.pos[`forearm_${s}`]).normalize();
      const f = top.pos[`hand_${s}`].clone().sub(top.pos[`forearm_${s}`]).normalize();
      const inner = (u.angleTo(f) * 180) / Math.PI;
      expect(inner, `${s} elbow inner angle (°)`).toBeGreaterThan(40);
      expect(inner, `${s} elbow inner angle (°)`).toBeLessThan(65);
      expect((Math.acos(f.y) * 180) / Math.PI, `${s} forearm from vertical (°)`).toBeLessThan(20);
    }
  });
});
