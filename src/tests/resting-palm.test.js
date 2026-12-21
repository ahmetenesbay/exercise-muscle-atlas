// In an arm hanging at the side the palm faces the thigh (neutral grip). The bind pose is the anatomical position (palm forward, full supination); the free hand
// stayed in it: the resting arm in one-arm movements, and the arms in lunge / calf raise / tibialis raise, hung with the palm forward.
// In reality the forearm of a relaxed hanging arm is neutral (palm to the thigh). In movements carrying a dumbbell / plate where the arm always hangs at the side
// (farmers walk, suitcase carry, dumbbell lunge, shrug, side bend) the grip is neutral too.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { palmNormal } from '../motion/hands.js';

const R2D = 180 / Math.PI;
const N = 24;
const built = new Map();
const motionOf = (id) => built.get(id) ?? built.set(id, PATTERNS[catalog[id].pattern](catalog[id].params, id)).get(id);
const ids = Object.keys(catalog);
const DOWN = new THREE.Vector3(0, -1, 0);

function segPoint(p, a, b) {
  const ab = b.clone().sub(a);
  const t = THREE.MathUtils.clamp(p.clone().sub(a).dot(ab) / ab.lengthSq(), 0, 1);
  return a.clone().addScaledVector(ab, t);
}

/**
 * The arm hangs at the side: upper arm and forearm ≤ 30° from vertical, hand within 30 cm of the thigh of the same side and beside it (not in front:
 * hands resting on the knees do not count; in the thigh's own frame). Hands on the floor / bench are far from the thigh.
 */
function hangsBeside(F, s) {
  const sh = F.pos[`upperarm_${s}`], el = F.pos[`forearm_${s}`], wr = F.pos[`hand_${s}`];
  if (el.clone().sub(sh).angleTo(DOWN) * R2D > 30 || wr.clone().sub(el).angleTo(DOWN) * R2D > 30) return false;
  const near = segPoint(wr, F.pos[`thigh_${s}`], F.pos[`shin_${s}`]);
  if (wr.distanceTo(near) > 0.3) return false;
  const v = wr.clone().sub(near).applyQuaternion(F.quat[`thigh_${s}`].clone().invert()); // in the thigh's frame: beside it or in front of it
  return (s === 'L' ? v.x : -v.x) >= Math.abs(v.z);
}

/** Angle of the palm normal (component perpendicular to the forearm) to the torso midline (inward, in the pelvis frame). */
function palmToThigh(F, s) {
  const f = F.pos[`hand_${s}`].clone().sub(F.pos[`forearm_${s}`]).normalize();
  const pr = (v) => v.clone().addScaledVector(f, -v.dot(f)).normalize();
  const medial = new THREE.Vector3(s === 'L' ? -1 : 1, 0, 0).applyQuaternion(F.quat.pelvis);
  return pr(palmNormal(F, s, new THREE.Vector3())).angleTo(pr(medial)) * R2D;
}

const HELD = new Set(['dumbbell', 'plate', 'kettlebell']);
/** Hands hanging at the side at every key of the movement: { id, s, held } (held: one-hand load in the hand). */
function hangingHands() {
  const out = [];
  for (const id of ids) {
    const m = motionOf(id);
    if (m.plantHands) continue;
    const keys = m.keys.map((k) => fk(k));
    for (const s of ['L', 'R']) {
      const tools = m.props.filter((p) => p.attach === `hand_${s}` || p.attach === 'hands' || p.attach === 'dip' || (p.type === 'machine' && p.sideHandles));
      const hands = m.hands && (m.hands.L || m.hands.R ? m.hands[s] : m.hands);
      if (hands || !keys.every((F) => hangsBeside(F, s))) continue;
      if (!tools.length) out.push({ id, s, held: false });
      else if (tools.length === 1 && HELD.has(tools[0].type) && tools[0].attach === `hand_${s}`) out.push({ id, s, held: true });
    }
  }
  return out;
}

describe('a hanging arm turns the palm to the thigh (neutral forearm)', () => {
  const list = hangingHands();
  const check = (held) => {
    const bad = [];
    for (const { id, s } of list.filter((h) => h.held === held)) {
      const m = motionOf(id);
      let worst = 0;
      for (let i = 0; i < N; i++) worst = Math.max(worst, palmToThigh(fk(samplePose(m.keys, i / N)), s));
      if (worst > 25) bad.push(`${id} ${s}: palm ${worst.toFixed(0)}° from the thigh`);
    }
    return bad;
  };

  it('the rule sees the resting arms and the carries', () => {
    const has = (id, s, held) => list.some((h) => h.id === id && h.s === s && h.held === held);
    expect(has('tibialis_raise', 'L', false)).toBe(true);
    expect(has('bayesian_cable_curl', 'L', false)).toBe(true);
    expect(has('suitcase_carry', 'L', false)).toBe(true);
    for (const id of ['farmers_walk', 'walking_lunge', 'step_up']) expect(has(id, 'R', true), id).toBe(true);
    expect(has('suitcase_carry', 'R', true)).toBe(true);
    // Hands on the knees (neck harness) or on the floor (all fours) are not hanging arms.
    expect(list.filter((h) => h.id === 'neck_harness_extension' || h.id === 'stomach_vacuum').map((h) => `${h.id} ${h.s}`)).toEqual([]);
  }, 60000);

  it('empty hands: palm normal within 25° of the thigh (medial) in every phase', () => {
    expect(check(false)).toEqual([]);
  }, 60000);

  it('dumbbell / plate carried at the side (walks, carries, lunges, shrugs): neutral grip within 25°', () => {
    expect(check(true)).toEqual([]);
  }, 60000);
});

// The grip is neutral also in one-dumbbell movements where the arm hangs not at the side but below / in front of the torso (single leg RDL, side bend, one-arm
// and chest supported dumbbell row: palm to the torso / thigh). Only an arm hanging beside the thigh used to fall under the rule; in these the palm stayed forward
// or back (78–86°). In the single leg RDL and side bend the free hand also hangs loose: palm to the thigh.
// With the arms crossed on the chest (GHR, sit-up, side-lying crunch) the palms rest on the chest (used to be 65° open).
describe('neutral grip where the forearm hangs, palms on the chest where the arms cross', () => {
  const D = new THREE.Vector3(0, -1, 0);
  const forearmHangs = (F, s) => F.pos[`hand_${s}`].clone().sub(F.pos[`forearm_${s}`]).angleTo(D) * R2D <= 30;
  const worstPalm = (id, s) => {
    const m = motionOf(id);
    let worst = 0;
    for (let i = 0; i < N; i++) worst = Math.max(worst, palmToThigh(fk(samplePose(m.keys, i / N)), s));
    return worst;
  };

  it('a single dumbbell with the forearm hanging (rows, single-leg RDL, side bend) grips neutral within 25°', () => {
    const list = [];
    for (const id of ids) {
      const m = motionOf(id), grip = catalog[id].params?.grip;
      if (grip && grip !== 'neutral') continue;
      const keys = m.keys.map((k) => fk(k));
      for (const s of ['L', 'R']) {
        const tools = m.props.filter((p) => p.attach === `hand_${s}` || p.attach === 'hands');
        if (tools.length === 1 && tools[0].type === 'dumbbell' && tools[0].attach === `hand_${s}` && keys.every((F) => forearmHangs(F, s))) list.push({ id, s });
      }
    }
    for (const id of ['single_leg_romanian_deadlift', 'dumbbell_side_bend', 'single_arm_dumbbell_row']) expect(list.some((h) => h.id === id && h.s === 'R'), id).toBe(true);
    const bad = list.map(({ id, s }) => [id, s, worstPalm(id, s)]).filter(([, , w]) => w > 25).map(([id, s, w]) => `${id} ${s}: palm ${w.toFixed(0)}° from the thigh`);
    expect(bad).toEqual([]);
  }, 60000);

  it('the free hand of the single-leg RDL and the side bend hangs palm to the thigh (within 25°)', () => {
    const bad = ['single_leg_romanian_deadlift', 'dumbbell_side_bend'].map((id) => [id, worstPalm(id, 'L')]).filter(([, w]) => w > 25);
    expect(bad.map(([id, w]) => `${id} L: ${w.toFixed(0)}°`)).toEqual([]);
  }, 60000);

  it('arms crossed on the chest: the palm faces the chest (within 35°)', () => {
    const bad = [], seen = [];
    for (const id of ids) {
      const m = motionOf(id);
      const keys = m.keys.map((k) => fk(k));
      for (const s of ['L', 'R']) {
        if (m.props.some((p) => p.attach === `hand_${s}` || p.attach === 'hands')) continue;
        // The hand is past the midline, in front of the chest and close to it.
        const crossed = keys.every((F) => {
          const l = F.pos[`hand_${s}`].clone().sub(F.pos.chest).applyQuaternion(F.quat.chest.clone().invert());
          return (s === 'L' ? l.x : -l.x) < 0.02 && l.z > 0 && l.length() < 0.35;
        });
        if (!crossed) continue;
        seen.push(id);
        let worst = 0;
        for (let i = 0; i < N; i++) {
          const F = fk(samplePose(m.keys, i / N));
          worst = Math.max(worst, palmNormal(F, s, new THREE.Vector3()).angleTo(new THREE.Vector3(0, 0, -1).applyQuaternion(F.quat.chest)) * R2D);
        }
        if (worst > 35) bad.push(`${id} ${s}: palm ${worst.toFixed(0)}° from the chest`);
      }
    }
    expect(seen).toContain('glute_ham_raise');
    expect(bad).toEqual([]);
  }, 60000);
});
