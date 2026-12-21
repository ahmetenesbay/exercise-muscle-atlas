// Back of the knee (popliteal fossa), 2026-12-19. The knee counterpart of the elbow fossa bug (elbow-fossa.test.js): since muscle weights in the model
// are transferred to bone points within a 6 cm radius, the thigh → shin transition of muscles crossing the back of the knee was spread over ±4–6 cm of the joint.
// When the knee bent, on the back inner side (between the medial head of gastrocnemius and semitendinosus/semimembranosus) the femur and tibia condyles stuck out
// 1.2 cm beyond the muscle surface (90–120°: leg press, hack squat, leg curls, nordic, lunge, bulgarian split squat).
// Measure: a fan of rays from inside the bend (from behind) towards the knee axis, sections along the axis from lateral to medial.
import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk, BIND_POS } from '../motion/fk.js';
import { fixMuscleWeights } from '../skin-weights.js';
import { kneeWeights, KNEE } from '../muscle-weights.js';
import { MUSCLE_JOINTS } from '../muscle-joints.js';
import { loadBody, skinMatrices, skin } from './helpers/body-model.js';
import { hits, inside, trisNear } from './helpers/rays.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
/** Thigh and shin muscles: these cover the area around the knee. */
const legKey = (k) => { const j = MUSCLE_JOINTS[k]; return !!j && (j.includes('thigh_S') || j.includes('shin_S')); };
const stand = (fl) => ({ root: { pos: [0, 0, 0], rot: [0, 0, 0] }, joints: fl ? { shin_L: [fl, 0, 0], shin_R: [fl, 0, 0] } : {}, plant: null });
/**
 * Sections: distance from the knee centre laterally (−) and medially (+) (m). At ±4 cm the side faces of the condyles and the fibular head are under the skin
 * even at rest (they can be felt in reality) and are not counted.
 */
const OFFSETS = [-0.03, -0.02, -0.01, 0, 0.01, 0.02, 0.03];
/** Bone counts as visible if it is this far (m) in front of the muscle surface; less is tangent to the surface (before the fix it was up to 1.2 cm outside). */
const BONE_TOL = 0.002;

/**
 * View from inside the bend (from behind the knee): in every section 17 rays towards the knee axis (80% of the inner angle, ±45° from behind at rest).
 * Result per section: number of rays where the bone is more than BONE_TOL in front of the muscle surface, smallest distance of the first visible surface to the axis.
 */
function backView(F, s, muscles, bone) {
  const E = F.pos[`shin_${s}`], u = F.pos[`thigh_${s}`].clone().sub(E).normalize(), f = F.pos[`foot_${s}`].clone().sub(E).normalize();
  const flex = 180 - (u.angleTo(f) * 180) / Math.PI;
  const q = F.quat[`thigh_${s}`];
  const n = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  const med = n.clone().multiplyScalar(s === 'R' ? 1 : -1); // medial side (towards the other leg)
  const c = flex > 40 ? u.clone().add(f) : new THREE.Vector3(0, 0, -1).applyQuaternion(q);
  c.addScaledVector(n, -c.dot(n)).normalize();
  const half = Math.min(45, (0.8 * (180 - flex)) / 2);
  const ms = muscles.map((m) => ({ P: m.P, I: m.index, tris: trisNear(m.P, m.index, E, 0.16) }));
  const bt = trisNear(bone.P, bone.index, E, 0.1);
  return OFFSETS.map((off) => {
    let rmin = Infinity, bones = 0, out = 0;
    for (let al = -half; al <= half + 1e-6; al += half / 8) {
      const d = c.clone().applyAxisAngle(n, (al * Math.PI) / 180).negate();
      const o = E.clone().addScaledVector(med, off).addScaledVector(d, -0.3);
      const H = [], B = [];
      for (const m of ms) hits(o, d, m.P, m.I, m.tris, H);
      hits(o, d, bone.P, bone.index, bt, B);
      const ta = Math.min(Infinity, ...H), tb = Math.min(Infinity, ...B);
      if (tb < ta - BONE_TOL) { bones++; out = Math.max(out, Math.min(ta, 1) - tb); }
      const t = Math.min(ta, tb);
      if (!isFinite(t)) continue;
      const p = o.clone().addScaledVector(d, t).sub(E);
      rmin = Math.min(rmin, p.addScaledVector(n, -p.dot(n)).length());
    }
    return { off, rmin, bones, out, flex };
  });
}

let body, muscles, old, bone;
const view = (set, pose, s) => {
  const F = fk(pose), mats = skinMatrices(F, body.jointOf);
  return backView(F, s, set.filter((m) => m.side === s).map((m) => ({ ...m, P: skin(m, mats) })), { ...bone, P: skin(bone, mats) });
};
const weigh = (m) => {
  const c = { ...m, skinIndex: m.skinIndex.slice(), skinWeight: m.skinWeight.slice() };
  fixMuscleWeights(c.name, c.positions, c.skinIndex, c.skinWeight, body.jointOf);
  return c;
};
beforeAll(async () => {
  body = await loadBody();
  const legs = body.meshes.filter((m) => m.kind === 'muscle' && (m.side === 'L' || m.side === 'R') && legKey(m.key));
  muscles = legs.map(weigh);
  // The old wide transition (for comparison): knee rule off.
  const reach = KNEE.reach;
  KNEE.reach = 0;
  try { old = legs.map(weigh); } finally { KNEE.reach = reach; }
  bone = body.meshes.find((m) => m.kind === 'bone');
}, 120000);

const cm = (x) => Math.round(x * 1000) / 10;

/** Deepest penetration (m) of the hamstrings and calf muscles into each other around the knee (8 cm), in both directions. */
const UPPER = ['biceps_femoris_long', 'biceps_femoris_short', 'semitendinosus', 'semimembranosus', 'gracilis', 'sartorius'];
const LOWER = ['gastrocnemius_medial', 'gastrocnemius_lateral', 'plantaris', 'soleus'];
function penetration(set, pose, s) {
  const F = fk(pose), mats = skinMatrices(F, body.jointOf), E = F.pos[`shin_${s}`];
  const P = new Map(set.filter((m) => m.side === s && (UPPER.includes(m.key) || LOWER.includes(m.key))).map((m) => [m.key, { m, P: skin(m, mats) }]));
  let worst = 0, who = '';
  for (const [X, Y] of [[UPPER, LOWER], [LOWER, UPPER]]) for (const ka of X) for (const kb of Y) {
    const A = P.get(ka).P, B = P.get(kb);
    for (let i = 0; i < A.length; i += 6) {
      const x = A[i], y = A[i + 1], z = A[i + 2];
      if (Math.hypot(x - E.x, y - E.y, z - E.z) > 0.08 || !inside(x, y, z, B.P, B.m.index)) continue;
      let d = Infinity;
      for (let j = 0; j < B.P.length; j += 3) d = Math.min(d, (B.P[j] - x) ** 2 + (B.P[j + 1] - y) ** 2 + (B.P[j + 2] - z) ** 2);
      if (Math.sqrt(d) > worst) { worst = Math.sqrt(d); who = `${ka} in ${kb}`; }
    }
  }
  return { worst, who };
}

describe('knee fossa: no bone shows through the back of the bent knee', () => {
  const cases = [
    ['knee 60°', stand(60)], ['knee 90°', stand(90)], ['knee 110°', stand(110)], ['knee 130°', stand(130)],
    ...[['barbell_back_squat', 0.5], ['seated_leg_curl', 0.5], ['bulgarian_split_squat', 1], ['lying_leg_curl', 0.5], ['leg_press', 1],
      ['hack_squat', 0.5], ['nordic_hamstring_curl', 0], ['walking_lunge', 1], ['barbell_hip_thrust', 0]]
      .map(([id, t]) => [`${id} t=${t}`, samplePose(motionOf(id).keys, t)]),
  ];
  it('looking into the back of the bent knee, no ray finds the femur/tibia in front of the muscles (condyles used to stick out 1.2 cm)', () => {
    for (const [label, pose] of cases) for (const s of ['L', 'R']) {
      const bent = view(muscles, pose, s);
      if (bent[0].flex < 50) continue; // leg that stays straight in one-leg movements (lunge, split squat)
      for (const r of bent) expect(r.bones, `${label} ${s} ${cm(r.off)} cm: rays with bone ≥ ${cm(BONE_TOL)} cm outside the muscle (worst ${cm(r.out)} cm)`).toBe(0);
    }
  });
  it('the first visible surface does not sink more than 1 cm below the muscle cover of the straight knee (gap depth ≤ 1 cm)', () => {
    for (const s of ['L', 'R']) {
      const rest = view(muscles, stand(0), s);
      for (const [label, pose] of cases) {
        const bent = view(muscles, pose, s);
        if (bent[0].flex < 50) continue;
        bent.forEach((r, i) => expect(cm(rest[i].rmin - r.rmin), `${label} ${s} ${cm(r.off)} cm: gap depth (cm)`).toBeLessThanOrEqual(1));
      }
    }
  });
  it('hamstrings and calf muscles do not overlap more than 1 cm up to 95°, and never more than 0.3 cm deeper than with the old wide blend', () => {
    // Measurement (right leg, before → after): 0.8 cm with a straight knee too (the lateral head of gastrocnemius starts under the short head of biceps femoris);
    // 90° 0.8 → 1.0; 110° 1.7 → 1.8; 130° 1.2 → 1.2. The 1.2–1.8 cm above 100° was there before the fix too: in deep flexion thigh and
    // calf press into each other (in reality soft tissue compresses, semimembranosus passes under the medial head of gastrocnemius).
    const deep = [['knee 90°', stand(90)], ['knee 130°', stand(130)], ...cases.filter(([l]) => /squat t|seated_leg_curl|leg_press/.test(l))];
    for (const [label, pose] of deep) for (const s of ['L', 'R']) {
      const flex = view(muscles, pose, s)[0].flex;
      if (flex < 50) continue;
      const now = penetration(muscles, pose, s), was = penetration(old, pose, s);
      expect(cm(now.worst - was.worst), `${label} ${s}: ${now.who} ${cm(now.worst)} cm vs old ${cm(was.worst)} cm`).toBeLessThanOrEqual(0.3);
      if (flex <= 95) expect(cm(now.worst), `${label} ${s}: ${now.who} (cm)`).toBeLessThanOrEqual(1);
    }
  }, 90000); // 20 s may not be enough while the machine is busy (other low-priority computations)
  it('left and right knees look the same', () => {
    for (const fl of [60, 90, 130]) {
      const L = view(muscles, stand(fl), 'L'), R = view(muscles, stand(fl), 'R');
      L.forEach((l, i) => {
        expect(l.bones, `${fl}° ${cm(l.off)} cm bone rays`).toBe(R[i].bones);
        expect(Math.abs(l.rmin - R[i].rmin), `${fl}° ${cm(l.off)} cm cover L–R (m)`).toBeLessThan(0.005);
      });
    }
  });
  it('the straight knee looks exactly as before (the rule only matters once the knee bends)', () => {
    for (const s of ['L', 'R']) {
      const a = view(muscles, stand(0), s), b = view(old, stand(0), s);
      a.forEach((r, i) => { expect(r.rmin).toBeCloseTo(b[i].rmin, 6); expect(r.bones).toBe(b[i].bones); });
    }
  });
});

describe('kneeWeights (rule)', () => {
  const jointOf = ['thigh_L', 'shin_L', 'foot_L'];
  const K = BIND_POS.shin_L;
  const one = (dx, dy, dz, g) => ({ p: [K[0] + dx, K[1] + dy, K[2] + dz], idx: Uint16Array.from([0, 1, 0, 0]), w: Float32Array.from([1 - g, g, 0, 0]) });
  const run = (v) => { kneeWeights(v.p, v.idx, v.w, jointOf, 'L', BIND_POS); return { g: v.w[1], sum: v.w[0] + v.w[1] }; };
  it('at the back of the knee, tissue mostly on one bone goes fully to that bone; the middle of the old band stays a blend', () => {
    // 3 cm behind: the middle of the old transition (0.5 ± k) gives the new transition.
    expect(run(one(0, 0.02, -0.03, 0.5 - KNEE.k)).g).toBeCloseTo(0, 6);
    expect(run(one(0, -0.02, -0.03, 0.5 + KNEE.k)).g).toBeCloseTo(1, 6);
    expect(run(one(0, 0, -0.03, 0.5)).g).toBeCloseTo(0.5, 6);
  });
  it('leaves the front of the knee (quadriceps over the patella, stretched when the knee bends) with the wide blend', () => {
    expect(run(one(0, 0.04, 0.04, 0.3)).g).toBeCloseTo(0.3, 6);
    expect(run(one(0.02, -0.01, 0.03, 0.7)).g).toBeCloseTo(0.7, 6);
  });
  it('keeps the weight sum and leaves tissue far from the knee alone', () => {
    for (const g of [0.1, 0.35, 0.6, 0.9]) expect(run(one(0.01, 0, -0.03, g)).sum).toBeCloseTo(1, 6);
    expect(run(one(0, 0.2, -0.03, 0.1)).g).toBeCloseTo(0.1, 6);
  });
});
