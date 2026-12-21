import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { gripPoint, thumbAxis, palmNormal, fingerDir } from '../motion/hands.js';
import { createProp, placeProp, GRIP_SPAN, HAND_HALF } from '../motion/props.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const jointsOf = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
const FRAMES = 8;

function segDist(p, a, b) {
  const ab = new THREE.Vector3().subVectors(b, a);
  const t = THREE.MathUtils.clamp(new THREE.Vector3().subVectors(p, a).dot(ab) / ab.lengthSq(), 0, 1);
  return a.clone().addScaledVector(ab, t).distanceTo(p);
}

describe('hands on the floor lie flat', () => {
  for (const id of ['push_up', 'close_grip_push_up', 'scapular_push_up', 'bird_dog', 'mountain_climber', 'stomach_vacuum']) {
    it(`${id}: palms down, fingers forward along the floor, nothing under the floor`, () => {
      for (const k of motionOf(id).keys) {
        const F = fk(k);
        for (const s of ['L', 'R']) {
          if (F.pos[`hand_${s}`].y > 0.15) continue; // the hand is not on the floor in this frame (e.g. the raised arm in bird dog)
          expect(palmNormal(F, s, new THREE.Vector3()).y, `${id} ${s} palm faces down`).toBeLessThan(-0.85);
          expect(Math.abs(fingerDir(F, s, new THREE.Vector3()).y), `${id} ${s} fingers level`).toBeLessThan(0.3);
          expect(F.pos[`fingers_${s}`].y).toBeGreaterThan(0);
        }
      }
    });
  }
});

describe('hands wrap what they hold', () => {
  const held = Object.keys(catalog).flatMap((id) => motionOf(id).props
    .filter((p) => p.grips !== false && /^hand/.test(p.attach) && ['barbell', 'ez_bar', 'dumbbell', 'pullup_bar', 'handle_bar', 'roller', 'kettlebell', 'cable', 'machine'].includes(p.type)
      && !(p.type === 'dumbbell' && p.attach === 'hands'))
    .map((p) => [id, p]));

  it('covers the hand-held props of the catalogue', () => expect(held.length).toBeGreaterThan(60));

  for (const [id, spec] of held) {
    it(`${id} ${spec.type}@${spec.attach}: each holding hand's grip point lies on the handle, handle across the palm`, () => {
      const m = motionOf(id);
      const obj = createProp(spec);
      for (let f = 0; f < FRAMES; f++) {
        const F = fk(samplePose(m.keys, f / FRAMES));
        placeProp(obj, jointsOf(F));
        const grips = obj.userData.grips;
        expect(grips?.length, 'prop reports its handles').toBeGreaterThan(0);
        for (const { side, a, b } of grips) {
          const g = gripPoint(F, side, new THREE.Vector3());
          expect(segDist(g, a, b), `${id} f${f} ${side} grip→handle (m)`).toBeLessThan(0.015);
          const axis = new THREE.Vector3().subVectors(b, a).normalize();
          expect(Math.abs(axis.dot(thumbAxis(F, side, new THREE.Vector3()))), `${id} f${f} ${side} handle across palm`).toBeGreaterThan(0.8); // at most ~37° in transitions between keyframes
        }
      }
    });
  }
});

describe('the whole hand fits on the grip section of a two-hand bar', () => {
  // With short-handled implements (ab wheel) the hand overhung the end of the handle: the palm was on the chrome cap, the fingers in the air.
  const bars = Object.keys(catalog).flatMap((id) => motionOf(id).props.filter((p) => p.attach === 'hands' && GRIP_SPAN[p.type]).map((p) => [id, p]));
  it('covers the ab wheel', () => expect(bars.some(([id]) => id === 'ab_wheel_rollout')).toBe(true));
  for (const [id, spec] of bars) {
    it(`${id} ${spec.type}: each hand (±${HAND_HALF * 100} cm around the grip point) stays on the grip, every frame`, () => {
      const m = motionOf(id);
      const [lo, hi] = GRIP_SPAN[spec.type];
      for (let f = 0; f < FRAMES; f++) {
        const F = fk(samplePose(m.keys, f / FRAMES));
        const half = gripPoint(F, 'L', new THREE.Vector3()).distanceTo(gripPoint(F, 'R', new THREE.Vector3())) / 2;
        expect(half, `${id} f${f} grip half-width (m)`).toBeGreaterThan(lo + HAND_HALF - 0.01);
        expect(half, `${id} f${f} grip half-width (m)`).toBeLessThan(hi - HAND_HALF + 0.01);
      }
    });
  }
});

const handAngle = (a, b) => {
  const q = (e) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...(e ?? [0, 0, 0]).map(THREE.MathUtils.degToRad), 'XZY'));
  return THREE.MathUtils.radToDeg(q(a).angleTo(q(b)));
};

describe('the hand keeps the motion the exercise gives it', () => {
  for (const id of ['wrist_curl', 'reverse_wrist_curl']) {
    it(`${id}: the wrist still bends through the rep after the grip is fitted`, () => {
      const [a, b] = motionOf(id).keys;
      expect(handAngle(a.joints.hand_L, b.joints.hand_L)).toBeGreaterThan(40);
    });
  }
  for (const id of ['crunch', 'bicycle_crunch', 'sit_up', 'lying_leg_raise', 'dead_bug', 'glute_bridge']) {
    it(`${id}: free hands do not flip between keys`, () => {
      const keys = motionOf(id).keys;
      for (let i = 0; i < keys.length; i++) for (const s of ['L', 'R']) {
        const j = `hand_${s}`;
        expect(handAngle(keys[i].joints[j], keys[(i + 1) % keys.length].joints[j]), `${id} ${j} k${i}`).toBeLessThan(45);
      }
    });
  }
});

describe('grip direction', () => {
  const palmZ = (id, side = 'L', key = 0) => palmNormal(fk(motionOf(id).keys[key]), side, new THREE.Vector3());
  it('overhand deadlift: palms face the body (backward)', () => expect(palmZ('conventional_deadlift').z).toBeLessThan(-0.5));
  it('underhand barbell curl: palms face forward at the bottom', () => expect(palmZ('barbell_curl').z).toBeGreaterThan(0.5));
  it('chin-up palms face the body, pull-up palms face away', () => {
    expect(palmZ('chin_up').z).toBeLessThan(-0.3);
    expect(palmZ('pull_up').z).toBeGreaterThan(0.3);
  });
});
