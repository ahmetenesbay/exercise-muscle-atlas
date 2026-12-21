import { describe, it, expect } from 'vitest';
import { PATTERNS } from '../motion/patterns.js';
import { fk } from '../motion/fk.js';
import { samplePose } from '../motion/pose.js';
import catalog from '../data/exercises.json';

const palm = (F, s) => F.pos[`hand_${s}`].clone().sub(F.pos[`forearm_${s}`]).normalize().multiplyScalar(0.075).add(F.pos[`hand_${s}`]);

describe('overhead press', () => {
  it('the bar passes in front of the face, never through the skull', () => {
    const id = 'barbell_overhead_press';
    const m = PATTERNS[catalog[id].pattern](catalog[id].params, id);
    let worst = Infinity;
    for (let i = 0; i < 64; i++) {
      const F = fk(samplePose(m.keys, i / 64));
      const bar = palm(F, 'L').add(palm(F, 'R')).multiplyScalar(0.5);
      // Skull: a sphere of ~11 cm radius slightly above and in front of the head joint (chin and face included).
      const skull = F.pos.head.clone().add(F.pos.head.clone().set(0, 0.06, 0.03).applyQuaternion(F.quat.head));
      worst = Math.min(worst, Math.hypot(bar.y - skull.y, bar.z - skull.z));
    }
    expect(worst).toBeGreaterThan(0.13);
  });
});
