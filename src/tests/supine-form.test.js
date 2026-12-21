// Posture of movements lying face up on the floor: arms beside the torso or straight to the ceiling and parallel, feet hip width apart,
// straight legs together. In the visual review (crunch, dead bug, lying leg raise) the arms were 25–35° open from the torso, knees "V", straight legs
// apart at the top. Root cause: for an arm written as a world direction the given direction is the bone's local axis; the model's arm is slanted in the bind
// pose (shoulder→elbow 9°, elbow→wrist 12° outward), adding to the 6–8° outward opening the patterns gave.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { measure } from '../motion/anatomy.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const FRAMES = 8;
const R2D = 180 / Math.PI;
const each = (id, fn) => { const m = motionOf(id); for (let f = 0; f < FRAMES; f++) fn(fk(samplePose(m.keys, f / FRAMES)), f); };
/** Angle of the shoulder → wrist line outward from the torso's sagittal plane (degrees). */
const armOut = (F, s) => {
  const a = F.pos[`hand_${s}`].clone().sub(F.pos[`upperarm_${s}`]).normalize();
  return Math.asin(a.dot(new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat.chest)) * (s === 'L' ? 1 : -1)) * R2D;
};
const ankles = (F) => F.pos.foot_L.clone().sub(F.pos.foot_R).dot(new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat.pelvis));

describe('lying on the back', () => {
  for (const id of ['lying_leg_raise', 'glute_bridge']) {
    it(`${id}: arms lie along the body, hands beside the hips (≤ 10° out)`, () => {
      each(id, (F, f) => { for (const s of ['L', 'R']) expect(armOut(F, s), `${id} f${f} ${s} arm out (°)`).toBeLessThan(10); });
    });
  }
  it('dead bug: arms point at the ceiling, parallel (≤ 6° out)', () => {
    const F = fk(motionOf('dead_bug').keys[0]);
    for (const s of ['L', 'R']) expect(Math.abs(armOut(F, s)), `${s} arm out (°)`).toBeLessThan(6);
  });
  for (const id of ['crunch', 'sit_up', 'glute_bridge']) {
    it(`${id}: feet hip-width apart (ankles ≤ 24 cm)`, () => {
      each(id, (F, f) => expect(ankles(F), `${id} f${f} ankle gap (m)`).toBeLessThan(0.24));
    });
  }
  for (const id of ['crunch', 'bicycle_crunch']) {
    it(`${id}: the neck curls with the trunk (chin drawn in, not thrown back): neck flexion ≥ 60% of trunk flexion`, () => {
      // Visual review: at the top of the crunch the head looked thrown back, chin up (neck 12° while the torso flexes 34°).
      for (const k of motionOf(id).keys) {
        const M = measure(k);
        if (M.trunk_flex < 10) continue;
        expect(M.neck_flex, `${id} neck vs trunk ${M.trunk_flex.toFixed(0)}° (°)`).toBeGreaterThan(0.6 * M.trunk_flex);
      }
    });
  }
  it('bicycle crunch: the legs pass each other, never both tucked at once (feet ≥ 15 cm apart along the body)', () => {
    // Visual review: the joint space interpolation of 2 keys put both legs in the same pose at phases 0.25 and 0.75.
    const m = motionOf('bicycle_crunch');
    for (let f = 0; f < 16; f++) {
      const F = fk(samplePose(m.keys, f / 16));
      const inv = F.quat.pelvis.clone().invert();
      const d = F.pos.foot_L.clone().sub(F.pos.foot_R).applyQuaternion(inv);
      expect(Math.hypot(d.y, d.z), `f${f}/16 feet apart in the sagittal plane (m)`).toBeGreaterThan(0.15);
    }
  });
  it('lying leg raise: straight legs stay together all the way up (ankles ≤ 12 cm)', () => {
    each('lying_leg_raise', (F, f) => expect(ankles(F), `f${f} ankle gap (m)`).toBeLessThan(0.12));
  });
});

// Hip thrust and bridge: feet hip width apart, knees above the feet, toes forward or slightly out.
// Visual review (barbell_hip_thrust #1): feet 48 cm (3.3 times hip width), knees turned out, toes 25° out ("wide" stance).
const kneesX = (F) => F.pos.shin_L.clone().sub(F.pos.shin_R).dot(new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat.pelvis));
const toeOut = (F, s) => {
  const f = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat[`foot_${s}`]);
  return Math.atan2(Math.abs(f.x), Math.hypot(f.y, f.z)) * R2D;
};
describe('hip thrust and glute bridge: feet under the knees, hip-width apart', () => {
  for (const id of ['barbell_hip_thrust', 'glute_bridge']) {
    it(`${id}: ankles hip-width apart (14–24 cm)`, () => {
      each(id, (F, f) => {
        expect(ankles(F), `${id} f${f} ankle gap (m)`).toBeLessThan(0.24);
        expect(ankles(F), `${id} f${f} ankle gap (m)`).toBeGreaterThan(0.14);
      });
    });
    it(`${id}: knees stay over the feet (knee and ankle gaps within 5 cm)`, () => {
      each(id, (F, f) => expect(Math.abs(kneesX(F) - ankles(F)), `${id} f${f} knee–ankle gap difference (m)`).toBeLessThan(0.05));
    });
    it(`${id}: toes point forward or slightly out (≤ 15°)`, () => {
      each(id, (F, f) => { for (const s of ['L', 'R']) expect(toeOut(F, s), `${id} f${f} ${s} toe-out (°)`).toBeLessThanOrEqual(15); });
    });
  }
});
