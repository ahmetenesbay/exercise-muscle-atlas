// Wrist / forearm movements with the forearm braced on the thigh: seated on a bench, the middle third of the forearm rests on the thigh of the same side,
// the wrist is free just past the knee; only the hand (wrist, fingers, forearm rotation) moves, the forearm stays put. In the wrist curl
// the back of the forearm is on the thigh, palm up; in the reverse wrist curl its front is on the thigh, palm down; in pronation / supination the dumbbell
// starts thumb up (neutral). The forearm used to be a direction in the chest frame (forearmOnThigh), not measured against the thigh: the forearm
// muscle surface was 16 cm above the thigh, reaching down-forward and outward (left open in the 2026-12-18 concentration curl note).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { palmNormal, thumbAxis } from '../motion/hands.js';
import { loadBody, skinMatrices, skin } from './helpers/body-model.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
/** Movements with the forearm braced on the thigh: braced forearms, palm direction rule. */
const BRACED = {
  wrist_curl: { sides: ['L', 'R'], palm: 'up' },
  reverse_wrist_curl: { sides: ['L', 'R'], palm: 'down' },
  // In finger extension the torso is upright (≤ 30° from vertical), the forearm rises 15° towards the elbow: it rests on the thigh with its wrist-end third (user report
  // 2026-12-19: the torso was lying on the thighs; with the forearm flat along the thigh the shoulder reached the elbow only with the torso bent 46°).
  band_finger_extension: { sides: ['L', 'R'], rest: [2 / 3, 1] },
  dumbbell_pronation: { sides: ['R'], turn: 'pronation' },
  dumbbell_supination: { sides: ['R'], turn: 'supination' },
};
const PHASES = 12;
const UP = new THREE.Vector3(0, 1, 0);
/** Thumb direction (in the right hand the hand's local +x points to the little finger). */
const thumbOf = (F, s) => thumbAxis(F, s, new THREE.Vector3()).multiplyScalar(s === 'L' ? 1 : -1);
/** Closest points of two line segments (41 samples from the first). */
function closestOnSegs(a, b, c, d) {
  const line = new THREE.Line3(c, d);
  let best = null;
  for (let i = 0; i <= 40; i++) {
    const p = a.clone().lerp(b, i / 40), q = line.closestPointToPoint(p, true, new THREE.Vector3());
    const dd = p.distanceTo(q);
    if (!best || dd < best.d) best = { d: dd, p, q };
  }
  return best;
}

describe('braced-forearm wrist work: the forearm rests on the thigh, the wrist is free past the knee', async () => {
  const body = await loadBody();
  const J = body.jointOf;
  /** The joint a vertex is most heavily bound to. */
  const domOf = (m, i) => { let b = 0, w = -1; for (let c = 0; c < 4; c++) if (m.skinWeight[i * 4 + c] > w) { w = m.skinWeight[i * 4 + c]; b = m.skinIndex[i * 4 + c]; } return J[b]; };
  const muscles = body.meshes.filter((m) => m.kind === 'muscle').map((m) => ({ m, dom: Array.from({ length: m.positions.length / 3 }, (_, i) => domOf(m, i)) }));
  /** Muscle vertices in the pose whose heaviest joint is `joint`. */
  const surface = (F, joint) => {
    const mats = skinMatrices(F, J), out = [];
    for (const { m, dom } of muscles) {
      if (!dom.includes(joint)) continue;
      const p = skin(m, mats);
      dom.forEach((d, i) => { if (d === joint) out.push(new THREE.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2])); });
    }
    return out;
  };

  for (const [id, { sides, palm, turn, rest = [1 / 3, 2 / 3] }] of Object.entries(BRACED)) {
    const m = motionOf(id);
    const frames = Array.from({ length: PHASES }, (_, i) => fk(samplePose(m.keys, i / PHASES)));

    it(`${id}: the ${rest[0] < 0.5 ? 'middle' : 'wrist-end'} third of the forearm lies on top of the thigh (≤ 2 cm, not sunk in) in every phase`, () => {
      for (const [i, F] of frames.entries()) for (const s of sides) {
        const E = F.pos[`forearm_${s}`], Wr = F.pos[`hand_${s}`], fa = Wr.clone().sub(E);
        const H = F.pos[`thigh_${s}`], K = F.pos[`shin_${s}`];
        const along = (v) => v.clone().sub(E).dot(fa) / fa.lengthSq();
        // Vertices more than 15 cm from the axis of the forearm's middle third are not contact candidates (speed).
        const near = (v) => new THREE.Line3(E.clone().lerp(Wr, rest[0]), E.clone().lerp(Wr, rest[1])).closestPointToPoint(v, true, new THREE.Vector3()).distanceTo(v) < 0.15;
        const fore = surface(F, `forearm_${s}`), thigh = surface(F, `thigh_${s}`).filter(near);
        const mid = fore.filter((v) => along(v) > rest[0] && along(v) < rest[1]);
        let d = Infinity;
        for (const p of mid) for (const q of thigh) d = Math.min(d, p.distanceToSquared(q));
        expect(Math.sqrt(d), `phase ${i} ${s}: forearm resting third → thigh surface (m)`).toBeLessThanOrEqual(0.02);
        // Penetration: between the closest points of the two axes, thigh radius in that direction + forearm radius in the opposite direction exceeds the axis
        // distance by at most 1.5 cm (soft tissue compression). Radii come from ±3 cm slices at the closest points.
        const { p: P, q: Q } = closestOnSegs(E.clone().lerp(Wr, rest[0]), E.clone().lerp(Wr, rest[1]), H, K);
        const n = P.clone().sub(Q).normalize(), ta = K.clone().sub(H).normalize(), fu = fa.clone().normalize();
        const reach = (pts, o, ax, dir) => Math.max(...pts.filter((v) => Math.abs(v.clone().sub(o).dot(ax)) < 0.03).map((v) => v.clone().sub(o).dot(dir)));
        const depth = reach(thigh, Q, ta, n) + reach(fore, P, fu, n.clone().negate()) - P.distanceTo(Q);
        expect(depth, `phase ${i} ${s}: forearm sunk into the thigh (m)`).toBeLessThanOrEqual(0.015);
        // The forearm is on top of the thigh (not beside it).
        expect(n.dot(UP), `phase ${i} ${s}: forearm on top of the thigh`).toBeGreaterThan(0.7);
      }
    }, 120000); // all muscles are skinned at every phase

    it(`${id}: the forearm stays put on the thigh (≤ 1 cm over the rep)`, () => {
      for (const s of sides) {
        const loc = (F, j) => F.pos[`${j}_${s}`].clone().sub(F.pos[`shin_${s}`]);
        for (const [i, F] of frames.entries()) for (const j of ['forearm', 'hand']) {
          expect(loc(F, j).distanceTo(loc(frames[0], j)), `phase ${i} ${s}: ${j === 'forearm' ? 'elbow' : 'wrist'} drift (m)`).toBeLessThanOrEqual(0.01);
        }
      }
    });

    it(`${id}: the wrist is just past the knee (the hand is free, not over the thigh)`, () => {
      for (const [i, F] of frames.entries()) for (const s of sides) {
        const H = F.pos[`thigh_${s}`], K = F.pos[`shin_${s}`], ta = K.clone().sub(H).normalize();
        const past = F.pos[`hand_${s}`].clone().sub(K).dot(ta);
        expect(past, `phase ${i} ${s}: wrist past the knee joint along the thigh (m)`).toBeGreaterThanOrEqual(0.03);
        expect(past, `phase ${i} ${s}: wrist past the knee joint along the thigh (m)`).toBeLessThanOrEqual(0.12);
      }
    });

    if (palm) it(`${id}: palms face ${palm} through the rep`, () => {
      for (const [i, F] of frames.entries()) for (const s of sides) {
        const y = palmNormal(F, s, new THREE.Vector3()).y;
        if (palm === 'up') expect(y, `phase ${i} ${s}: palm up`).toBeGreaterThan(0.25);
        else expect(y, `phase ${i} ${s}: palm down`).toBeLessThan(-0.25);
      }
    });

    if (turn) it(`${id}: the dumbbell starts thumb-up (neutral) and turns the palm ${turn === 'pronation' ? 'down' : 'up'}`, () => {
      const s = sides[0];
      const start = fk(m.keys[0]), end = fk(m.keys[1]);
      expect(thumbOf(start, s).y, 'start: thumb up').toBeGreaterThan(0.7);
      const y = palmNormal(end, s, new THREE.Vector3()).y;
      if (turn === 'pronation') expect(y, 'end: palm down').toBeLessThan(-0.5);
      else expect(y, 'end: palm up').toBeGreaterThan(0.5);
    });
  }
});
