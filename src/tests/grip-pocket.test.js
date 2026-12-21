// Grip: the held handle (bar, cable handle, wheel handle) sits in the pocket between the palm and the curled fingers, and the fingers wrap it.
// Since the fingers bend as one piece, the pocket's position depends on the curl angle: fingers bent too far stick to the palm and the handle goes through
// the fingers (user report: fingers do not wrap the handle; ab wheel, cable crunch, woodchopper, hanging leg raise visual reviews).
// Measured from the model's own hand vertices: hand in the bind pose, middle finger slice (index..ring), fingers curled by GRIP_CURL.
import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import { loadBody } from './helpers/body-model.js';
import { BIND_POS } from '../motion/fk.js';
import { GRIP_LOCAL, GRIP_CURL } from '../motion/hands.js';

/** Handle radii (props.js): pull-up bar 1.6 · cable handle 1.65 · wheel handle 2.15 cm. */
const RADII = [0.016, 0.0165, 0.0215];

describe('a held handle sits in the pocket between palm and curled fingers', () => {
  let pts;
  beforeAll(async () => {
    const { jointOf, meshes } = await loadBody();
    const H = new THREE.Vector3(...BIND_POS.hand_L), K = new THREE.Vector3(...BIND_POS.fingers_L);
    const hi = jointOf.indexOf('hand_L'), fi = jointOf.indexOf('fingers_L');
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((GRIP_CURL * Math.PI) / 180, 0, 0));
    const seen = new Map(), v = new THREE.Vector3();
    for (const m of meshes) for (let i = 0; i < m.positions.length / 3; i++) {
      let wf = 0, wh = 0;
      for (let c = 0; c < 4; c++) {
        const j = m.skinIndex[i * 4 + c];
        if (j === fi) wf += m.skinWeight[i * 4 + c];
        if (j === hi) wh += m.skinWeight[i * 4 + c];
      }
      if (wf + wh < 0.9) continue;
      v.fromArray(m.positions, i * 3);
      if (Math.abs(v.x - H.x) > 0.03) continue;
      if (wf > 0.5) v.sub(K).applyQuaternion(q).add(K);
      // Local plane of the hand joint: down (finger direction) and forward (palm side).
      const p = [v.y - H.y, v.z - H.z];
      seen.set(`${Math.round(p[0] * 400)},${Math.round(p[1] * 400)}`, p);
    }
    pts = [...seen.values()];
  }, 60000);

  for (const r of RADII) {
    it(`handle r=${(r * 100).toFixed(2)} cm: does not cut into the hand, fingers wrap more than half of it`, () => {
      const c = [GRIP_LOCAL.L[1], GRIP_LOCAL.L[2]];
      const clear = Math.min(...pts.map(([y, z]) => Math.hypot(y - c[0], z - c[1])));
      // The handle surface can sink at most 4 mm into the skin (skin is soft, vertices are sparse).
      expect(clear, 'hand surface → handle axis (m)').toBeGreaterThan(r - 0.004);
      // Is there hand within 2 cm outward from the handle in every direction (5° steps): palm + fingers wrap the handle by at least 220°.
      let cover = 0;
      for (let k = 0; k < 72; k++) {
        const t = (k / 72) * 2 * Math.PI, u = [Math.cos(t), Math.sin(t)];
        if (pts.some(([y, z]) => {
          const d = [y - c[0], z - c[1]], along = d[0] * u[0] + d[1] * u[1];
          return along > 0 && along < r + 0.02 && Math.abs(d[0] * u[1] - d[1] * u[0]) < 0.004;
        })) cover += 5;
      }
      expect(cover, 'degrees of the handle wrapped by palm + fingers').toBeGreaterThanOrEqual(220);
    });
  }
});

// Dumbbell in one hand: the middle of the handle is in the middle of the palm (along the thumb–little finger axis). A dumbbell is placed on the grip point with the hand's rotation
// (props.js), so the offset is the same in every movement: measured once in the hand's own frame. Measurement (2026-12-19, 26 one-hand dumbbell
// movements, posed skin): the middle of the span the curled fingers cover along the handle is 0.8 cm from the handle's middle, the middle of the knuckle line
// (finger roots) 0.2 cm; not off-centre (in the model the fingertips lean to the thumb side).
describe('a one-hand dumbbell sits in the middle of the fist', () => {
  it('handle centre within 1 cm of the middle of the curled fingers; the dumbbell is placed at the grip point', async () => {
    const { jointOf, meshes } = await loadBody();
    const H = new THREE.Vector3(...BIND_POS.hand_L), fi = jointOf.indexOf('fingers_L');
    let lo = Infinity, hi = -Infinity;
    for (const m of meshes) for (let i = 0; i < m.positions.length / 3; i++) {
      let wf = 0;
      for (let c = 0; c < 4; c++) if (m.skinIndex[i * 4 + c] === fi) wf += m.skinWeight[i * 4 + c];
      if (wf < 0.5) continue;
      const x = m.positions[i * 3] - H.x;
      lo = Math.min(lo, x); hi = Math.max(hi, x);
    }
    expect(Math.abs((lo + hi) / 2 - GRIP_LOCAL.L[0]), 'fingers span centre − handle centre (m)').toBeLessThan(0.01);
    const { createProp, placeProp } = await import('../motion/props.js');
    const { fk } = await import('../motion/fk.js');
    const { buildPose } = await import('../motion/pose.js');
    const { gripPoint } = await import('../motion/hands.js');
    const F = fk(buildPose({}));
    const obj = createProp({ type: 'dumbbell', attach: 'hand_L' });
    placeProp(obj, { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
    expect(obj.position.distanceTo(gripPoint(F, 'L', new THREE.Vector3())), 'dumbbell centre → grip point (m)').toBeLessThan(1e-6);
  }, 60000);
});

