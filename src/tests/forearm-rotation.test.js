// Forearm rotation (pronation / supination) is in the anatomical range and palm direction is as the movement pattern wants (2026-12-18 wrist rotation).
//
// Limit: from neutral (thumb forward, arm at the side) at most 90° of pronation and supination each way. Source: AAOS (Greene & Heckman 1994)
// pronation 80° / supination 80°; Boone & Azen 1979 (J Bone Joint Surg Am 61:756) pronation 76° / supination 82°; Norkin & White,
// "Measurement of Joint Motion" 80 / 80. Limit = normal + 10° margin. The bind pose (palm forward) is the anatomical position = full supination,
// +90° from neutral; the measure (anatomy.js forearmRotation) is from the bind pose: range [-180°, 0°].
//
// Measured with an anatomical decomposition: the hand first rotates about the forearm axis relative to the forearm (radius crosses over the ulna), then at the wrist
// there is only deviation and flexion (no rotation about the wrist's own axis). Swing-twist decomposition counted the combination of wrist flexion and deviation
// as "rotation" (at the bottom of the push-up the wrist was 46° extended + 38° ulnar: 16° of false pronation).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose, euler } from '../motion/pose.js';
import { fk, BIND_POS } from '../motion/fk.js';
import { forearmRotation, ROM, FOREARM_ROM, N_PHASES } from '../motion/anatomy.js';
import { palmNormal, thumbAxis, LEVER_THUMB } from '../motion/hands.js';
import { createProp, placeProp } from '../motion/props.js';
import { BIND } from '../motion/pose.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
// Movements are built once (every test walks the whole catalog).
const built = new Map();
const motionOf = (id) => built.get(id) ?? built.set(id, PATTERNS[catalog[id].pattern](catalog[id].params, id)).get(id);
const ids = Object.keys(catalog);
/** Axis of the forearm bone (elbow → wrist), bind pose. */
const AXIS_L = new THREE.Vector3(...BIND_POS.hand_L).sub(new THREE.Vector3(...BIND_POS.forearm_L)).normalize();
/** Turns a rotation given in the axis frame (local y → forearm axis) into the hand's local rotation. */
const inAxisFrame = (q) => { const B = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), AXIS_L); return B.clone().multiply(q).multiply(B.invert()); };
const handPose = (q) => ({ ...BIND, joints: { hand_L: euler(q) } });

describe('forearm rotation is measured anatomically (pronation in the forearm, the wrist only bends)', () => {
  it('wrist extension with ulnar deviation alone is not forearm rotation', () => {
    for (const [ext, dev] of [[-46, -38], [-90, 20], [-60, -30], [40, 25]]) {
      // Deviation (palm axis, z) then flexion (thumb axis, x): the two degrees of freedom of the wrist; no forearm rotation.
      const q = inAxisFrame(new THREE.Quaternion().setFromEuler(new THREE.Euler(ext * D2R, 0, -dev * D2R, 'YZX')));
      expect(Math.abs(forearmRotation(fk(handPose(q)), 'L')), `ext ${ext} dev ${dev}`).toBeLessThan(1);
    }
  });
  it('a pure turn about the forearm bone reads as that much pronation (−) or supination (+)', () => {
    for (const a of [-170, -120, -60, -10]) {
      const q = new THREE.Quaternion().setFromAxisAngle(AXIS_L, -a * D2R); // left hand: +x is the thumb, pronation turns the thumb inward
      expect(forearmRotation(fk(handPose(q)), 'L'), `${a}`).toBeCloseTo(a, 0);
    }
  });
  it('the ROM row is neutral ±90°: from full supination (anatomical position, 0°) to full pronation (−180°)', () => {
    expect(FOREARM_ROM).toEqual([-180, 0]);
    // The ROM row has 1° numeric slack on top: a resting arm is exactly in the bind pose (0).
    expect(ROM.forearm_rot).toEqual([-180, 1]);
  });
});

describe('no exercise rotates the forearm beyond ±90° from neutral', () => {
  it('every catalog phase, both arms: pronation ≤ 90° and supination ≤ 90° from neutral', () => {
    const bad = [];
    for (const id of ids) {
      const m = motionOf(id);
      let worst = null;
      for (let i = 0; i < N_PHASES; i++) {
        const F = fk(samplePose(m.keys, i / N_PHASES));
        for (const s of ['L', 'R']) {
          const r = forearmRotation(F, s), over = Math.max(r - 0, -180 - r);
          // 0.5°: floating point slack (the hand in the bind pose is exactly 0°).
          if (over > 0.5 && (!worst || over > worst.over)) worst = { over, txt: `${id} t=${(i / N_PHASES).toFixed(2)} ${s}: ${r > 0 ? 'supination' : 'pronation'} ${Math.abs(r + 90).toFixed(0)}° from neutral` };
        }
      }
      if (worst) bad.push(worst.txt);
    }
    expect(bad).toEqual([]);
  }, 60000); // the whole catalog is built
});

/**
 * Palm direction is preserved: the pattern's hand direction target (on a bar the thumb axis along the bar, on the floor the palm flat, with a dumbbell the pattern's palm direction,
 * on a machine handle the thumb along the handle) changes by at most 15° when the rotation limit is applied.
 */
describe('palm direction targets are kept (≤ 15°)', () => {
  const COS = Math.cos(15 * D2R);
  const proj = (v, f) => v.clone().addScaledVector(f, -v.dot(f)).normalize();
  const J = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
  const BAR = new Set(['barbell', 'ez_bar', 'pullup_bar', 'handle_bar', 'roller']);

  it('bars: the thumb axis lies along the bar', () => {
    const bad = [];
    for (const id of ids) {
      const m = motionOf(id), spec = m.props.find((p) => p.attach === 'hands' && BAR.has(p.type));
      if (!spec) continue;
      const obj = createProp(spec);
      let worst = 0;
      for (let i = 0; i < N_PHASES; i++) {
        const F = fk(samplePose(m.keys, i / N_PHASES));
        placeProp(obj, J(F));
        const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(obj.quaternion);
        for (const s of ['L', 'R']) worst = Math.max(worst, Math.acos(Math.min(1, Math.abs(thumbAxis(F, s, new THREE.Vector3()).dot(ax)))) * R2D);
      }
      if (worst > 15) bad.push(`${id}: ${worst.toFixed(0)}°`);
    }
    expect(bad).toEqual([]);
  });

  it('hands planted on the floor stay flat', () => {
    for (const id of ids) {
      const m = motionOf(id);
      if (!m.plantHands) continue;
      for (let i = 0; i < N_PHASES; i++) {
        const F = fk(samplePose(m.keys, i / N_PHASES));
        for (const s of ['L', 'R']) expect(-palmNormal(F, s, new THREE.Vector3()).y, `${id} ${i} ${s}`).toBeGreaterThan(COS);
      }
    }
  });

  it('dumbbells: the palm faces the pattern direction at each key', () => {
    const bad = [];
    for (const id of ids) {
      const m = motionOf(id);
      if (!m.palmDir) continue;
      const held = (s) => m.props.some((p) => p.type === 'dumbbell' && p.attach === `hand_${s}`);
      m.keys.forEach((k, ki) => {
        const F = fk(k), dir = m.palmDir[ki % m.palmDir.length];
        for (const s of ['L', 'R']) {
          if (!held(s)) continue;
          const f = F.pos[`hand_${s}`].clone().sub(F.pos[`forearm_${s}`]).normalize();
          const tg = new THREE.Vector3(dir[0] * (s === 'L' ? 1 : -1), dir[1], dir[2]).normalize().applyQuaternion(F.quat.chest);
          const a = Math.acos(Math.min(1, proj(palmNormal(F, s, new THREE.Vector3()), f).dot(proj(tg, f)))) * R2D;
          if (a > 15) bad.push(`${id} key ${ki} ${s}: ${a.toFixed(0)}°`);
        }
      });
    }
    expect(bad).toEqual([]);
  });

  it('machine handles: the thumb axis points along the handle', () => {
    const bad = [];
    for (const id of ids) {
      const m = motionOf(id), mach = m.props.find((p) => p.type === 'machine' && LEVER_THUMB[p.kind]);
      if (!mach) continue;
      for (let i = 0; i < N_PHASES; i++) {
        const F = fk(samplePose(m.keys, i / N_PHASES));
        ['L', 'R'].forEach((s, k) => {
          const f = F.pos[`hand_${s}`].clone().sub(F.pos[`forearm_${s}`]).normalize();
          const a = Math.acos(Math.min(1, proj(thumbAxis(F, s, new THREE.Vector3()), f).dot(proj(LEVER_THUMB[mach.kind][k], f)))) * R2D;
          if (a > 15) bad.push(`${id} ${i} ${s}: ${a.toFixed(0)}°`);
        });
      }
    }
    expect(bad).toEqual([]);
  });
});
