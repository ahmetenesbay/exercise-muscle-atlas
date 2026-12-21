import { it, expect } from 'vitest';
import * as THREE from 'three';
import { PATTERNS } from '../motion/patterns.js';
import { fk } from '../motion/fk.js';
import cat from '../data/exercises.json';

// The knees do not cross in the torso's own left-right axis (chest x): the left knee stays left of the right knee.
// In movements with legs crossed over (side crunch: the top foot is planted in front of the bottom leg) the knees stack
// along the side axis: there the check is that the knees do not enter each other (centres more than 12 cm apart).
const CROSSED = new Set(['side_lying_lateral_crunch']);
it('no exercise crosses the knees past each other', () => {
  const bad = [];
  for (const [id, e] of Object.entries(cat)) {
    const f = PATTERNS[e.pattern];
    if (!f) continue;
    for (const k of f(e.params, id).keys) {
      const F = fk(k);
      const x = new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat.pelvis);
      const gap = CROSSED.has(id) ? F.pos.shin_L.distanceTo(F.pos.shin_R) : F.pos.shin_L.clone().sub(F.pos.shin_R).dot(x);
      if (gap < 0.12) { bad.push(`${id} ${gap.toFixed(3)}`); break; }
    }
  }
  expect(bad).toEqual([]);
});
