// Hanging leg raise: the abs curl the pelvis up (posterior pelvic tilt), the torso stays slightly behind under the bar. In the visual review (D#1)
// the legs rose only from the hips while pelvis and torso stayed dead vertical: the movement looked like a hip flexor swing.
import { it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { fk } from '../motion/fk.js';

it('hanging leg raise: at the top the pelvis is curled back (≥ 12°) while the legs stay at or above horizontal', () => {
  const id = 'hanging_leg_raise';
  const m = PATTERNS[catalog[id].pattern](catalog[id].params, id);
  const top = fk(m.keys[1]);
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(top.quat.pelvis);
  // If the pelvis's forward axis has turned upwards, the pelvis is curled backwards (counterclockwise seen from the right).
  expect(Math.asin(fwd.y) * 180 / Math.PI, 'pelvis curled back (°)').toBeGreaterThan(12);
  for (const s of ['L', 'R']) {
    const leg = top.pos[`foot_${s}`].clone().sub(top.pos[`thigh_${s}`]);
    expect(leg.y, `${s} foot no lower than the hip (m)`).toBeGreaterThan(-0.05);
  }
});
