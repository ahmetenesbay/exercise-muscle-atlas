#!/usr/bin/env node
// Slip scanner: in every exercise, how far a foot, hand or knee slides over the floor while it is touching it.
//   node tools/slip-scan.mjs [ids…]
// A point of the outer hull (hulls.js; the kneecap for the knee) counts as touching when it is within TOUCH of the floor (top of the mat if
// there is one). Between two phases the slip of a limb is the smallest horizontal movement among its points touching in both: rolling onto the
// toes is not a slip. Slips are added up along one uninterrupted contact.
// Rule test: src/tests/foot-slip.test.js.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PATTERNS } from '../src/motion/patterns.js';
import { samplePose } from '../src/motion/pose.js';
import { fk } from '../src/motion/fk.js';
import { kneePad } from '../src/motion/kit.js';
import { hullPoints, handPoints, FOOT_HULL } from '../src/motion/hulls.js';

export const TOUCH = 0.012;
const N = 96;
const LIMBS = Object.fromEntries(['L', 'R'].flatMap((s) => [
  [`foot_${s}`, (f) => hullPoints(f, `foot_${s}`, FOOT_HULL)],
  [`hand_${s}`, (f) => handPoints(f, s)],
  [`knee_${s}`, (f) => [kneePad(f, s)]],
]));

/**
 * @returns {Record<string, { slip: number, forward: number, contact: number, travel: number, low: number }>} per limb, metres. slip: largest
 * distance between two places of the same touching limb; forward: the same, only towards +z (a foot on a treadmill may only go back);
 * contact: share of the rep on the floor; travel: the joint's largest distance from its first place; low: the largest gap above the floor.
 */
export function slipOf(motion) {
  const floor = (motion.props ?? []).some((p) => p.type === 'mat') ? 0.01 : 0;
  const F = Array.from({ length: N }, (_, i) => fk(samplePose(motion.keys, i / N)));
  const out = {};
  for (const [limb, pts] of Object.entries(LIMBS)) {
    const P = F.map(pts);
    const on = P.map((p) => p.map((q) => q.y < floor + TOUCH));
    let slip = 0, forward = 0, contact = 0;
    // A limb that is lifted starts again. Two turns, so a contact across phase 0 is whole.
    let x = 0, z = 0, path = [[0, 0]];
    for (let i = 0; i < 2 * N; i++) {
      const a = i % N, b = (i + 1) % N;
      if (i < N && on[a].some(Boolean)) contact += 1 / N;
      let best = null;
      P[a].forEach((q, k) => {
        if (!on[a][k] || !on[b][k]) return;
        const d = [P[b][k].x - q.x, P[b][k].z - q.z];
        if (!best || Math.hypot(...d) < Math.hypot(...best)) best = d;
      });
      if (!best) { x = z = 0; path = [[0, 0]]; continue; }
      x += best[0]; z += best[1];
      for (const [u, v] of path) { slip = Math.max(slip, Math.hypot(x - u, z - v)); forward = Math.max(forward, z - v); }
      path.push([x, z]);
    }
    const J = F.map((f) => f.pos[limb.replace('knee', 'shin')]);
    const travel = Math.max(...J.map((v) => v.distanceTo(J[0])));
    out[limb] = { slip, forward, contact, travel, low: Math.max(...P.map((p) => Math.min(...p.map((q) => q.y)))) - floor };
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const catalog = JSON.parse(readFileSync(new URL('../src/data/exercises.json', import.meta.url), 'utf8'));
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(catalog);
  const rows = ids.map((id) => ({ id, s: slipOf(PATTERNS[catalog[id].pattern](catalog[id].params, id)) }));
  const cm = (v) => (v * 100).toFixed(1).padStart(5);
  const top = (r) => Math.max(...Object.values(r.s).map((v) => v.slip));
  for (const r of rows.sort((a, b) => top(b) - top(a))) {
    // Limbs that never touch the floor are left out.
    const limbs = Object.entries(r.s).filter(([k, v]) => k.startsWith('foot') || v.contact > 0);
    console.log(`${r.id.padEnd(30)} ${limbs.map(([k, v]) => `${k} slip ${cm(v.slip)} on ${(v.contact * 100).toFixed(0).padStart(3)}% travel ${cm(v.travel)}`).join(' | ')}`);
  }
}
