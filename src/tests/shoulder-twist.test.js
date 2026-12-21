// Shoulder "knot" (visual review: back_extension D #3, kettlebell_swing #2): when the upper arm rotated far about its own axis the deltoid bunched up like a
// knot. Root: in linear blend skinning the deltoid vertices are mixed between the shoulder girdle (does not turn) and the humerus (turns fully);
// if the two rotations differ by θ, a mixed vertex collapses towards the axis by cos(θ/2) (35% inwards at 99°, like a candy wrapper).
// Measure: compared with the same pose with the upper arm's axial rotation removed ("untwisted arm pose", same arm direction); the difference is only
// the cost of the axial rotation to the skin. The decomposition (swing-twist) here is the test's own computation: independent of production code.
import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose, quat, euler } from '../motion/pose.js';
import { fk, BIND_POS } from '../motion/fk.js';
import { fixMuscleWeights } from '../skin-weights.js';
import { loadBody, skinMatrices, skin, edges, volume } from './helpers/body-model.js';

const R2D = 180 / Math.PI;
/** Axis of the humerus in the bind pose (shoulder → elbow). */
const AXIS = Object.fromEntries(['L', 'R'].map((s) => [s, new THREE.Vector3(...BIND_POS[`forearm_${s}`]).sub(new THREE.Vector3(...BIND_POS[`upperarm_${s}`])).normalize()]));

/** Local rotation of the upper arm (relative to the clavicle) → { swing, twist (°), swingDeg }. */
function split(e, s) {
  const q = quat(e), a = AXIS[s];
  let d = q.x * a.x + q.y * a.y + q.z * a.z, w = q.w;
  if (w < 0) { d = -d; w = -w; }
  const t = new THREE.Quaternion(a.x * d, a.y * d, a.z * d, w);
  if (t.lengthSq() < 1e-12) t.identity(); else t.normalize();
  const swing = q.clone().multiply(t.clone().invert());
  return { swing, twist: 2 * Math.atan2(d, w) * R2D, swingDeg: Math.acos(Math.min(1, a.clone().applyQuaternion(q).dot(a))) * R2D };
}
/** Same pose, the upper arms only change direction (zero axial rotation). */
function untwisted(pose) {
  const joints = { ...pose.joints };
  for (const s of ['L', 'R']) joints[`upperarm_${s}`] = euler(split(pose.joints[`upperarm_${s}`], s).swing);
  return { ...pose, joints };
}

/** Limits for the cost of axial rotation to the deltoid (ratio to the value in the untwisted arm pose). */
const LIMIT = {
  /** The most shortened 2% of edges: at least 85% as long as in the untwisted pose. */
  compress: 0.85,
  /** The most stretched 2% of edges: at most 15% longer than in the untwisted pose. */
  stretch: 1.15,
  /** Volume: at least 92% of that in the untwisted pose. */
  volume: 0.92,
};
const q = (arr, p) => { const s = Float64Array.from(arr).sort(); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

let jointOf, delts;
beforeAll(async () => {
  const body = await loadBody();
  jointOf = body.jointOf;
  // Corrected weights as the scene does (skin-weights.js); edges ≥ 3 mm (shorter ones are measurement noise).
  delts = body.meshes.filter((m) => m.kind === 'muscle' && /^deltoid_/.test(m.key)).map((m) => {
    const c = { ...m, skinIndex: m.skinIndex.slice(), skinWeight: m.skinWeight.slice() };
    fixMuscleWeights(c.name, c.positions, c.skinIndex, c.skinWeight, jointOf);
    const E = edges(c.index), keep = [];
    for (let k = 0; k < E.length; k += 2) {
      const a = E[k] * 3, b = E[k + 1] * 3, p = c.positions;
      const l0 = Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);
      if (l0 >= 0.003) keep.push([a, b, l0]);
    }
    return { ...c, E: keep, v0: volume(c.positions, c.index) };
  });
}, 120000);

/** For a deltoid part: edge shortening / stretching (2% tails) and volume ratio of the pose relative to the bind pose. */
function shape(m, mats) {
  const p = skin(m, mats), r = m.E.map(([a, b, l0]) => Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]) / l0);
  return { compress: q(r, 0.02), stretch: q(r, 0.98), volume: volume(p, m.index) / m.v0 };
}
/** Deltoid parts whose cost of axial rotation in the pose exceeds the limit. */
function knots(pose, sides = ['L', 'R']) {
  const mats = skinMatrices(fk(pose), jointOf), mats0 = skinMatrices(fk(untwisted(pose)), jointOf), bad = [];
  for (const m of delts.filter((d) => sides.includes(d.side))) {
    const a = shape(m, mats), b = shape(m, mats0);
    const why = [];
    if (a.compress < LIMIT.compress * b.compress) why.push(`compress ${a.compress.toFixed(2)} < ${(LIMIT.compress * b.compress).toFixed(2)}`);
    if (a.stretch > LIMIT.stretch * b.stretch) why.push(`stretch ${a.stretch.toFixed(2)} > ${(LIMIT.stretch * b.stretch).toFixed(2)}`);
    if (a.volume < LIMIT.volume * b.volume) why.push(`volume ${a.volume.toFixed(2)} < ${(LIMIT.volume * b.volume).toFixed(2)}`);
    if (why.length) bad.push(`${m.name}: ${why.join(', ')}`);
  }
  return bad;
}
const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);

describe('upper-arm twist does not knot the deltoid (shoulder knot)', () => {
  // Movements left open: arms crossed on the chest (upper arm ~90° internally rotated) or a single implement hanging from both hands (~98°).
  const IDS = ['sit_up', 'glute_ham_raise', 'side_lying_lateral_crunch', 'kettlebell_swing', 'dumbbell_sumo_squat'];
  for (const id of IDS) {
    it(`${id}: in every phase the deltoid deforms no more than in the same pose with the arm untwisted`, () => {
      const m = motionOf(id), bad = [];
      for (let i = 0; i < 8; i++) for (const b of knots(samplePose(m.keys, i / 8))) bad.push(`t=${i / 8} ${b}`);
      expect(bad).toEqual([]);
    });
  }

  it('the twisted poses of these exercises really twist the upper arm ≥ 60° (the test measures what it claims)', () => {
    for (const id of IDS) {
      const t = Math.max(...['L', 'R'].map((s) => Math.abs(split(samplePose(motionOf(id).keys, 0).joints[`upperarm_${s}`], s).twist)));
      expect(t, id).toBeGreaterThanOrEqual(60);
    }
  });

  it('every catalog phase with the upper arm twisted > 60° keeps the deltoid volume (≥ 92% of the untwisted pose)', () => {
    // As the arm approaches overhead (arm direction > 130° from the bind axis) axial rotation becomes ill-defined: even a pure front raise at 160° measures
    // like "90° of rotation" (humerus axis slanted 9°). Comparing with the untwisted pose is meaningless there; those poses are excluded.
    const bad = [];
    let n = 0;
    for (const id of Object.keys(catalog)) {
      const m = motionOf(id);
      for (let i = 0; i < 8; i++) {
        const pose = samplePose(m.keys, i / 8);
        const sides = ['L', 'R'].filter((s) => { const r = split(pose.joints[`upperarm_${s}`], s); return Math.abs(r.twist) > 60 && r.swingDeg <= 130; });
        if (!sides.length) continue;
        n++;
        const mats = skinMatrices(fk(pose), jointOf), mats0 = skinMatrices(fk(untwisted(pose)), jointOf);
        for (const d of delts.filter((x) => sides.includes(x.side))) {
          const a = shape(d, mats).volume, b = shape(d, mats0).volume;
          if (a < LIMIT.volume * b) bad.push(`${id} t=${i / 8} ${d.name}: ${a.toFixed(2)} < ${(LIMIT.volume * b).toFixed(2)}`);
        }
      }
    }
    expect(n, 'twisted phases found').toBeGreaterThan(100);
    expect(bad).toEqual([]);
  }, 300000);
});
