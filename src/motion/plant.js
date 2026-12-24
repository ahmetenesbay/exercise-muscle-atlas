// Planted feet do not slide. A hip rotating between two keys in joint space swings the foot sideways on the way
// (in squats / sumo the feet opened and closed by 5–11 cm). Here, at every in-between pose, the leg (3 hip rotations + knee flexion)
// is solved numerically so the foot's horizontal position stays as in the first pose; the foot's world orientation (sole flat) is kept.
import * as THREE from 'three';
import { fk, unplant, BIND_POS, PARENT } from './fk.js';
import { samplePose, quat, euler } from './pose.js';
import { FOOT_HULL, hullLow, hullPoints, handPoints } from './hulls.js';
import { kneePad, NORDIC_PAD } from './kit.js';

/** Movements where the feet slide on the floor (walking / running), leave it, or are part of the movement: foot planting is not applied. */
export const FEET_MOVE = new Set(['walking_lunge', 'sprint', 'step_up', 'jump_rope', 'mountain_climber', 'bicycle_crunch', 'dead_bug', 'bird_dog', 'bulgarian_split_squat', 'single_leg_romanian_deadlift', 'cable_knee_drive', 'cable_glute_kickback', 'lying_leg_raise', 'hanging_leg_raise', 'banded_lateral_walk', 'farmers_walk', 'suitcase_carry']);

const SIDES = ['L', 'R'];
const D2R = Math.PI / 180;
const _q = new THREE.Quaternion();
const DENSE = 24;
/** Dense samples of a motion: a limb leaving the floor between two of many keys needs at least 12 in between. */
function denseOf(keys) {
  const n = keys[0].glide || keys[0].spin ? DENSE : Math.max(DENSE, 12 * keys.length);
  return Array.from({ length: n }, (_, i) => samplePose(keys, i / n));
}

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

/** Floor the exercise is done on: the top face of the mat (1 cm) if there is one. */
const floorOf = (motion) => ((motion.props ?? []).some((p) => p.type === 'mat') ? 0.01 : 0);
/** Two-bone limbs: upper and lower bone, sign of the bend about the lower bone's local x axis. */
const TWO_BONE = { foot: ['thigh', 'shin', 1], hand: ['upperarm', 'forearm', -1] };
const _x = new THREE.Vector3(1, 0, 0);
/**
 * Closed-form leg / arm: the ankle (wrist) goes to `target`, the foot (hand) gets the world orientation `q`. The knee (elbow) bends to match the
 * hip–ankle distance, then the limb swings about the hip by the smallest rotation, so the knee keeps its direction. If the target is out of reach
 * the limb is straight and points at it. The pose must not be foot-planted (fk.js unplant).
 */
export function limbTo(pose, end, s, target, q) {
  const [up, low, sign] = TWO_BONE[end], U = `${up}_${s}`, L = `${low}_${s}`, E = `${end}_${s}`;
  const F = fk(pose), qL = quat(pose.joints[L]);
  const off = (a, b) => new THREE.Vector3(...BIND_POS[b]).sub(new THREE.Vector3(...BIND_POS[a]));
  const a = off(U, L), b = off(L, E);
  const lower = (d) => qL.clone().multiply(new THREE.Quaternion().setFromAxisAngle(_x, sign * d));
  const reach = (d) => b.clone().applyQuaternion(lower(d)).add(a);
  const to = target.clone().sub(F.pos[U]), D = to.length(), bend = sign * (pose.joints[L]?.[0] ?? 0) * D2R;
  let lo = -bend, hi = 150 * D2R - bend;
  if (reach(lo).length() <= D) hi = lo;
  for (let i = 0; i < 40 && hi > lo; i++) { const m = (lo + hi) / 2; if (reach(m).length() > D) lo = m; else hi = m; }
  const ql = lower(hi);
  const aim = reach(hi).applyQuaternion(F.quat[U]).normalize();
  const qU = new THREE.Quaternion().setFromUnitVectors(aim, to.normalize()).multiply(F.quat[U]);
  return { ...pose, joints: { ...pose.joints,
    [U]: euler(F.quat[PARENT[U]].clone().invert().multiply(qU)),
    [L]: euler(ql),
    [E]: euler(qU.clone().multiply(ql).invert().multiply(q)),
  } };
}
/** World path of a joint with the timing of the movement (samplePose) but straight between the keys: phase → { pos, quat }. */
function pathOf(keys, joint) {
  const marks = Array.from(keys, (k) => { const F = fk(k); return { root: { pos: F.pos[joint].toArray(), rot: euler(F.quat[joint]) }, joints: {}, plant: null, glide: k.glide, spin: k.spin }; });
  return (phase) => { const { root } = samplePose(marks, phase); return { pos: new THREE.Vector3(...root.pos), quat: quat(root.rot) }; };
}
const bendOf = (p, s) => Math.abs(p.joints[`shin_${s}`]?.[0] ?? 0);
/** A foot this close to the floor (m) in every key stands on it. */
const NEAR = 0.03;
/** Corrections below this (m) are left alone. */
const HOLD_TOL = 0.005;
/** Height at which a foot that hovered is set down (m above the floor). */
const SET_DOWN = 0.002;

/**
 * A foot standing on the floor in every key stays where it is, whatever the body is seated from (neck on the bench, buttocks on the mat, hands on
 * the floor or bar). plantFeet only knew the poses that are carried by the feet (plant: 'feet'), so in the hip thrust the feet slid 17 cm, in the
 * push-up the toes 3–16 cm, in the sit-up and bridge the feet followed the pelvis 2.5 cm above the mat.
 *
 * The foot turns about one point of its sole: the one that stays closest to the floor in all keys (ball of the foot when the heel lifts, toe tips in
 * a plank); the point keeps its place from the first key. What gives way:
 * - hands fixed too (motion.plantHands, fixed bar) or the body stands on the turning feet (sissy squat): the body shifts with the feet;
 *   the arms are solved afterwards (rigid.js), hence this runs before it.
 * - otherwise the hip and knee are solved. A leg that is straight in every key is not bent for this.
 * @param {import('./patterns.js').Motion} motion
 */
export function holdFeet(motion) {
  const keys = motion.keys, floor = floorOf(motion);
  const pitch = (k, s) => Math.asin(new THREE.Vector3(0, 0, 1).applyQuaternion(fk(k).quat[`foot_${s}`]).y) / D2R;
  const feet = keys.every((k) => k.plant === 'feet');
  // Flat feet under a body standing on them: plantFeet. A loop turning at constant speed (rope, walking) lifts the feet by itself.
  if (keys[0].spin || (feet && !SIDES.some((s) => keys.some((k) => Math.abs(pitch(k, s) - pitch(keys[0], s)) > 10)))) return motion;
  if (kneels(motion)) return motion; // the knees are the fixed point (keepKnees)
  const sides = SIDES.filter((s) => keys.every((k) => hullLow(fk(k), `foot_${s}`, FOOT_HULL) - floor < NEAR));
  if (!sides.length) return motion;
  const carried = sides.length === 2 && (feet || motion.plantHands || (motion.props ?? []).some((p) => p.attach === 'hands' && p.fixed));
  const F0 = fk(keys[0]);
  const target = {};
  for (const s of sides) {
    const j = `foot_${s}`, at = keys.map((k) => { const F = fk(k), y = hullPoints(F, j, FOOT_HULL).map((p) => p.y), low = Math.min(...y); return y.map((v) => v - low); });
    const lift = FOOT_HULL.map((_, i) => Math.max(...at.map((y) => y[i])));
    const i = lift.indexOf(Math.min(...lift)), pin = hullPoints(F0, j, FOOT_HULL)[i];
    const low0 = hullLow(F0, j, FOOT_HULL), y0 = Math.abs(low0 - floor) < HOLD_TOL ? low0 : floor + SET_DOWN;
    const path = pathOf(keys, j);
    // own: the foot's orientation in the pose itself, for a leg that is not solved.
    target[s] = (phase, own) => {
      const q = own ?? path(phase).quat, pts = hullPoints({ pos: { [j]: new THREE.Vector3() }, quat: { [j]: q } }, j, FOOT_HULL);
      return { pos: new THREE.Vector3(pin.x - pts[i].x, y0 - Math.min(...pts.map((p) => p.y)), pin.z - pts[i].z), quat: q };
    };
  }
  const bent = (s) => keys.some((k) => bendOf(k, s) > 8);
  let worst = 0;
  const hold = (pose, phase) => {
    let p = unplant(pose);
    const F = fk(p), goal = Object.fromEntries(sides.map((s) => [s, target[s](phase, bent(s) ? undefined : F.quat[`foot_${s}`].clone())]));
    const off = sides.map((s) => goal[s].pos.clone().sub(F.pos[`foot_${s}`]));
    worst = Math.max(worst, ...off.map((v) => v.length()));
    if (carried) {
      const d = off.reduce((a, v) => a.add(v), new THREE.Vector3()).divideScalar(off.length);
      p = { ...p, root: { ...p.root, pos: p.root.pos.map((v, k) => v + d.getComponent(k)) } };
    }
    for (const s of sides) if (bent(s)) p = limbTo(p, 'foot', s, goal[s].pos, goal[s].quat);
    return p;
  };
  const held = keys.map((k, i) => hold(k, i / keys.length));
  held.dense = Array.from({ length: DENSE }, (_, i) => hold(samplePose(keys, i / DENSE), i / DENSE));
  return worst > HOLD_TOL ? { ...motion, keys: held } : motion;
}

/** Contact distance (m, same as tools/slip-scan.mjs TOUCH) and clearance of a limb on its way (m). */
const TOUCH = 0.012, CLEARANCE = 0.03;
/**
 * A foot or empty hand that leaves the floor is lifted off it, not dragged along it. Between a pose standing on the floor and one in the air (or on another
 * spot) the joint-space path skimmed the floor: knee drive, kickback, single-leg RDL and bird dog dragged the foot 28–49 cm. Here, on the dense samples,
 * the limb rises twice its distance from the spot it left, up to CLEARANCE; knee and hip (elbow and shoulder) bend for it. A limb standing on the
 * same spot in two neighbouring keys stays there in between. motion.treadmill: running on the spot, the standing foot goes back with the belt.
 * @param {import('./patterns.js').Motion} motion
 */
export function liftSwing(motion) {
  const keys = motion.keys, n = keys.length, floor = floorOf(motion);
  if (motion.treadmill || keys[0].spin || keys.every((k) => k.plant === 'feet')) return motion;
  const holds = (s) => motion.plantHands || (motion.props ?? []).some((p) => p.type === 'machine' || p.attach === 'hands' || p.attach === `hand_${s}`);
  let dense = null;
  for (const s of SIDES) for (const end of holds(s) ? ['foot'] : ['foot', 'hand']) {
    const j = `${end}_${s}`;
    const lowest = (F) => (end === 'foot' ? hullLow(F, j, FOOT_HULL) : Math.min(...handPoints(F, s).map((p) => p.y))) - floor;
    const K = keys.map((k) => { const F = fk(k), low = lowest(F); return { pos: F.pos[j], on: low < TOUCH, near: low < NEAR }; });
    // On the floor in every key: holdFeet, plantHands and the pattern place it.
    const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    if (K.every((k) => k.near)) continue;
    const path = pathOf(keys, j);
    const poses = dense ?? motion.keys.dense ?? denseOf(keys);
    let drags = false;
    const next = poses.map((pose, i) => {
      const phase = i / poses.length, k = Math.floor(phase * n + 1e-9), A = K[k % n], B = K[(k + 1) % n], q = path(phase).quat;
      const p = unplant(pose), F = fk(p), pos = F.pos[j];
      if (!keys[0].glide && A.on && B.on && A.pos.distanceTo(B.pos) < TOUCH) {
        const goal = path(phase).pos;
        if (goal.distanceTo(pos) > HOLD_TOL) drags = true;
        return limbTo(p, end, s, goal, q);
      }
      const away = Math.min(Infinity, ...K.filter((c) => c.on).map((c) => flat(c.pos, pos)));
      if (lowest(F) < TOUCH && away > TOUCH / 2) drags = true;
      // Same place, the hand / foot turned along the path between the keys.
      const G = fk(limbTo(p, end, s, pos, q)), rise = SET_DOWN + Math.min(CLEARANCE, 2 * away) - lowest(G);
      return limbTo(p, end, s, rise > 0 ? pos.clone().setY(pos.y + rise) : pos, q);
    });
    if (drags) dense = next;
  }
  if (!dense) return motion;
  const out = keys.slice();
  out.dense = dense;
  return { ...motion, keys: out };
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
  const floor = floorOf(motion);
  const samples = motion.keys.dense ?? denseOf(motion.keys);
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
const knees = (p) => { const F = fk({ ...p, plant: null }); return [kneePad(F, 'L'), kneePad(F, 'R')]; };
const low = (k) => Math.min(k[0].y, k[1].y);
/** Is the lowest knee on its surface in every key: mat (1 cm), the nordic station's knee pad (NORDIC_PAD) or the floor. */
function kneels(motion) {
  const floor = (motion.props ?? []).some((p) => p.variant === 'nordic') ? NORDIC_PAD : floorOf(motion);
  return motion.keys.every((p) => p.plant !== 'feet' && low(knees(p)) < floor + 0.03);
}
/**
 * In kneeling movements the knees stay on the mat in the in-between poses too. The keys are placed with knees on the mat (core.js onKnees), but
 * root position and rotation are interpolated separately between keys, so the knee traces an arc: in the ab wheel the knee joint went 6 cm
 * below the mat halfway through the rollout. If the lowest knee is on the mat (within 3 cm) in every key, each dense sample is shifted so that
 * the bottom of the lower knee stays at the same height as in the first key and the knee (or knees) the body kneels on stays in the same place.
 * @param {import('./patterns.js').Motion} motion
 */
export function keepKnees(motion) {
  if (!kneels(motion)) return motion;
  const k0 = knees(motion.keys[0]), y0 = low(k0);
  // Feet lying on the floor in every key: the shin turns about the fixed knee so the ankle stays on its spot too.
  const floor = floorOf(motion), F0 = fk(motion.keys[0]);
  const lying = SIDES.filter((s) => motion.keys.every((p) => hullLow(fk(p), `foot_${s}`, FOOT_HULL) - floor < NEAR));
  const ankles = (p) => lying.reduce((q, s) => {
    const F = fk(q), knee = F.pos[`shin_${s}`], S = F.quat[`shin_${s}`];
    const now = F.pos[`foot_${s}`].clone().sub(knee), want = F0.pos[`foot_${s}`].clone().sub(knee).normalize();
    const turned = new THREE.Quaternion().setFromUnitVectors(now.normalize(), want).multiply(S);
    return { ...q, joints: { ...q.joints,
      [`shin_${s}`]: euler(F.quat[`thigh_${s}`].clone().invert().multiply(turned)),
      [`foot_${s}`]: euler(turned.clone().invert().multiply(F.quat[`foot_${s}`])),
    } };
  }, p);
  const fix = (p) => {
    const k = knees(p), r = p.root.pos;
    // Only the knee the body kneels on counts (both if level): in the bird dog the midpoint of both followed the lifted knee and slid the body.
    const w = k.map((v) => Math.max(0, 1 - (v.y - low(k)) / 0.005)), sum = w[0] + w[1];
    const d = (c) => (w[0] * (k0[0][c] - k[0][c]) + w[1] * (k0[1][c] - k[1][c])) / sum;
    return ankles({ ...p, root: { ...p.root, pos: [r[0] + d('x'), r[1] + y0 - low(k), r[2] + d('z')] } });
  };
  const samples = motion.keys.dense ?? denseOf(motion.keys);
  const keys = motion.keys.map(fix);
  keys.dense = samples.map(fix);
  return { ...motion, keys };
}
