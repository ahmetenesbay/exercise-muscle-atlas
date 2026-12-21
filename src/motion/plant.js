// Planted feet do not slide. A hip rotating between two keys in joint space swings the foot sideways on the way
// (in squats / sumo the feet opened and closed by 5–11 cm). Here, at every in-between pose, the leg (3 hip rotations + knee flexion)
// is solved numerically so the foot's horizontal position stays as in the first pose; the foot's world orientation (sole flat) is kept.
import * as THREE from 'three';
import { fk, unplant } from './fk.js';
import { samplePose, quat, euler } from './pose.js';
import { FOOT_HULL, hullLow } from './hulls.js';
import { kneePad, NORDIC_PAD } from './kit.js';

/** Movements where the feet slide on the floor (walking / running), leave it, or are part of the movement: foot planting is not applied. */
export const FEET_MOVE = new Set(['walking_lunge', 'sprint', 'step_up', 'jump_rope', 'mountain_climber', 'bicycle_crunch', 'dead_bug', 'bird_dog', 'bulgarian_split_squat', 'single_leg_romanian_deadlift', 'cable_knee_drive', 'cable_glute_kickback', 'lying_leg_raise', 'hanging_leg_raise', 'banded_lateral_walk', 'farmers_walk', 'suitcase_carry']);

const SIDES = ['L', 'R'];
const D2R = Math.PI / 180;
const _q = new THREE.Quaternion();
const DENSE = 24;

/** Leg parameter k: 0..2 rotation about the thigh's local axes, 3 knee flexion (radians). */
function nudge(pose, s, k, a) {
  const joints = { ...pose.joints };
  if (k < 3) {
    const e = [0, 0, 0];
    e[k] = a / D2R;
    joints[`thigh_${s}`] = euler(quat(joints[`thigh_${s}`]).multiply(quat(e, _q)));
  } else {
    joints[`shin_${s}`] = euler(quat(joints[`shin_${s}`]).multiply(quat([a / D2R, 0, 0], _q)));
  }
  return { ...pose, joints };
}

/** n×n system (Gaussian elimination). */
function linSolve(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let m = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    [A[i], A[m]] = [A[m], A[i]]; [b[i], b[m]] = [b[m], b[i]];
    for (let r = i + 1; r < n; r++) {
      const f = A[r][i] / A[i][i];
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
      b[r] -= f * b[i];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = b[i];
    for (let c = i + 1; c < n; c++) sum -= A[i][c] * x[c];
    x[i] = sum / A[i][i];
  }
  return x;
}

/** Keeps the foot's world orientation: the foot's local rotation is recomputed for the new shin rotation. */
function keepFootWorld(oldPose, newPose) {
  const Fo = fk(oldPose), Fn = fk(newPose);
  const joints = { ...newPose.joints };
  for (const s of SIDES) joints[`foot_${s}`] = euler(Fn.quat[`shin_${s}`].clone().invert().multiply(Fo.quat[`foot_${s}`]));
  return { ...newPose, joints };
}

/**
 * Solves the legs so the feet's horizontal position (x, z) stays on target.
 * @param {import('./pose.js').Pose} pose @param {{L: THREE.Vector3, R: THREE.Vector3}} target world position
 */
export function solveFeet(pose, target) {
  const EPS = 0.02, LAMBDA = 0.05, MAXSTEP = 0.3;
  // Foot planting shifts both feet together, so the legs cannot be solved independently: the shift is fixed into the root position
  // while solving, then planting is turned back on (the feet are on target, so the shift does not change).
  const base = unplant(pose);
  const at = (p) => { const F = fk(p); return { L: F.pos.foot_L, R: F.pos.foot_R }; };
  let p = base;
  for (let it = 0; it < 8; it++) {
    const g = at(p);
    const err = { L: [target.L.x - g.L.x, target.L.z - g.L.z], R: [target.R.x - g.R.x, target.R.z - g.R.z] };
    if (Math.max(Math.hypot(...err.L), Math.hypot(...err.R)) < 0.003) break;
    let next = p;
    for (const s of SIDES) {
      const cols = [0, 1, 2, 3].map((k) => { const g2 = at(nudge(p, s, k, EPS))[s]; return [(g2.x - g[s].x) / EPS, (g2.z - g[s].z) / EPS]; });
      const A = [0, 1].map((r) => [0, 1].map((c) => cols.reduce((sum, v) => sum + v[r] * v[c], 0) + (r === c ? LAMBDA * LAMBDA : 0)));
      const y = linSolve(A, err[s].slice());
      for (let k = 0; k < 4; k++) next = nudge(next, s, k, Math.max(-MAXSTEP, Math.min(MAXSTEP, cols[k][0] * y[0] + cols[k][1] * y[1])));
    }
    p = next;
  }
  return { ...keepFootWorld(base, p), root: pose.root, plant: pose.plant };
}

/**
 * If the feet are on the floor in all keys and foot motion is not part of the movement (feetMove: walking, heel raise…), pins the foot positions
 * to those of the first pose; applies to the keys and the dense samples (keys.dense).
 * @param {import('./patterns.js').Motion} motion
 */
export function plantFeet(motion) {
  if (!motion.keys.every((k) => k.plant === 'feet')) return motion;
  const F0 = fk(samplePose(motion.keys, 0));
  const target = { L: F0.pos.foot_L.clone(), R: F0.pos.foot_R.clone() };
  const keys = motion.keys.map((k) => solveFeet(k, target));
  keys.dense = Array.from({ length: DENSE }, (_, i) => solveFeet(samplePose(motion.keys, i / DENSE), target));
  return { ...motion, keys };
}

/**
 * The foot does not go through the floor. The movement pattern places the foot against the floor (foot planting, toe / kneeling solutions); a foot
 * in the air or lying on the floor could still enter it in the joint-space in-between poses or with a fixed ankle angle (stepping / swept-back foot:
 * kickback, knee drive, single-leg RDL, running; foot when kneeling). Here, at every dense sample, a foot below the floor is rotated at the ankle
 * (local x) by the smallest angle that brings it above the floor; foot-planted poses are not touched (fk.js plantShift seats the sole on the floor).
 * Floor: the top face of the mat (1 cm) if there is one. Rule test: floor-clearance.test.js.
 * @param {import('./patterns.js').Motion} motion
 */
export function clearFloor(motion) {
  const floor = (motion.props ?? []).some((p) => p.type === 'mat') ? 0.01 : 0;
  const samples = motion.keys.dense ?? Array.from({ length: DENSE }, (_, i) => samplePose(motion.keys, i / DENSE));
  const all = [...motion.keys, ...samples].filter((p) => p.plant !== 'feet');
  const turned = (p, j, a) => { const e = p.joints[j] ?? [0, 0, 0]; return { ...p, joints: { ...p.joints, [j]: [e[0] + a, e[1], e[2]] } }; };
  const gapOf = (p, s, a) => hullLow(fk(turned(p, `foot_${s}`, a)), `foot_${s}`, FOOT_HULL) - (floor + CLEAR_GAP);
  // The ankle stays within its joint limit (anatomy.js ROM ankle_dorsi -55..45, 0.5° margin).
  const inRom = (p, s, a) => { const d = dorsi(turned(p, `foot_${s}`, a), s); return d >= -54.5 && d <= 44.5; };
  /** Smallest angle that lifts the foot above the floor in direction `dir`; if none, the angle in that direction where the foot is highest (ok: false). */
  const need = (p, s, dir) => {
    let top = gapOf(p, s, 0), at = 0;
    for (let a = 2; a <= 70; a += 2) {
      if (!inRom(p, s, dir * a)) break;
      const g = gapOf(p, s, dir * a);
      if (g >= 0) {
        let lo = dir * (a - 2), hi = dir * a;
        for (let k = 0; k < 14; k++) { const m = (lo + hi) / 2; if (gapOf(p, s, m) < 0) lo = m; else hi = m; }
        return { a: hi, ok: true };
      }
      if (g > top) { top = g; at = dir * a; }
    }
    return { a: at, ok: false, top };
  };
  const turn = {};
  for (const s of SIDES) {
    const bad = all.filter((p) => gapOf(p, s, 0) < -CLEAR_TOL - CLEAR_GAP);
    if (!bad.length) continue;
    // The direction is chosen once for the whole movement (the foot jumps if it changes between samples): the one that clears all phases with the
    // least rotation; if none clears them, the one that keeps the foot highest.
    const score = (dir) => {
      const r = bad.map((p) => need(p, s, dir));
      return { fails: r.filter((x) => !x.ok).length, worst: Math.max(...r.map((x) => Math.abs(x.a))), low: Math.min(...r.map((x) => (x.ok ? 0 : x.top))) };
    };
    const [u, d] = [score(1), score(-1)];
    turn[s] = u.fails !== d.fails ? (u.fails < d.fails ? 1 : -1) : u.fails ? (u.low >= d.low ? 1 : -1) : u.worst <= d.worst ? 1 : -1;
  }
  if (!Object.keys(turn).length) return motion;
  const fix = (p) => {
    if (p.plant === 'feet') return p;
    let q = p;
    for (const s of Object.keys(turn)) {
      if (gapOf(q, s, 0) >= -CLEAR_TOL - CLEAR_GAP) continue;
      q = turned(q, `foot_${s}`, need(q, s, turn[s]).a);
    }
    return q;
  };
  const keys = motion.keys.map(fix);
  keys.dense = samples.map(fix);
  return { ...motion, keys };
}
/** Ankle dorsiflexion (degrees, toe up +; same definition as anatomy.js measure). */
const dorsi = (p, s) => {
  const F = fk(p), f = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat[`shin_${s}`].clone().invert().multiply(F.quat[`foot_${s}`]));
  return Math.atan2(f.y, f.z) / D2R;
};
/** Below-floor tolerance (m): shallower contact is not corrected; a corrected foot is placed this far above the floor. */
const CLEAR_TOL = 0.003, CLEAR_GAP = 0.002;
/**
 * In kneeling movements the knees stay on the mat in the in-between poses too. The keys are placed with knees on the mat (core.js onKnees), but
 * root position and rotation are interpolated separately between keys, so the knee traces an arc: in the ab wheel the knee joint went 6 cm
 * below the mat halfway through the rollout. If the lowest knee is on the mat (within 3 cm) in every key, each dense sample is shifted so that
 * the bottom of the lower knee stays at the same height as in the first key and the midpoint of the two knees stays in the same place.
 * @param {import('./patterns.js').Motion} motion
 */
export function keepKnees(motion) {
  // Surface the knees rest on: mat (1 cm), the nordic station's knee pad (NORDIC_PAD) or the floor.
  const props = motion.props ?? [];
  const floor = props.some((p) => p.type === 'mat') ? 0.01 : props.some((p) => p.variant === 'nordic') ? NORDIC_PAD : 0;
  const knees = (p) => { const F = fk({ ...p, plant: null }); return [kneePad(F, 'L'), kneePad(F, 'R')]; };
  const low = (k) => Math.min(k[0].y, k[1].y);
  if (!motion.keys.every((p) => p.plant !== 'feet' && low(knees(p)) < floor + 0.03)) return motion;
  const k0 = knees(motion.keys[0]), y0 = low(k0), x0 = (k0[0].x + k0[1].x) / 2, z0 = (k0[0].z + k0[1].z) / 2;
  const fix = (p) => {
    const k = knees(p), r = p.root.pos;
    return { ...p, root: { ...p.root, pos: [r[0] + x0 - (k[0].x + k[1].x) / 2, r[1] + y0 - low(k), r[2] + z0 - (k[0].z + k[1].z) / 2] } };
  };
  const samples = motion.keys.dense ?? Array.from({ length: DENSE }, (_, i) => samplePose(motion.keys, i / DENSE));
  const keys = motion.keys.map(fix);
  keys.dense = samples.map(fix);
  return { ...motion, keys };
}
