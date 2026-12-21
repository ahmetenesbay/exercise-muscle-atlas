// Right and left glute muscles do not enter each other: no vertex crosses the mid (sagittal) plane of the pelvis bone
// to the other side. When skin weights came from the nearest bone, vertices bound to the opposite thigh slid to the other side in the squat.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk, BIND_POS } from '../motion/fk.js';
import { thighOwnsBelowHip, ownSideLeg } from '../hip-weights.js';
import { allowedJoints } from '../muscle-joints.js';
import { restrictWeights, boneSegments } from '../muscle-weights.js';
import { loadBody, skinMatrices, skin } from './helpers/body-model.js';

const IDS = ['barbell_back_squat', 'front_squat', 'goblet_squat', 'conventional_deadlift', 'sumo_deadlift', 'barbell_hip_thrust', 'walking_lunge', 'bulgarian_split_squat'];

describe('left and right glutes never cross the midline', async () => {
  const { jointOf, meshes } = await loadBody();
  const seg = boneSegments(BIND_POS);
  const glutes = meshes.filter((m) => /^gluteus_(maximus|medius|minimus)$/.test(m.key)).map((m) => {
    const c = { ...m, skinIndex: m.skinIndex.slice(), skinWeight: m.skinWeight.slice() };
    // Same weight corrections as the scene (scene.js fixHipWeights).
    thighOwnsBelowHip(c.positions, c.skinIndex, c.skinWeight, jointOf, BIND_POS.thigh_L[1], c.side);
    ownSideLeg(c.skinIndex, c.skinWeight, jointOf, c.side);
    restrictWeights(c.positions, c.skinIndex, c.skinWeight, jointOf, allowedJoints(c.key, c.side), seg);
    return c;
  });
  it('finds both sides of the three glutes', () => expect(glutes.length).toBe(6));
  for (const id of IDS.filter((i) => catalog[i])) {
    it(id, () => {
      const e = catalog[id];
      const m = PATTERNS[e.pattern](e.params, id);
      for (let i = 0; i < 24; i += 2) {
        const F = fk(samplePose(m.keys, i / 24));
        const mats = skinMatrices(F, jointOf);
        // Pelvis side axis and centre.
        const lat = new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat.pelvis), o = F.pos.pelvis;
        for (const g of glutes) {
          const p = skin(g, mats);
          const sgn = g.side === 'L' ? 1 : -1;
          let worst = Infinity;
          for (let k = 0; k < p.length; k += 3) worst = Math.min(worst, sgn * ((p[k] - o.x) * lat.x + (p[k + 1] - o.y) * lat.y + (p[k + 2] - o.z) * lat.z));
          expect(worst, `${id} phase ${i} ${g.name}: deepest vertex across the midline (m)`).toBeGreaterThan(-0.004);
        }
      }
    });
  }
});
