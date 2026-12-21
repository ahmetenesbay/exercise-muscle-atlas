// When and how much each muscle works during an exercise. Brightness = the muscle's EMG peak (activation) × the current load profile
// (0..1). The load profile does not come from how fast the muscle length changes but from the load the exercise carries (loadCurve): the
// pattern's effort curve (`effort`) gives the hardest pose; load falls as you move away from it, lowering (eccentric) at the same pose is ECC times lifting,
// and no working muscle drops below FLOOR (turning point, lockout: the load is still held). In a static hold (effort curve
// constant: plank, carry) the profile is 1 throughout.
// In a one-arm/leg exercise the resting side stays dark: from the working limb the exercise states (`work`, patterns.js), or else
// from the length change of the muscle's ends (bones it attaches to). All working muscles of an exercise share the same profile; differences
// between muscles come from the EMG value. Unmeasured primary muscles (timing) get the same profile without EMG: only when they contract.
import * as THREE from 'three';
import { fk, BIND_POS } from './motion/fk.js';
import { samplePose } from './motion/pose.js';
import { MUSCLE_JOINTS } from './muscle-joints.js';

/** Load share (fraction of the peak) a working muscle never drops below. At the easiest moment of the rep (lockout, turnaround) the load is not gone,
 *  only the moment arm shortens; at these moments a working muscle's EMG stays around a third of its peak. */
export const FLOOR = 0.35;
/** In the eccentric pass (braking the load on the way down) the load is this multiple of the concentric pass at the same pose. */
export const ECC = 0.8;
/** Two moments count as the same pose if every joint is closer than this fraction of the difference between the exercise's two most distant poses. */
export const SAME_POSE = 0.1;
/** A muscle whose length changes less than this (relative) counts as not moving (only for finding the working side). */
export const STATIC_RANGE = 0.04;
/** A muscle whose length can't be measured (the shoulder blade doesn't move in the model, skin weight missing) but is this active is a primary muscle. */
export const PRIME_ACT = 0.6;
const SAMPLES = 48;
const MIN_SHARE = 0.08;

/**
 * @param {ArrayLike<number>} positions vertex positions (bind pose, metres), xyz
 * @param {ArrayLike<number>} skinIndex 4 bone indices per vertex
 * @param {ArrayLike<number>} skinWeight 4 weights per vertex
 * @param {string[]} jointOf bone index → joint name
 * @returns {{ joint: string, point: number[] }[]} weighted centre for each bone carrying at least 8% of the skin weight
 */
export function muscleAnchors(positions, skinIndex, skinWeight, jointOf, minShare = MIN_SHARE) {
  const acc = new Map();
  let total = 0;
  for (let v = 0; v < positions.length / 3; v++) {
    for (let k = 0; k < 4; k++) {
      const w = skinWeight[v * 4 + k];
      if (!w) continue;
      const j = jointOf[skinIndex[v * 4 + k]];
      if (!j) continue;
      const a = acc.get(j) ?? acc.set(j, [0, 0, 0, 0]).get(j);
      a[0] += positions[v * 3] * w; a[1] += positions[v * 3 + 1] * w; a[2] += positions[v * 3 + 2] * w; a[3] += w;
      total += w;
    }
  }
  return [...acc].filter(([, a]) => a[3] >= minShare * total)
    .map(([joint, a]) => ({ joint, point: [a[0] / a[3], a[1] / a[3], a[2] / a[3]] }));
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3();
function place(anchor, F, out) {
  return out.fromArray(anchor.point).sub(_b.fromArray(BIND_POS[anchor.joint])).applyQuaternion(F.quat[anchor.joint]).add(F.pos[anchor.joint]);
}
/** Total distance between the end points (stands in for the muscle's length). */
function lengthIn(anchors, F) {
  const pts = anchors.map((a) => place(a, F, new THREE.Vector3()));
  let L = 0;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) L += pts[i].distanceTo(pts[j]);
  return L;
}

/**
 * kind (information; only 'rest' changes the load): move (length changes), static (stabilizer), sync (primary but length can't be measured),
 *       rest (resting side in a one-arm/leg exercise: load 0), hold (static hold exercise)
 * load: activation × load profile (loadCurve); resting side 0. timing: unmeasured primary muscle, load is only the load profile (no magnitude).
 * level: peak brightness of an unmeasured muscle (opts.level; otherwise TIMING_LEVEL).
 * @typedef {{ kind: 'move'|'static'|'sync'|'rest'|'hold', load: Float32Array, timing?: true, level?: number }} MuscleProfile
 * @param {Record<string, number>} activation muscle key → activation (0..1)
 * @param {Map<string, { key: string, anchors: { joint: string, point: number[] }[] }>} meshes mesh id (key__side) → ends
 * @param {import('./motion/pose.js').Pose[]} keys key poses of the exercise
 * @param {(phase: number) => number} effort the pattern's effort curve (source of the load profile)
 * @param {{ arms?: 'L'|'R', legs?: 'L'|'R', phases?: { from: number, to: number, arms?: 'L'|'R', legs?: 'L'|'R' }[] }} [work] working arm / leg
 *   in a one-sided exercise (patterns.js). Arm/leg muscles on the other side of the given limb rest (trunk muscles stay on both sides).
 *   phases: exercise whose sides work in turn (bird dog); in each phase range the side opposite that range's limb rests. If omitted the working
 *   side is found from muscle lengths.
 * @param {{ timing?: Iterable<string> }} [opts] timing: the exercise's unmeasured primary muscles (keys). They get the load profile without EMG
 *   (hardest moment 1); in a one-sided exercise their resting side is 'rest'. They don't change the results of measured muscles: the static hold and resting
 *   side decisions come from the measured muscles (from the primary ones if the exercise has no measurement).
 *   level: peak brightness of unmeasured muscles (strain-view.js timingLevel: so they don't look brighter than the measured primary); if given,
 *   written to unmeasured profiles as `level`, otherwise painting uses TIMING_LEVEL. Does not change the load.
 * @returns {Map<string, MuscleProfile>} phase samples for every mesh the exercise uses
 */
export function strainProfile(activation, meshes, keys, effort, work, { timing = [], level } = {}) {
  const frames = Array.from({ length: SAMPLES }, (_, i) => fk(samplePose(keys, i / SAMPLES)));
  const symmetric = mirrorSymmetric(frames);
  const timed = new Set(timing);
  const info = new Map();
  for (const [id, m] of meshes) {
    const measured = activation?.[m.key] ?? 0;
    // An unmeasured primary muscle counts as fully active for decisions (primary); its load is only the profile.
    const act = measured > 0 ? measured : timed.has(m.key) ? 1 : 0;
    if (act <= 0) continue;
    // The length of a mesh bound to a single bone (all skin weight on one bone) can't be measured: it counts as unchanged.
    const L = m.anchors.length < 2 ? frames.map(() => 1) : frames.map((F) => lengthIn(m.anchors, F));
    const mean = L.reduce((s, x) => s + x, 0) / SAMPLES;
    const range = (Math.max(...L) - Math.min(...L)) / mean;
    info.set(id, { key: m.key, side: id.slice(-1), act, L, moving: range >= STATIC_RANGE, timing: !(measured > 0) });
  }
  const movingKeys = new Set([...info.values()].filter((x) => x.moving).map((x) => x.key));
  // The exercise's character (static hold, resting side) is decided by the measured muscles; without measurements, the primary ones.
  const deciders = [...info.values()].some((x) => !x.timing) ? [...info.values()].filter((x) => !x.timing) : [...info.values()];
  // If none of the meaningfully working muscles changes length, the exercise is a static hold (plank): no resting side is looked for.
  const isometric = !deciders.some((x) => x.moving && x.act >= 0.25);
  // One-sided exercise: if one side's moving muscles are under a third of the other's, the working side is clear. If the exercise states the working limb
  // this guess is not made: in step-up / split squat where both legs move, and in one-arm row where the primary muscle's length can't be measured
  // (the arm end of the right latissimus is under 8% of the skin weight), both sides lit equally.
  const declared = Boolean(work?.arms || work?.legs || work?.phases);
  const score = { L: 0, R: 0 };
  for (const x of deciders) if (x.moving && x.side in score) score[x.side] += x.act;
  const idle = symmetric || declared ? null : score.L < score.R / 3 ? 'L' : score.R < score.L / 3 ? 'R' : null;
  const out = new Map();
  if (symmetric) {
    // Mirror-symmetric exercise (both arms / legs at once, same way): both sides light the same. In the model the skin weights of the left and right muscle
    // are not exactly symmetric (e.g. the arm end of the right latissimus is missing): measured separately, one side
    // counted as "resting arm" and went dark, or flickered differently from the other. In each pair the side that changes more is measured.
    for (const [id, own] of info) {
      const twin = info.get(id.replace(/[LR]$/, (c) => (c === 'L' ? 'R' : 'L')));
      if (!twin || !/[LR]$/.test(id)) continue;
      const rng = (x) => (Math.max(...x.L) - Math.min(...x.L)) / (x.L.reduce((a, b) => a + b, 0) / SAMPLES);
      const lead = rng(twin) > rng(own) || (rng(twin) === rng(own) && twin.side === 'L') ? twin : own;
      if (lead !== own) info.set(id, { ...lead, side: own.side });
    }
  }
  const curve = loadCurve(frames, effort);
  for (const [id, own] of info) {
    // In a two-sided exercise one side's length change can fall under the threshold (L/R ends are not exactly symmetric in the model):
    // that side is not a resting limb, it works like its twin.
    const twin = info.get(id.replace(/[LR]$/, (s) => (s === 'L' ? 'R' : 'L')));
    const x = !own.moving && twin?.moving && own.side !== idle && idle === null ? { ...twin, side: own.side } : own;
    // If the same muscle moves on the other side, this side is a resting limb (one arm/leg); otherwise a stabilizer or a primary muscle of unmeasurable length.
    const limb = limbOf(x.key);
    const resting = Boolean(limb && work?.[limb] && /[LR]/.test(own.side) && own.side !== work[limb]);
    const kind = resting ? 'rest' : isometric ? 'hold' : x.moving ? 'move'
      : movingKeys.has(x.key) ? 'rest' : x.act >= PRIME_ACT ? (x.side === idle ? 'rest' : 'sync') : 'static';
    const load = new Float32Array(SAMPLES);
    // Two sides in turn (bird dog): in a phase range the side opposite the working limb rests in that range.
    const off = (i) => Boolean(limb && /[LR]/.test(own.side) && work?.phases?.some((p) => p[limb] && p[limb] !== own.side && i / SAMPLES >= p.from && i / SAMPLES < p.to));
    if (kind !== 'rest') for (let i = 0; i < SAMPLES; i++) load[i] = off(i) ? 0 : Math.min(1, x.act * curve[i]);
    out.set(id, own.timing ? { kind, load, timing: true, ...(level === undefined ? {} : { level }) } : { kind, load });
  }
  return out;
}

/**
 * The muscle's limb (from MUSCLE_JOINTS): arm (including shoulder girdle: clavicle/scapula, arm, forearm, hand), leg (thigh, shin, foot) or trunk
 * (null). Neck muscles reaching the skull (upper trapezius, SCM) count as trunk: in a one-arm carry they work on both sides.
 * @param {string} key @returns {'arms'|'legs'|null}
 */
export function limbOf(key) {
  const j = MUSCLE_JOINTS[key];
  if (!j || j.includes('head')) return null;
  if (j.some((x) => /^(clavicle|upperarm|forearm|hand|fingers)_S$/.test(x))) return 'arms';
  if (j.some((x) => /^(thigh|shin|foot)_S$/.test(x))) return 'legs';
  return null;
}

/** End point rotating with the joint, used in the pose measure (in the joint's local frame, 10 cm). */
const TIP = new THREE.Vector3(1, 1, 1).normalize().multiplyScalar(0.1);
/**
 * The exercise's load profile (0..1, phase samples): all working muscles follow the same curve, scaled by EMG per muscle.
 * 1) The effort curve is divided by its maximum (r; hardest moment = 1). If the curve is constant (static hold) the profile is 1 throughout.
 * 2) Load of the pose: load depends on the pose (moment arm of the external load on the joints), not on time. Each moment gets from every moment (r)
 *    of the curve a share that falls linearly with pose distance: full at the same pose, FLOOR times it as far away as the exercise's two most distant poses. So the load rises
 *    gradually approaching the hardest pose (bottom of a squat, end of a row pull); the narrow bell of the effort curve used to bring the halfway point down to FLOOR.
 * 3) Eccentric: of the moments passing through the same pose (SAME_POSE), those with the lower effort curve (lowering) drop to at most ECC times; if the curve
 *    is equal in both passes, both are full.
 * 4) FLOOR: a working muscle never (turning point and lockout included) drops below this fraction of its peak.
 * @param {{ pos: Record<string, THREE.Vector3>, quat?: Record<string, THREE.Quaternion> }[]} frames joints at the phase samples (fk)
 * @param {(phase: number) => number} effort the pattern's effort curve
 * @returns {Float32Array}
 */
export function loadCurve(frames, effort) {
  const n = frames.length;
  const e = frames.map((_, i) => effort(i / n));
  const top = Math.max(...e), low = Math.min(...e);
  const out = new Float32Array(n).fill(1);
  if (!(top > 0) || top - low <= 1e-3 * top) return out;
  const r = e.map((v) => v / top);
  // Pose: each joint's centre plus an end point rotating with it (10 cm from the centre). Centres alone are not enough: in a calf raise the ankle
  // rotates in place and the centres don't move (the pose difference used to be numerical noise and the profile flickered).
  const joints = Object.keys(frames[0].pos);
  const pts = frames.map((F) => joints.flatMap((k) => [F.pos[k], F.quat?.[k] ? TIP.clone().applyQuaternion(F.quat[k]).add(F.pos[k]) : F.pos[k]]));
  const dist = Array.from({ length: n }, () => new Float32Array(n));
  let span = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      let d = 0;
      for (let k = 0; k < pts[i].length; k++) d = Math.max(d, pts[i][k].distanceTo(pts[j][k]));
      dist[i][j] = dist[j][i] = d;
      span = Math.max(span, d);
    }
  }
  for (let i = 0; i < n; i++) {
    let pose = r[i], same = r[i];
    for (let j = 0; j < n; j++) {
      const d = span > 1e-4 ? dist[i][j] / span : 0;
      pose = Math.max(pose, r[j] * (1 - (1 - FLOOR) * d));
      if (d <= SAME_POSE) same = Math.max(same, r[j]);
    }
    out[i] = Math.max(FLOOR, pose * Math.max(ECC, r[i] / same));
  }
  return out;
}

const PAIRS = ['upperarm', 'forearm', 'hand', 'thigh', 'shin', 'foot'];
/**
 * Are the left limbs the mirror image of the right ones throughout the exercise (about the midline, within 4 cm)?
 * Two-arm press / row: yes. Bird dog, walking, one-arm exercise: no.
 * @param {{ pos: Record<string, THREE.Vector3> }[]} frames
 */
export function mirrorSymmetric(frames) {
  return frames.every((F) => {
    const mid = F.pos.pelvis.x;
    return PAIRS.every((j) => {
      const l = F.pos[`${j}_L`], r = F.pos[`${j}_R`];
      return Math.hypot(l.x - mid + (r.x - mid), l.y - r.y, l.z - r.z) < 0.04;
    });
  });
}

/** @param {MuscleProfile} p @param {number} phase 0..1 */
export function loadAt(p, phase) {
  const n = p.load.length;
  const s = (((phase % 1) + 1) % 1) * n;
  const i = Math.floor(s), f = s - i;
  return p.load[i] * (1 - f) + p.load[(i + 1) % n] * f;
}
