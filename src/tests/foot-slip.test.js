// A foot, hand or knee on the floor does not slide. In the hip thrust the feet slid 17 cm under the lifter, in the close-grip push-up the toes 16 cm, in the
// bird dog the whole body 21 cm over the supporting hand and knee (user report 2026-12-24). The old check (anatomy.js SLIDE) only looked at
// movements with foot planting in every key, so the ones seated from another point (neck, hands, knees) were never measured.
// Measure: tools/slip-scan.mjs.
import { describe, it, expect } from 'vitest';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { measure } from '../motion/anatomy.js';
import { slipOf, TOUCH } from '../../tools/slip-scan.mjs';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const all = Object.fromEntries(Object.keys(catalog).map((id) => [id, slipOf(motionOf(id))]));

/** Largest slide of a touching limb (m). */
const SLIP = 0.015;
/** Walking / running on the spot, as on a treadmill: the standing foot goes back with the belt, never forward, and the other foot is lifted past it. */
const TREADMILL = ['farmers_walk', 'suitcase_carry', 'sprint'];
/** Turning the foot on the floor is the exercise itself (the edge of the sole rolls and the band pulls it). */
const FOOT_TURNS = { banded_ankle_inversion: 'foot_R', banded_ankle_eversion: 'foot_R' };
/**
 * The knee that leaves the mat in the bird dog: the thigh hangs vertically from the hip, so the knee's arc starts horizontally and it skims the mat for a
 * few cm (the usual cue is to slide the leg back first). The supporting knee is checked separately below.
 */
const KNEE_LEAVES = { id: 'bird_dog', slip: 0.04 };
/** Feet that carry the exercise: on the floor from start to finish. */
const STANDS = {
  barbell_hip_thrust: ['foot_L', 'foot_R'], glute_bridge: ['foot_L', 'foot_R'], sit_up: ['foot_L', 'foot_R'], crunch: ['foot_L', 'foot_R'],
  walking_lunge: ['foot_L', 'foot_R'], sissy_squat: ['foot_L', 'foot_R'], inverted_row: ['foot_L', 'foot_R'],
  push_up: ['foot_L', 'foot_R', 'hand_L', 'hand_R'], close_grip_push_up: ['foot_L', 'foot_R', 'hand_L', 'hand_R'],
  single_leg_romanian_deadlift: ['foot_L'], cable_knee_drive: ['foot_L'], cable_glute_kickback: ['foot_L'], bulgarian_split_squat: ['foot_L'],
};

describe('a limb touching the floor does not slide on it', () => {
  it('covers the catalogue and exempts only real exercises', () => {
    expect(Object.keys(all).length).toBe(141);
    for (const id of [...TREADMILL, ...Object.keys(FOOT_TURNS), ...Object.keys(STANDS)]) expect(catalog[id], id).toBeTruthy();
  });
  for (const id of Object.keys(catalog)) {
    if (TREADMILL.includes(id)) continue;
    it(id, () => {
      for (const [limb, v] of Object.entries(all[id])) {
        if (FOOT_TURNS[id] === limb) continue;
        const max = id === KNEE_LEAVES.id && limb.startsWith('knee') ? KNEE_LEAVES.slip : SLIP;
        expect(v.slip, `${id} ${limb} slides (m): node tools/slip-scan.mjs ${id}`).toBeLessThanOrEqual(max);
      }
    });
  }
  for (const id of TREADMILL) {
    it(`${id}: the standing foot only goes back, each foot is off the floor in its swing`, () => {
      for (const limb of ['foot_L', 'foot_R']) {
        const v = all[id][limb];
        expect(v.forward, `${id} ${limb} dragged forward on the floor (m)`).toBeLessThanOrEqual(SLIP);
        expect(v.contact, `${id} ${limb} share of the rep on the floor`).toBeLessThan(0.75);
        expect(v.contact, `${id} ${limb} share of the rep on the floor`).toBeGreaterThan(0.2);
        expect(v.low, `${id} ${limb} lift in the swing (m)`).toBeGreaterThan(0.03);
      }
    });
  }
});

it('bird dog: the supporting knee, foot and hand stay on their spot while the other side is stretched out', () => {
  const keys = motionOf('bird_dog').keys;
  for (const [from, limbs] of [[0, ['shin_R', 'foot_R', 'hand_L']], [0.5, ['shin_L', 'foot_L', 'hand_R']]]) {
    const F0 = fk(samplePose(keys, from));
    for (let i = 1; i <= 24; i++) {
      const F = fk(samplePose(keys, from + i / 48));
      for (const j of limbs) expect(F.pos[j].distanceTo(F0.pos[j]), `${j} at ${from + i / 48}`).toBeLessThan(0.01);
    }
  }
});

describe('a foot that carries the exercise stays on the floor', () => {
  for (const [id, limbs] of Object.entries(STANDS)) {
    it(`${id}: ${limbs.join(', ')}`, () => {
      for (const l of limbs) expect(all[id][l].low, `${id} ${l} largest gap above the floor (m)`).toBeLessThanOrEqual(TOUCH);
    });
  }
});

describe('fixed feet do not spoil the form', () => {
  const at = (id, p) => { const pose = samplePose(motionOf(id).keys, p); return { F: fk(pose), M: measure(pose) }; };
  const shinTilt = (F) => Math.atan2(F.pos.shin_L.z - F.pos.foot_L.z, F.pos.shin_L.y - F.pos.foot_L.y) * 180 / Math.PI;
  for (const id of ['barbell_hip_thrust', 'glute_bridge']) {
    it(`${id}: at the top the shins are upright and the knees bent about 90°`, () => {
      const { F, M } = at(id, 0.5);
      expect(Math.abs(shinTilt(F)), 'shin from vertical (°)').toBeLessThan(10);
      expect(M.knee_flex_L, 'knee (°)').toBeGreaterThan(75);
      expect(M.knee_flex_L, 'knee (°)').toBeLessThan(105);
    });
  }
  it('walking lunge: at the bottom the front shin is upright, the rear knee is just above the floor', () => {
    const { F, M } = at('walking_lunge', 0);
    expect(Math.abs(shinTilt(F)), 'front shin from vertical (°)').toBeLessThan(15);
    expect(M.knee_flex_L).toBeGreaterThan(75);
    expect(M.knee_flex_R).toBeGreaterThan(75);
    expect(F.pos.shin_R.y, 'rear knee joint height (m)').toBeGreaterThan(0.05);
    expect(F.pos.shin_R.y, 'rear knee joint height (m)').toBeLessThan(0.16);
  });
});
