// Front rack: in the front squat the bar sits in front of the shoulders, on the front deltoids, close to the clavicle; elbows forward and up (upper arm
// near horizontal), hands slightly wider than the shoulders, palms facing up (clean grip: wrist bent back, bar on the fingers).
// The bar used to be in the air ~14 cm below the clavicle and ~6 cm in front of the chest, held only by the hands; the elbows hung 42–52° down and to the side
// (visual review front_squat #1, #2).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { gripPoint, palmNormal } from '../motion/hands.js';
import { loadBody, skinMatrices, skin } from './helpers/body-model.js';
import { fixMuscleWeights } from '../skin-weights.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const D = 180 / Math.PI;
const PHASES = 12;

describe('front squat: the bar sits in the front rack in every phase', async () => {
  const body = await loadBody();
  const delt = body.meshes.filter((m) => m.key === 'deltoid_anterior').map((m) => {
    const c = { ...m, skinIndex: m.skinIndex.slice(), skinWeight: m.skinWeight.slice() };
    fixMuscleWeights(c.name, c.positions, c.skinIndex, c.skinWeight, body.jointOf);
    return c;
  });
  const m = motionOf('front_squat');
  const frames = Array.from({ length: PHASES }, (_, i) => fk(samplePose(m.keys, i / PHASES)));
  const local = (F, v) => v.clone().sub(F.pos.chest).applyQuaternion(F.quat.chest.clone().invert());
  const bar = (F) => {
    const L = gripPoint(F, 'L', new THREE.Vector3()), R = gripPoint(F, 'R', new THREE.Vector3());
    return { L, R, c: L.clone().add(R).multiplyScalar(0.5), ax: L.clone().sub(R).normalize() };
  };

  it('the bar centre is ≤ 2 cm from the front deltoid surface (resting on it, not sunk into it)', () => {
    for (const [i, F] of frames.entries()) {
      const { c, ax } = bar(F);
      const mats = skinMatrices(F, body.jointOf);
      let d = Infinity;
      for (const mesh of delt) {
        const p = skin(mesh, mats);
        for (let k = 0; k < p.length; k += 3) {
          const v = new THREE.Vector3(p[k], p[k + 1], p[k + 2]).sub(c);
          d = Math.min(d, v.addScaledVector(ax, -v.dot(ax)).length());
        }
      }
      expect(d, `phase ${i}: bar axis → front deltoid (m)`).toBeLessThanOrEqual(0.02);
      expect(d, `phase ${i}: bar axis → front deltoid (m)`).toBeGreaterThanOrEqual(0.006);
    }
  });

  it('the bar is at most 4 cm below the collarbones (along the trunk)', () => {
    for (const [i, F] of frames.entries()) {
      const clav = (local(F, F.pos.clavicle_L).y + local(F, F.pos.clavicle_R).y) / 2;
      expect(local(F, bar(F).c).y - clav, `phase ${i}: bar below the collarbones (m)`).toBeGreaterThanOrEqual(-0.04);
    }
  });

  it('elbows up and forward: upper arms ≤ 25° below horizontal, pointing forward', () => {
    for (const [i, F] of frames.entries()) {
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat.pelvis).setY(0).normalize();
      for (const s of ['L', 'R']) {
        const u = F.pos[`forearm_${s}`].clone().sub(F.pos[`upperarm_${s}`]).normalize();
        expect(Math.asin(-u.y) * D, `phase ${i} ${s}: upper arm below horizontal (°)`).toBeLessThanOrEqual(25);
        const h = u.clone().setY(0).normalize();
        expect(Math.acos(h.dot(fwd)) * D, `phase ${i} ${s}: upper arm away from forward (°)`).toBeLessThanOrEqual(40);
      }
    }
  });

  it('hands a little outside the shoulders, palms facing up (clean grip)', () => {
    for (const [i, F] of frames.entries()) {
      const { L, R } = bar(F);
      const sh = F.pos.upperarm_L.distanceTo(F.pos.upperarm_R);
      expect(L.distanceTo(R) / sh, `phase ${i}: grip width / shoulder width`).toBeGreaterThanOrEqual(1.2);
      expect(L.distanceTo(R) / sh, `phase ${i}: grip width / shoulder width`).toBeLessThanOrEqual(1.7);
      for (const s of ['L', 'R']) {
        const n = local(F, palmNormal(F, s, new THREE.Vector3()).add(F.pos.chest)).normalize();
        expect(n.y, `phase ${i} ${s}: palm faces up (chest frame)`).toBeGreaterThan(0.3);
      }
    }
  });
});
