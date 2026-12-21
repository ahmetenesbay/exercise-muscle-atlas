// Curl with the elbow braced on the thigh (concentration curl): seated on a bench, feet open wider than the shoulders, torso leaning forward; the back of the
// working arm's elbow rests on the inner thigh of the same side (near the knee), the arm hangs between the knees, the dumbbell is between the feet; the free hand is on the other
// knee. The legs used to be hip-width (knee spacing 0.72 times the shoulder joints), the arm hung in front of the shoulder and the elbow floated
// 8.5–13 cm above/outside the thigh (visual review concentration_curl #1, #2).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { gripPoint, thumbAxis, palmNormal, fingerDir, dumbbellRadius } from '../motion/hands.js';
import { loadBody, skinMatrices, skin } from './helpers/body-model.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
/** Movements with the elbow braced on the thigh: working arm (the free one is the other arm). */
const BRACED = { concentration_curl: 'R' };
const PHASES = 12;
const other = (s) => (s === 'L' ? 'R' : 'L');
/** Distance from a point to a line segment. */
const pointSeg = (p, a, b) => new THREE.Line3(a, b).closestPointToPoint(p, true, new THREE.Vector3()).distanceTo(p);
/** Shortest distance between two line segments (41 samples from the first; ≤ 4 mm step on a 30 cm handle). */
const segSeg = (a, b, c, d) => Math.min(...Array.from({ length: 41 }, (_, i) => pointSeg(a.clone().lerp(b, i / 40), c, d)));

describe('braced-elbow curls: the working elbow rests on the inner thigh, the dumbbell hangs between the knees', async () => {
  const body = await loadBody();
  const J = body.jointOf;
  /** The joint a vertex is most heavily bound to. */
  const domOf = (m, i) => { let b = 0, w = -1; for (let c = 0; c < 4; c++) if (m.skinWeight[i * 4 + c] > w) { w = m.skinWeight[i * 4 + c]; b = m.skinIndex[i * 4 + c]; } return J[b]; };
  const muscles = body.meshes.filter((m) => m.kind === 'muscle').map((m) => ({ m, dom: Array.from({ length: m.positions.length / 3 }, (_, i) => domOf(m, i)) }));
  /** Muscle vertices in the pose whose heaviest joint is in `joints`. */
  const surface = (F, joints) => {
    const mats = skinMatrices(F, J), out = [];
    for (const { m, dom } of muscles) {
      if (!dom.some((d) => joints.includes(d))) continue;
      const p = skin(m, mats);
      dom.forEach((d, i) => { if (joints.includes(d)) out.push(new THREE.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2])); });
    }
    return out;
  };
  const closest = (A, B) => {
    let best = Infinity, a = null, b = null;
    for (const p of A) for (const q of B) { const d = p.distanceToSquared(q); if (d < best) { best = d; a = p; b = q; } }
    return { d: Math.sqrt(best), a, b };
  };

  for (const [id, s] of Object.entries(BRACED)) {
    const m = motionOf(id);
    const frames = Array.from({ length: PHASES }, (_, i) => fk(samplePose(m.keys, i / PHASES)));
    // Torso side axis: the inside of side s (towards the midline) is +medial.
    const medialOf = (F) => new THREE.Vector3(s === 'R' ? 1 : -1, 0, 0).applyQuaternion(F.quat.pelvis);

    it(`${id}: knees at least 1.3 × shoulder width apart`, () => {
      for (const [i, F] of frames.entries()) {
        const knees = F.pos.shin_L.distanceTo(F.pos.shin_R), sh = F.pos.upperarm_L.distanceTo(F.pos.upperarm_R);
        expect(knees / sh, `phase ${i}: knee gap / shoulder width`).toBeGreaterThanOrEqual(1.3);
      }
    });

    it(`${id}: the back of the working elbow is ≤ 2 cm from the inner thigh near the knee in every phase`, () => {
      for (const [i, F] of frames.entries()) {
        const E = F.pos[`forearm_${s}`];
        const elbow = surface(F, [`upperarm_${s}`, `forearm_${s}`]).filter((v) => v.distanceTo(E) < 0.06);
        const thigh = surface(F, [`thigh_${s}`]);
        const { d, a, b } = closest(elbow, thigh);
        expect(d, `phase ${i}: elbow → thigh surface (m)`).toBeLessThanOrEqual(0.02);
        // Contact is on the back face of the elbow (front face: the flexion direction of the upper arm).
        const front = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat[`upperarm_${s}`]);
        expect(a.clone().sub(E).dot(front), `phase ${i}: contact on the back of the elbow (m)`).toBeLessThan(0);
        // Inner face of the thigh: the contact point is on the midline side of the thigh axis; near the knee (distal half of the thigh).
        const H = F.pos[`thigh_${s}`], K = F.pos[`shin_${s}`], ax = K.clone().sub(H);
        const k = THREE.MathUtils.clamp(b.clone().sub(H).dot(ax) / ax.lengthSq(), 0, 1);
        const onAxis = H.clone().addScaledVector(ax, k);
        expect(b.clone().sub(onAxis).dot(medialOf(F)), `phase ${i}: contact on the inner side of the thigh (m)`).toBeGreaterThan(0.02);
        expect(k, `phase ${i}: contact along the thigh (0 hip, 1 knee)`).toBeGreaterThanOrEqual(0.55);
        // The elbow does not sink into the thigh: the joint centre is away from the thigh axis (thigh capsule 7.2 cm + elbow ~2.5 cm, ≤ 1.5 cm compression).
        expect(pointSeg(E, H, K), `phase ${i}: elbow joint → thigh axis (m)`).toBeGreaterThanOrEqual(0.08);
      }
    });

    it(`${id}: the elbow stays put on the thigh (≤ 1 cm drift over the rep)`, () => {
      const loc = (F) => F.pos[`forearm_${s}`].clone().sub(F.pos[`shin_${s}`]);
      for (const [i, F] of frames.entries()) expect(loc(F).distanceTo(loc(frames[0])), `phase ${i}: elbow drift (m)`).toBeLessThanOrEqual(0.01);
    });

    it(`${id}: the dumbbell hangs between the knees and never sinks into a leg`, () => {
      const R = dumbbellRadius(12);
      for (const [i, F] of frames.entries()) {
        const c = gripPoint(F, s, new THREE.Vector3());
        const x = (v) => v.clone().sub(F.pos.pelvis).dot(new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat.pelvis));
        const [lo, hi] = [x(F.pos.shin_R), x(F.pos.shin_L)];
        expect(x(c), `phase ${i}: dumbbell centre right of the left knee`).toBeLessThan(hi);
        expect(x(c), `phase ${i}: dumbbell centre left of the right knee`).toBeGreaterThan(lo);
        // Heads at both ends of the handle (8–15 cm from the centre): they do not enter the thigh / shin capsule.
        const ax = thumbAxis(F, s, new THREE.Vector3());
        const a = c.clone().addScaledVector(ax, 0.15), b = c.clone().addScaledVector(ax, -0.15);
        for (const side of ['L', 'R']) {
          expect(segSeg(a, b, F.pos[`thigh_${side}`], F.pos[`shin_${side}`]), `phase ${i}: dumbbell in thigh ${side}`).toBeGreaterThan(0.072 + R - 0.01);
          expect(segSeg(a, b, F.pos[`shin_${side}`], F.pos[`foot_${side}`]), `phase ${i}: dumbbell in shin ${side}`).toBeGreaterThan(0.045 + R - 0.01);
        }
      }
    });

    it(`${id}: the free hand rests on its own knee / thigh`, () => {
      const f = other(s);
      for (const [i, F] of frames.entries()) {
        // Middle of the palm: 4 cm from the wrist joint towards the fingers, 1.5 cm to the palm face.
        const palm = F.pos[`hand_${f}`].clone().addScaledVector(fingerDir(F, f, new THREE.Vector3()), 0.04).addScaledVector(palmNormal(F, f, new THREE.Vector3()), 0.015);
        const thigh = surface(F, [`thigh_${f}`, `shin_${f}`]);
        const { d } = closest([palm], thigh);
        expect(d, `phase ${i}: free palm → thigh/knee surface (m)`).toBeLessThanOrEqual(0.03);
        expect(palmNormal(F, f, new THREE.Vector3()).y, `phase ${i}: free palm faces down`).toBeLessThan(-0.3);
      }
    });
  }
});
