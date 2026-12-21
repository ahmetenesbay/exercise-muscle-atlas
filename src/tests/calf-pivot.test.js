// In ankle movements the foot pivots on one of its ends: in the calf raise the ball of the foot (forefoot) stays on the step / floor and the heel rises;
// in the tibialis raise the heel stays on the floor / heel plate and the forefoot rises. In the standing calf raise the root used to be lifted a fixed 7 cm,
// and foot locking put the lowest point on the floor: at the top the whole foot was 6–7 cm above the step (visual review standing_calf_raise #1);
// in the seated tibialis raise the heel was on the floor and the heel plate (3.6 cm) went through the foot (visual review seated_tibialis_raise #1, scan 3.9 cm).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { FOOT_HULL } from '../motion/hulls.js';
import { CALF_STEP, TIB_HEEL_Y } from '../motion/machine-geom.js';
import { CRATE_RUBBER } from '../motion/props.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const PHASES = 16;
/** Forefoot (metatarsal heads and toes) and heel: in the foot's local z (forward from the ankle, m). */
const FORE = FOOT_HULL.filter((p) => p[2] >= CALF_STEP.edge);
const HEEL = FOOT_HULL.filter((p) => p[2] <= -0.03);
// The shell is the left foot's; x is mirrored on the right (hulls.js hullLow).
const world = (F, s, p) => new THREE.Vector3(s === 'R' ? -p[0] : p[0], p[1], p[2]).applyQuaternion(F.quat[`foot_${s}`]).add(F.pos[`foot_${s}`]);
const low = (F, pts) => {
  let best = null;
  for (const s of ['L', 'R']) for (const p of pts) {
    const w = world(F, s, p);
    if (!best || w.y < best.y) best = { ...w, s, p };
  }
  return best;
};

const CASES = {
  // id: [end pivoted on, other end, top of the support (m)]
  standing_calf_raise: [FORE, HEEL, 0.07 + CRATE_RUBBER],
  tibialis_raise: [HEEL, FORE, 0],
  seated_tibialis_raise: [HEEL, FORE, TIB_HEEL_Y],
};

describe('an ankle exercise pivots the foot on one end that stays on its support', () => {
  for (const [id, [pivot, other, top]] of Object.entries(CASES)) {
    it(id, () => {
      const m = motionOf(id);
      // The foot is rigid (no toe bone): as the end pivots, the point on the support rolls along the sole (ball of the foot → toe tip). Sliding is measured by the
      // contact point at the top: its z stays the same throughout the movement.
      const tip = low(fk(samplePose(m.keys, 0.5)), pivot), z0 = tip.z;
      let rise = 0;
      for (let i = 0; i < PHASES; i++) {
        const F = fk(samplePose(m.keys, i / PHASES)), p = low(F, pivot);
        expect(p.y - top, `${id} phase ${i}/${PHASES}: pivot end off its support (m)`).toBeLessThanOrEqual(0.01);
        expect(p.y - top, `${id} phase ${i}/${PHASES}: pivot end inside its support (m)`).toBeGreaterThanOrEqual(-0.005);
        expect(Math.abs(world(F, tip.s, tip.p).z - z0), `${id} phase ${i}/${PHASES}: pivot end slides (m)`).toBeLessThanOrEqual(0.015);
        rise = Math.max(rise, low(F, other).y - top);
      }
      expect(rise, `${id}: the other end of the foot rises (m)`).toBeGreaterThanOrEqual(0.04);
    });
  }
});
