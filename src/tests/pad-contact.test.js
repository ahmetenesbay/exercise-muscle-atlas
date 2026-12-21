// Pad contact rule: the pad the body rests on (bench pad, hip seat, decline thigh pad, machine back / chest pad)
// touches the body and does not go into it. Pads used to be placed at fixed distances from the joints: the shoulder girdle was 2 cm into the back pad, the hips 2 cm
// into the seat, on the decline bench the shins were 4 cm into the thigh pad, lying on the side the bottom shoulder was 5 cm into the pad (collision scan
// 2026-12-18). Measure: the scanner's bone hull (src/motion/envelope.js); hands and fingers are not counted (grip).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { createProp, placeProp, fixedPadBoxes } from '../motion/props.js';
import { envelopeDeepest, PAD_BONES } from '../motion/envelope.js';

const PHASES = 16;
/** Accepted penetration (m): the hull over-measures by ~0.5 cm, skin compresses ~1 cm; the scanner's hard equipment threshold is 1.5 cm. */
const LIMIT = 0.012;
/**
 * On seat and thigh pads (hip bent) the pelvis hull is not counted: in the skin the hip flesh turns with the thigh, the hull that turns rigidly with the pelvis
 * hangs into the seat (in the shoulder press the hull is 4.9 cm into the seat while the skin does not touch). The scanner measures the pelvis's real penetration into the seat with the skin
 * (tools/tests/collision-scan.test.mjs).
 */
const SEAT_BONES = PAD_BONES.filter((b) => b !== 'pelvis');
const J = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);

/** World points ~2 cm apart on the box surface: local dimensions (size, center) and the matrix taking local to world. */
function boxSurface({ size, center }, M) {
  const out = [];
  const n = size.map((s) => Math.max(1, Math.ceil(s / 0.02)));
  for (let a = 0; a < 3; a++) for (const side of [-1, 1]) {
    const b = (a + 1) % 3, c = (a + 2) % 3;
    for (let i = 0; i <= n[b]; i++) for (let j = 0; j <= n[c]; j++) {
      const l = [0, 0, 0];
      l[a] = center[a] + (side * size[a]) / 2;
      l[b] = center[b] + size[b] * (i / n[b] - 0.5);
      l[c] = center[c] + size[c] * (j / n[c] - 0.5);
      out.push(new THREE.Vector3(...l).applyMatrix4(M));
    }
  }
  return out;
}
/** The machine's flat pad (back / chest): contact face point, normal (towards the body), up direction; width × length × 7 cm thickness. */
function padBox(point, normal, up, w, h) {
  const u = up.clone().addScaledVector(normal, -up.dot(normal)).normalize(), x = new THREE.Vector3().crossVectors(u, normal);
  const M = new THREE.Matrix4().makeBasis(x, u, normal).setPosition(point.clone().addScaledVector(normal, -0.035));
  return boxSurface({ size: [w, h, 0.07], center: [0, 0, 0] }, M);
}

const underCases = Object.keys(catalog).flatMap((id) => {
  const m = motionOf(id);
  return m.props.filter((p) => p.type === 'pad' && p.attach === 'under').map((p) => [id, m, p]);
});
const machineCases = Object.keys(catalog).flatMap((id) => {
  const m = motionOf(id);
  return m.props.filter((p) => p.type === 'machine').map((p) => [id, m, p]);
});

describe('a bench pad touches the body and does not sink into it', () => {
  it('finds the pad exercises', () => expect(underCases.length).toBeGreaterThan(10));
  for (const [id, m, spec] of underCases) {
    it(id, () => {
      const obj = createProp(spec);
      for (let i = 0; i < PHASES; i++) {
        const F = fk(samplePose(m.keys, i / PHASES));
        placeProp(obj, J(F));
        obj.updateMatrixWorld(true);
        obj.traverse((o) => {
          if (!o.userData.box) return;
          for (let x = o; x; x = x.parent) if (x.visible === false) return;
          const d = envelopeDeepest(F, boxSurface(o.userData.box, o.matrixWorld), o.name === 'pad' ? PAD_BONES : SEAT_BONES);
          expect(d, `${id} phase ${i}/${PHASES} ${o.name} sinks into the body (m)`).toBeLessThanOrEqual(LIMIT);
        });
        const top = obj.getObjectByName('pad');
        // The body is on the pad at every phase (on the inclined bench the back used to be 3 cm in the air).
        expect(envelopeDeepest(F, boxSurface(top.userData.box, top.matrixWorld), PAD_BONES), `${id} phase ${i}/${PHASES} the body is off the pad (m)`).toBeGreaterThan(-0.01);
      }
    });
  }
});

describe('a machine back / chest pad touches the body and does not sink into it', () => {
  const padded = machineCases.filter(([, , spec]) => { const o = createProp(spec); return o.userData.backrest || o.userData.chestpad; });
  it('finds the padded machines', () => expect(padded.length).toBeGreaterThan(6));
  for (const [id, m, spec] of padded) {
    it(id, () => {
      const obj = createProp(spec);
      const pads = [obj.userData.backrest && { ...obj.userData.backrest, w: 0.36, h: 0.62 }, obj.userData.chestpad && { ...obj.userData.chestpad, w: 0.34, h: obj.userData.chestpad.height }].filter(Boolean);
      for (const p of pads) {
        const pts = padBox(p.point, p.normal, new THREE.Vector3(...spec.up), p.w, p.h);
        let touch = -Infinity;
        for (let i = 0; i < PHASES; i++) {
          const F = fk(samplePose(m.keys, i / PHASES));
          const d = envelopeDeepest(F, pts, SEAT_BONES);
          expect(d, `${id} phase ${i}/${PHASES} pad sinks into the body (m)`).toBeLessThanOrEqual(LIMIT);
          touch = Math.max(touch, d);
        }
        expect(touch, `${id} the body never touches the pad (m)`).toBeGreaterThan(-0.03);
      }
    });
  }
});

// The pad of fixed equipment (preacher, hyperextension bench) stays put during the movement; the body rests on it. The pattern used to place the pad
// at a fixed distance from the joints: the armpit end of the preacher pad was 16 cm into the chest, at the bottom of the back extension the belly and groin
// were 11 cm into the hyper pad (collision scan 2026-12-19).
describe('a fixed pad (preacher, hyperextension bench) touches the body and does not sink into it', () => {
  const fixedCases = Object.keys(catalog).flatMap((id) => {
    const m = motionOf(id);
    return m.props.filter((p) => fixedPadBoxes(p).length).map((p) => [id, m, p]);
  });
  it('finds the fixed pads', () => expect(fixedCases.length).toBeGreaterThanOrEqual(2));
  for (const [id, m, spec] of fixedCases) {
    it(`${id} ${spec.type}`, () => {
      for (const box of fixedPadBoxes(spec)) {
        const pts = boxSurface({ size: box.size, center: [0, 0, 0] }, box.M);
        let touch = -Infinity;
        for (let i = 0; i < PHASES; i++) {
          const F = fk(samplePose(m.keys, i / PHASES));
          const d = envelopeDeepest(F, pts, PAD_BONES);
          expect(d, `${id} phase ${i}/${PHASES} the ${spec.type} pad sinks into the body (m)`).toBeLessThanOrEqual(LIMIT);
          touch = Math.max(touch, d);
        }
        expect(touch, `${id} the body never touches the ${spec.type} pad (m)`).toBeGreaterThan(-0.01);
      }
    });
  }
});

// The leg roller (ankle / knee roller: leg curl, leg extension, GHD, nordic, back extension, decline bench) touches the leg
// and does not go into it. Its centre used to be a fixed 7 cm from the joint; with the roller's 4.2 cm radius it was 1.5–1.8 into the shin and the seated calf knee
// roller 5.3 cm into the thigh (collision scan 2026-12-19).
describe('a leg roller touches the legs and does not sink into them', () => {
  const LEGS = ['thigh_L', 'thigh_R', 'shin_L', 'shin_R', 'foot_L', 'foot_R'];
  /** Surface of the roller pad (local x axis, radius 4.2 cm, ±14.2 cm). */
  const rollerPts = (M) => {
    const out = [];
    for (let i = 0; i <= 14; i++) for (let k = 0; k < 16; k++) {
      const t = (k / 16) * Math.PI * 2;
      out.push(new THREE.Vector3(-0.142 + (0.284 * i) / 14, 0.042 * Math.cos(t), 0.042 * Math.sin(t)).applyMatrix4(M));
    }
    return out;
  };
  const rollerCases = Object.keys(catalog).flatMap((id) => {
    const m = motionOf(id);
    return m.props.filter((p) => p.type === 'roller' && (p.attach === 'ankles' || p.attach === 'knees')).map((p) => [id, m, p]);
  });
  it('finds the roller exercises', () => expect(rollerCases.length).toBeGreaterThanOrEqual(6));
  for (const [id, m, spec] of rollerCases) {
    it(id, () => {
      const obj = createProp(spec);
      let touch = -Infinity;
      for (let i = 0; i < PHASES; i++) {
        const F = fk(samplePose(m.keys, i / PHASES));
        placeProp(obj, J(F));
        obj.updateMatrixWorld(true);
        const d = envelopeDeepest(F, rollerPts(obj.matrixWorld), LEGS);
        expect(d, `${id} phase ${i}/${PHASES} the roller sinks into the legs (m)`).toBeLessThanOrEqual(LIMIT);
        touch = Math.max(touch, d);
      }
      expect(touch, `${id} the roller never touches the legs (m)`).toBeGreaterThan(-0.01);
    });
  }
});
