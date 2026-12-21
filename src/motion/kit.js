// Shared tools for movement patterns: directions, arm inverse kinematics, preset body poses, effort curves.
import * as THREE from 'three';
import { buildPose, quat, euler } from './pose.js';
import { place, fk } from './fk.js';
import { FLAT_HAND_DEPTH, FOOT_HULL as SOLE_HULL, hullLow as soleLow } from './hulls.js';
import { envelopeLowest } from './envelope.js';

export { buildPose, place };

/**
 * Both soles in one plane (footplate: leg press): each foot turns by the smallest angle that makes its sole normal (foot local +y) match
 * the average of the two normals, perpendicular to the pelvis side axis. With knees flared, the shin tilts sideways and with a fixed foot angle the two soles
 * made a ~22° "V"; when the plate turned to one foot, the other sole's toes stuck out through the plate (review leg_press #1).
 */
/**
 * One foot on flat ground / a box: the sole normal (foot local +y) turns to world up by the smallest angle, and the pose slides vertically and
 * fore-aft so the lowest point of the sole lands at `y` and the ankle at `z` (plant null). Before, in step up the foot on the box was placed by
 * ankle height: as the knee bent the sole tilted and the foot went 4 cm into the box (collision scan 2026-12-18).
 */
export function footOn(pose, s, y, z) {
  const F = fk({ ...pose, plant: null });
  const n = new THREE.Vector3(0, 1, 0).applyQuaternion(F.quat[`foot_${s}`]);
  const world = new THREE.Quaternion().setFromUnitVectors(n, new THREE.Vector3(0, 1, 0)).multiply(F.quat[`foot_${s}`]);
  const p = { ...pose, joints: { ...pose.joints, [`foot_${s}`]: euler(F.quat[`shin_${s}`].clone().invert().multiply(world)) }, plant: null };
  const G = fk(p), r = p.root.pos;
  return { ...p, root: { ...p.root, pos: [r[0], r[1] + y - soleLow(G, `foot_${s}`, SOLE_HULL), r[2] + z - G.pos[`foot_${s}`].z] } };
}
export function flatSoles(pose) {
  const F = fk(pose);
  const side = new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat.pelvis);
  const nOf = (s) => new THREE.Vector3(0, 1, 0).applyQuaternion(F.quat[`foot_${s}`]);
  const n = nOf('L').add(nOf('R'));
  n.addScaledVector(side, -n.dot(side)).normalize();
  const joints = { ...pose.joints };
  for (const s of ['L', 'R']) {
    const turn = new THREE.Quaternion().setFromUnitVectors(nOf(s), n);
    const world = turn.multiply(F.quat[`foot_${s}`]);
    joints[`foot_${s}`] = euler(F.quat[`shin_${s}`].clone().invert().multiply(world));
  }
  return { ...pose, joints };
}

const D2R = Math.PI / 180;

/**
 * Unit direction starting downward, swung `fwd` degrees forward (+z) and `out` degrees to the side.
 * side: 'L' → +x, 'R' → -x.
 */
export function dir(fwd, out = 0, side = 'L') {
  const s = side === 'L' ? 1 : -1;
  const f = fwd * D2R, o = out * D2R;
  // Abduction must not reverse when the thigh passes 90° forward (it used to be multiplied by cos f: knees closed in and crossed).
  return [s * Math.sin(o) * Math.abs(Math.cos(f)), -Math.cos(f) * Math.cos(o), Math.sin(f) * Math.cos(o)];
}

/**
 * Leg direction: `fwd` degrees forward, lateral offset constant (x = sin(out)). In dir(), holding the abduction angle fixed
 * makes the lateral offset shrink to zero as the thigh approaches horizontal: feet slide inward when squatting. Here the knee and foot
 * stay put horizontally (foot stays in place, knee over the foot).
 */
export function legDir(fwd, out = 0, side = 'L') {
  const s = side === 'L' ? 1 : -1;
  const f = fwd * D2R, x = Math.sin(out * D2R), k = Math.sqrt(1 - x * x);
  return [s * x, -Math.cos(f) * k, Math.sin(f) * k];
}

/** Mirrors a left arm definition to the right arm (x axis). */
export const mirror = (v) => (v ? [-v[0], v[1], v[2]] : v);
export const mirrorArm = (a) => ({ ...a, upper: mirror(a.upper), fore: mirror(a.fore), hint: mirror(a.hint) });
export const bothArms = (L) => ({ L, R: mirrorArm(L) });
/** Two separate arms: both are written like the left arm, the right one is mirrored. */
export const pair = (L, R) => ({ L, R: mirrorArm(R) });
/** Arm in the world frame (directions relative to the floor). */
export const W = (upper, fore = upper, hint) => ({ upper, fore, hint, frame: 'world' });

/** Bell curve: at phase p, centre c, width w. */
export const bell = (p, c, w) => Math.exp(-(((p - c) / w) ** 2));

const STANCE_OUT = { narrow: 3, seat: 6, shoulder: 8, wide: 16, sumo: 24 };
const FOOT_YAW = { narrow: 5, seat: 12, shoulder: 15, wide: 25, sumo: 35 };

/** Symmetric legs: thigh and shin directions (degrees, world frame). */
export function legs(thighFwd, shinFwd, stance = 'shoulder', kneeOut = 0) {
  const out = STANCE_OUT[stance] ?? 8;
  const yaw = FOOT_YAW[stance] ?? 15;
  const leg = (side) => ({ thigh: legDir(thighFwd, out + kneeOut, side), shin: legDir(shinFwd, out * 0.4, side), footYaw: yaw });
  return { L: leg('L'), R: leg('R') };
}
/** Single leg (abduction 8°). */
export const leg = (thighFwd, shinFwd, side, extra = {}) => ({ thigh: legDir(thighFwd, 8, side), shin: legDir(shinFwd, 3, side), footYaw: 12, ...extra });
/** Straight leg in the given world direction. */
export const straightLeg = (d, extra = {}) => ({ thigh: d, shin: d, ...extra });

// ---- Arms: two-bone inverse kinematics from a palm target ----
// Dimensions from the model (metres, in the chest joint frame; left side).
export const SHOULDER_L = [0.165, 0.275, 0.017];
export const UPPER_ARM = 0.302;
export const FOREARM = 0.253 + 0.075; // elbow to palm (equipment attaches to the palm)
/** Position of the bar on the back (top of trapezius), chest frame. Same point as props.js 'back'. */
export const BACK_BAR = [0, 0.293, -0.072];

const sub = (a, b) => a.map((v, i) => v - b[i]);
const add = (a, b) => a.map((v, i) => v + b[i]);
const scale = (a, k) => a.map((v) => v * k);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.sqrt(dot(a, a));
const unit = (a) => scale(a, 1 / len(a));

/**
 * Closed-form two-bone solution: treats the bones as the shoulder→elbow→palm line. The model's bones are angled, so the palm lands
 * 10–15 cm from the target; used only as the first guess inside reach().
 */
function reachLine(palm, pole) {
  const t = sub(palm, SHOULDER_L);
  const d = Math.min(Math.max(len(t), Math.abs(UPPER_ARM - FOREARM) + 1e-3), UPPER_ARM + FOREARM - 1e-5);
  const tu = unit(t);
  const pp = sub(pole, scale(tu, dot(pole, tu)));
  const n = len(pp) > 1e-6 ? unit(pp) : [0, -1, 0];
  const cosA = (UPPER_ARM ** 2 + d ** 2 - FOREARM ** 2) / (2 * UPPER_ARM * d);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA ** 2));
  const upper = add(scale(tu, cosA), scale(n, sinA));
  const elbow = scale(upper, UPPER_ARM);
  // hint: direction the forearm bends toward (opposite of the elbow pole); when the arm is nearly straight it defines the plane.
  return { upper, fore: unit(sub(scale(tu, d), elbow)), hint: scale(n, -1) };
}
/**
 * Real position of the left palm (wrist + 7.5 cm along the forearm) and shoulder joint in the chest frame: the arm is built with the model's bones
 * and measured. The shoulder is not fixed: as the arm rises the clavicle rises too (buildPose shoulder rhythm), overhead the shoulder rises ~1 cm.
 */
function armOf(arm) {
  const F = fk(buildPose({ arms: { L: arm } }));
  const toChest = (v) => v.sub(F.pos.chest).applyQuaternion(F.quat.chest.clone().invert()).toArray();
  const f = F.pos.hand_L.clone().sub(F.pos.forearm_L).normalize();
  return { palm: toChest(F.pos.hand_L.clone().addScaledVector(f, FOREARM - 0.253)), shoulder: toChest(F.pos.upperarm_L.clone()) };
}
let ARM_REACH = 0;
/** Palm distance from the shoulder with a straight arm (~0.625 m with angled bones), minus a 4 mm margin: the elbow stays softly bent ~6° (at full lockout in-between poses bent the elbow backward). */
function armReach() {
  if (!ARM_REACH) {
    const a = armOf({ upper: [0, -1, 0], fore: [0, -1, 0], hint: [0, 0, 1] });
    ARM_REACH = len(sub(a.palm, a.shoulder)) - 0.004;
  }
  return ARM_REACH;
}

/**
 * Arm directions that bring the left palm to point `palm` in the chest frame; the elbow is pushed toward `pole`. The palm lands within 1 mm
 * of the target (if unreachable the arm is straight, pointing at the target).
 * The closed form (reachLine) treats the bones as the shoulder→elbow→palm line; the model's arm bones are angled in bind pose (shoulder→elbow 9°,
 * elbow→wrist 12° outward), and this angle swings any way as the upper arm rotates about its own axis: the palm missed by 10–15 cm (on the bench the bar
 * came down to the clavicle; same deviation in 83 exercises of the catalog). Here the closed-form target is corrected iteratively by the miss measured on the real
 * arm (in the chest frame; root and torso pose do not change the result). Rule test: reach-palm.test.js.
 * @returns {{ upper: number[], fore: number[], hint: number[] }} hint: direction the forearm bends toward.
 */
export function reach(palm, pole = [1, -1, 0]) {
  // Direction and elbow angle are corrected separately. Distance is corrected via the elbow angle (secant method): on the real arm the palm–shoulder distance shortens
  // linearly with the angle (angled forearm; ~0.7 mm/° when straight), while the closed-form distance barely changes near straight; correcting with a single vector
  // oscillated when the arm was nearly straight. An unreachable target is pulled to the arm's reach (from the current shoulder joint).
  const U = UPPER_ARM, Fo = FOREARM, R = armReach();
  const dOf = (th) => Math.sqrt(U * U + Fo * Fo + 2 * U * Fo * Math.cos(th));
  const d0 = Math.min(len(sub(palm, SHOULDER_L)), R);
  let u = unit(sub(palm, SHOULDER_L)), th = Math.acos(Math.min(1, Math.max(-1, (d0 * d0 - U * U - Fo * Fo) / (2 * U * Fo))));
  let prev = null, best = null;
  for (let i = 0; i < 24; i++) {
    const r = reachLine(add(SHOULDER_L, scale(u, dOf(th))), pole);
    const { palm: p, shoulder: sh } = armOf(r);
    const off = sub(palm, sh), want = Math.min(len(off), R), w = unit(off);
    const q = sub(p, sh), A = len(q);
    const err = len(sub(q, scale(w, want)));
    if (!best || err < best.err) best = { r, err };
    if (err < 5e-4) break;
    // dA/dθ < 0 (a bending arm gets shorter); if the secant cannot be measured or is inconsistent, use the slope at straight (~ -0.04 m/rad).
    let s = prev && Math.abs(th - prev.th) > 1e-5 ? (A - prev.A) / (th - prev.th) : -U * Fo * Math.sin(th) / dOf(th);
    if (!(s < -0.01)) s = -0.04;
    prev = { th, A };
    th = Math.min(2.6, Math.max(0, th + (want - A) / s));
    u = rotateBy(u, unit(q), w);
  }
  return best.r;
}
/** Rotates v by the rotation that takes a to b (Rodrigues). */
function rotateBy(v, a, b) {
  const k = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const s = len(k), c = dot(a, b);
  if (s < 1e-9) return v;
  const n = scale(k, 1 / s);
  const nxv = [n[1] * v[2] - n[2] * v[1], n[2] * v[0] - n[0] * v[2], n[0] * v[1] - n[1] * v[0]];
  return unit(add(add(scale(v, c), scale(nxv, s)), scale(n, dot(n, v) * (1 - c))));
}

/**
 * Arm with the upper arm along `upper`, forearm bent `deg` degrees toward `toward` (chest frame). The elbow angle is exactly `deg` (if two keys
 * carry the same angle it stays constant in between too: fly, pullover).
 */
export function bentArm(upper, toward, deg) {
  const u = unit(upper);
  const n = unit(sub(toward, scale(u, dot(toward, u))));
  const a = deg * D2R;
  return { upper: u, fore: add(scale(u, Math.cos(a)), scale(n, Math.sin(a))), hint: n };
}

/**
 * Braced-elbow arm (world frame): the elbow joint of arm `side` sits at point `elbow` (world), the forearm bends in the plane of the upper arm and `toward`
 * (world direction). The returned function turns a bend angle (degrees) into an arm definition; upper arm and bend
 * plane are the same at all angles, so the elbow stays put in keys and in-between poses. The upper arm direction is corrected by measuring in the pose: the bone is angled
 * (shoulder→elbow 9°), and the elbow of an arm given by direction was 4–5 cm off target. If the elbow is farther from the shoulder than the upper arm, it stays along the target line.
 * Concentration curl: the back of the elbow braces on the inner thigh (rule test braced-elbow.test.js).
 * @param {object} spec buildPose spec (without this arm)
 * @param {'L'|'R'} side
 * @param {number[]} elbow world position of the elbow joint
 * @param {number[]} toward world direction the forearm bends toward (front of the upper arm)
 * @returns {(deg: number) => { upper: number[], fore: number[], hint: number[], frame: 'world' }}
 */
export function bracedArm(spec, side, elbow, toward) {
  const T = new THREE.Vector3(...elbow);
  const armOfU = (u) => (deg) => ({ ...bentArm(u, toward, deg), frame: 'world' });
  const at = (u) => fk(buildPose({ ...spec, arms: { ...spec.arms, [side]: armOfU(u)(20) } }));
  let F = at([0, -1, 0]);
  let u = T.clone().sub(F.pos[`upperarm_${side}`]).normalize().toArray();
  for (let i = 0; i < 16; i++) {
    F = at(u);
    const sh = F.pos[`upperarm_${side}`];
    const got = F.pos[`forearm_${side}`].clone().sub(sh).normalize(), want = T.clone().sub(sh).normalize();
    if (got.angleTo(want) < 1e-4) break;
    u = rotateBy(u, got.toArray(), want.toArray());
  }
  return armOfU(u);
}

/**
 * Braced-forearm arm (world frame): elbow joint at `elbow`, forearm bone (elbow → wrist joint) exactly along `along`
 * (bracedArm + bend angle; the forearm direction is corrected by measuring in the pose). In wrist curls the forearm rests on the thigh and
 * only the hand moves (rule test braced-forearm.test.js).
 * @param {object} spec buildPose spec (without this arm) @param {'L'|'R'} side
 * @param {number[]} elbow world position of the elbow joint @param {number[]} along world direction of the forearm
 */
export function bracedForearm(spec, side, elbow, along) {
  const want = new THREE.Vector3(...along).normalize();
  let d = want.toArray(), arm = null;
  for (let i = 0; i < 8; i++) {
    const working = bracedArm(spec, side, elbow, d);
    const u = new THREE.Vector3(...working(0).upper);
    arm = working(u.angleTo(new THREE.Vector3(...d)) / D2R);
    const F = fk(buildPose({ ...spec, arms: { ...spec.arms, [side]: arm } }));
    const got = F.pos[`hand_${side}`].clone().sub(F.pos[`forearm_${side}`]).normalize();
    if (got.angleTo(want) < 1e-4) break;
    d = rotateBy(d, got.toArray(), want.toArray());
  }
  return arm;
}

/**
 * Palm at `palm`, forearm along `up` (chest frame; default vertical): the elbow pole is the point one forearm length below the palm. A palm
 * target alone does not determine the elbow; in the bottom pose of shoulder presses the elbow fell behind the shoulder (2026-12-18 shoulder review).
 */
export const forearmUp = (palm, up = [0, 1, 0]) => reach(palm, sub(sub(palm, scale(unit(up), FOREARM)), SHOULDER_L));

/** Nearly straight arm (elbow slightly bent) from the shoulder along `d`, chest frame. */
export const straight = (d, pole = [0, -1, 0], k = 0.6) => reach(add(SHOULDER_L, scale(unit(d), k)), pole);

/** Preset arms (left arm; right is mirrored). */
export const ARMS = {
  /**
   * Bar on the back: upper arm back-down, slightly out; forearm turns up-forward to the bar (elbow below and behind the wrist: wrist does not
   * deviate). rigid.js holdBackBar solves the grip pockets to the bar, the hand sits on the bar from above (hands.js onBackBar). It used to be built from a
   * palm target: the elbow fell inside the shoulder and the forearm flared out (the wrist would have deviated 50°).
   */
  backRack: bentArm([0.3, -0.4, -0.87], [0, 1, 1], 110),
  /** Good morning: grip wider than in the squat, elbows down-back. */
  backRackWide: bentArm([0.4, -0.4, -0.8], [0, 1, 1], 110),
  /** One dumbbell / kettlebell in both hands: arms hang down, palms meet at the midline in front of the hips (the weight hangs between the legs). */
  hang: reach([0.035, -0.3, 0.2], [1, -0.3, 0.2]),
  /** Arms hanging straight at the sides (world frame): dumbbell / bar at the sides. */
  side: W([0.1, -1, 0.02], [0.08, -1, 0.05]),
  /** Arms extended forward for balance (world frame). */
  reach: W([0.08, 0.05, 1], [0.02, 0.05, 1]),
  /**
   * Front rack (front squat): upper arm straight forward, 4° above horizontal in the chest frame (~16° down in the world when the torso leans ~20° at the bottom);
   * elbow bent 152°, forearm turns back-up to the shoulder. Shoulders are brought forward (RACK.clav): the bar sits on the front deltoid shelf, in front of the
   * clavicles. It used to be built from a palm target: elbows hung 42–52° down and out, the bar stayed 14 cm below the clavicle, held in the air in front of the chest
   * by the hands alone (review front_squat #1, #2). Rule test: front-rack.test.js.
   */
  frontRack: bentArm([0, Math.sin(4 * D2R), Math.cos(4 * D2R)], [0, 0.3, -1], 152),
  /**
   * Hack squat / standing calf machine: hands on the handles extending forward, in front of and outside the shoulder pads (neutral grip, thumb back);
   * forearm angled forward-up, elbow low, beside the torso. With the front-rack arm the elbows used to flare out and the handle was a floating
   * grip that followed the hand (review hack_squat #1).
   */
  padGrip: forearmUp([0.25, 0.32, 0.22], [0, 1, 0.5]),
  /** Start of the barbell overhead press: bar in front of the clavicles, forearms near vertical, elbows under and in front of the bar. */
  pressRack: forearmUp([0.24, 0.33, 0.2]),
  /**
   * Middle of the dumbbell press: dumbbells halfway (height between bottom and lockout), still outside the shoulders; path near vertical, converging
   * toward lockout. The middle palm used to be at ear level (y 0.47, only 4 cm above the bottom) and inward (x 0.24): in the first quarter of the press
   * the dumbbells slid in and passed 3.5 cm beside the temple (in reality ~10 cm). Rule test: tool-head.test.js.
   */
  pressMid: reach([0.3, 0.68, 0.09], [0.5, -1, 0.3]),
  /** Lockout: bar above the head, near the vertical of the shoulder joint (z 0.04). The old target z 0.17 was written for the closed form's miss. */
  pressTop: reach([0.22, 0.93, 0.04], [0.4, -1, 0.1]),
  /**
   * Start of the dumbbell press: dumbbells at ear level, outside and slightly in front of the shoulder; forearm vertical, elbow below and beside the shoulder,
   * slightly forward (scapular plane). There used to be only a palm target ([0.36, 0.31, 0.04]); once the palm landed exactly the elbow fell behind the shoulder.
   */
  dbBottom: forearmUp([0.37, 0.43, 0.15]),
  /**
   * Start of the Arnold press: dumbbells in front of the chin, elbows in front of the torso, forearms vertical (palms toward the face, see patterns.js). The forearm
   * target is 11° out: the model's angled forearm and wrist leaned the fingers inward and tilted the handle 20°. Dumbbells ~8 cm in front of the chin, hands
   * ~50 cm apart: before (palm [0.24, 0.38, 0.2]) the inner plate came 6.4 cm beside the chin (in reality ~10 cm; tool-head.test.js). Moved
   * further forward the palm cannot face the face (forearm rotation limit; shoulder-press-start "palms face the face").
   */
  arnoldBottom: forearmUp([0.26, 0.4, 0.22], [0.2, 1, 0]),
  /**
   * Lockout of the dumbbell press: dumbbells above the shoulders (palm ~3 cm outside the shoulder joint), arms near vertical. The old target (x 0.3)
   * spread the wrists 1.9x the shoulder joint width, arms made a "V" 15° out from vertical (2026-12-18 shoulder review D3).
   */
  dbTop: reach([0.195, 0.94, 0.0], [1, 0, 0]),
  /** Hand on the hip (resting arm). */
  hip: reach([0.2, -0.17, 0.05], [1, 0, -0.6]),
  /** Free arm in one-arm exercises: hangs loose at the side, elbow slightly bent, palm to the thigh. */
  rest: W([0.08, -1, 0.03], [0.05, -1, 0.07]),
  /** Hands beside the head (crunch). */
  ears: reach([0.1, 0.42, 0.01], [1, 0, 0.2]),
  /** Arms crossed on the chest (lower arm; CROSSED_ARMS for both). */
  crossed: reach([-0.08, 0.2, 0.17], [1, -0.5, 0.3]),
  // For an arm written as a world direction, the direction is the bone's local axis; the model's arm is angled out in bind pose (shoulder→elbow 9°, elbow→wrist
  // 12°). In supine arms the outward component given added to this and spread the arms 16–18° (dead bug, lying leg raise, glute bridge);
  // the inward component below compensates for the angle.
  /** Supine on the floor: arms on the floor beside the torso, palms down, hands beside the hips (shoulder→wrist ~6° out; feet +z). */
  floor: W([-0.06, -0.1, 1]),
  /** Supine on the floor: arms vertical to the ceiling, parallel (shoulder→wrist ~4° out). */
  ceiling: W([-0.12, 1, 0.05]),
};
/**
 * Arms crossed on the chest: right forearm on top of the left, 6 cm further from the chest; deliberately not symmetric (the pattern sets motion.crossedArms, the anatomy.js symmetry test skips the arms). Before, the two arms were mirror images and the forearms crossed at the same
 * depth (forearm 2.6 cm inside forearm; collision scan 2026-12-18).
 */
export const CROSSED_ARMS = pair(ARMS.crossed, reach([-0.08, 0.2, 0.23], [1, -0.5, 0.3]));

/**
 * Front rack (with ARMS.frontRack): wrist is the extra backward extension (degrees) added to the grip's own extension (hands.js GRIP_EXTENSION; wrist extension measured with anatomy.js
 * ~69°, ROM limit 95): palm faces up-forward, bar in the palm–finger pocket (the model's fingers have a single joint: a pocket instead of a fingertip grip).
 * clav: clavicle protraction and elevation (degrees): the shoulder blade slides forward, the front deltoids make the shelf the bar sits on; without bringing
 * the shoulders forward the bar either stayed away from the deltoid or passed through the throat.
 */
export const RACK = Object.freeze({ wrist: 48, clav: [32, 0] });

/** x with f(x) = 0 (bisection; f must change sign between lo..hi, otherwise the nearer end). */
export function solve(f, lo, hi, iters = 32) {
  let a = lo, b = hi, fa = f(a);
  if (Math.sign(fa) === Math.sign(f(b))) return Math.abs(fa) < Math.abs(f(b)) ? a : b;
  for (let i = 0; i < iters; i++) {
    const m = (a + b) / 2, fm = f(m);
    if (Math.sign(fm) === Math.sign(fa)) { a = m; fa = fm; } else b = m;
  }
  return (a + b) / 2;
}
/**
 * Underside of the toe tip, in the foot joint frame (from bind pose; the frontmost lower vertices of the model's foot muscles). The foot is one
 * piece (toes do not bend): the point that touches the floor in plank / push-up. In floor-supported exercises the torso tilt is solved from this point.
 */
export const TOE_TIP = [0, -0.053, 0.17];
/** Height of the toe tip (and of the knee when kneeling) on the mat: top of the mat (1 cm) + 0.5 cm. */
export const TOE_Y = 0.015;
/** World position of the toe tip. */
export const toeTip = (F, s) => new THREE.Vector3(...TOE_TIP).applyQuaternion(F.quat[`foot_${s}`]).add(F.pos[`foot_${s}`]);
/**
 * Point touching the floor when kneeling (top end of the shin bone, just below the kneecap), in the shin joint frame; the lowest muscle vertex
 * around the model's knee (same point with the knee bent 30–100°). Kneeling and quadruped poses are placed from this point.
 */
export const KNEE_PAD = [0, -0.037, 0.04];
export const kneePad = (F, s) => new THREE.Vector3(...KNEE_PAD).applyQuaternion(F.quat[`shin_${s}`]).add(F.pos[`shin_${s}`]);
/**
 * Kneeling: knees (KNEE_PAD) on the mat (or at height `top`), midpoint of the knees at z = 0. The knee joint used to be placed at 7 cm: the bottom of the kneecap
 * stayed 2 cm above the mat (ab wheel, cable crunch, nordic). Knees stay put in in-between poses too: plant.js keepKnees. Rule test floor-support.test.js.
 * @param {import('./pose.js').Pose} p
 */
export function onKnees(p, top = TOE_Y) {
  const F = fk({ ...p, plant: null });
  const low = Math.min(kneePad(F, 'L').y, kneePad(F, 'R').y), sh = Math.min(F.pos.shin_L.y, F.pos.shin_R.y);
  return place(p, { at: ['shin_L', 'shin_R'], y: sh - low + top, z: 0 });
}
/**
 * Thickness of the Nordic station's knee pad (m; sits on the floor, props.js nordicRoller). The knees rest on top of the pad (onKnees gets
 * NORDIC_PAD + 0.5 cm): they used to be at mat height (1.5 cm), shins 1.8 cm inside the 2.5 cm pad
 * (collision scan 2026-12-19).
 */
export const NORDIC_PAD = 0.025;
/** Ankle height above the floor (0.057 m as in bind pose). */
export const ANKLE_Y = 0.057;

// Outer hulls (points of the hands and feet that touch floor / surfaces): hulls.js.
export { FOOT_HULL, HAND_HULL, FINGER_HULL, hullLow } from './hulls.js';
/** Height of the wrist joint for a palm flat on the floor: palm on the mat (mat top + 0.5 cm, like TOE_Y); with hands.js flatten. */
export const HAND_Y = TOE_Y + FLAT_HAND_DEPTH;

// ---- Effort curves ----
// In a two-key loop [start, end]: 0→0.5 lift (contraction), 0.5→1 lower. peak = phase of the hardest moment (muscle brightness
// comes from this, strain-profile.js loadCurve). Where the external load's moment arm is largest at the end of the pull (row, reverse fly, face pull,
// lateral/front raise, hip thrust, back extension, hanging leg raise): 0.45. Largest at the bottom / stretched start (bench,
// push-up, dip, fly, pullover, deadlift/RDL, lunge, split squat, step-up, leg press): 0.08. Largest in the middle (curl): 0.2–0.25.
export const lift = (peak = 0.25, base = 0.15) => (p) =>
  Math.min(1, Math.max(base + 0.3 * Math.sin(Math.PI * p), base + (1 - base) * bell(p, peak, 0.15)));
/** Static hold (plank, carry): constant. The load profile (strain-profile.js loadCurve) counts a constant curve as 1 throughout: working muscles
 *  glow at peak for the whole movement. level is only the player's effort value. */
export const hold = (level = 0.65) => () => level;

// ---- Cameras ----
/** Height of the pull-up bar (world y, m). */
export const BAR_HEIGHT = 2.15;

/**
 * Body hanging from the bar: both hands are seated at the bar (y BAR_HEIGHT, z 0), the body swings below the hands. All hanging exercises are placed
 * with this; with only y given and z free, lifting the legs slid the hands (and bar) 17 cm forward (hanging leg raise).
 */
export const hangFrom = (pose) => place(pose, { at: ['hand_L', 'hand_R'], y: BAR_HEIGHT, z: 0 });

export const CAM = {
  side: { azimuth: 55, elevation: 8, distance: 3.6, height: 0.9 },
  front: { azimuth: 25, elevation: 6, distance: 3.5, height: 1.0 },
  back: { azimuth: 155, elevation: 10, distance: 3.6, height: 1.0 },
  lying: { azimuth: 78, elevation: 24, distance: 3.3, height: 0.5 },
  floor: { azimuth: 70, elevation: 22, distance: 3.2, height: 0.35 },
  hang: { azimuth: 40, elevation: 2, distance: 4.0, height: 1.35 },
};

// ---- Preset body poses ----
/** Standing (feet fixed on the floor). */
export function stand(spec = {}) {
  return buildPose({ legs: legs(0, 0, 'shoulder'), ...spec, axial: { pelvis: [2, 0, 0], ...spec.axial } });
}
/** Hip hinge: torso leaning forward, knees slightly bent. */
export function hinge(deg, spec = {}) {
  return buildPose({ legs: legs(14, -6, 'shoulder'), ...spec, axial: { pelvis: [deg, 0, 0], spine: [6, 0, 0], neck: [-14, 0, 0], head: [-10, 0, 0], ...spec.axial } });
}
/** Seated on a bench (feet on the floor). */
export function seated(spec = {}) {
  return buildPose({ legs: legs(88, 0, 'seat'), ...spec, axial: { pelvis: [-4, 0, 0], ...spec.axial } });
}
/**
 * Supine on a bench; incline: back angle (degrees, + head up, - head down). Feet on the floor, slightly wider than the shoulders (ankles
 * ~1.1x shoulder width), toes 15° out (was 'wide': 1.4x and 25°; in review the legs looked too spread).
 * Decline (incline < 0): hips at the high end; thighs run up-forward on the rising thigh pad (~10° bent from the back), knees
 * bend down over the end of the pad, shins hang down-forward and the ankles
 * lock under the roller of the bench's leg holder (see props.js 'under' legHold). Legs narrow: both ankles stay on one roller's padding.
 */
export function supineBench(spec = {}, incline = 0) {
  const decline = incline < 0;
  const p = buildPose({
    legs: decline ? legs(115, 20, 'narrow') : legs(72, -14, 'shoulder'),
    ...spec,
    root: { rot: [-(90 - incline), 0, 0] },
    axial: { neck: [6, 0, 0], ...spec.axial },
  });
  return place(p, { at: ['pelvis'], y: decline ? 0.72 : 0.56, z: 0 });
}
/** Supine on the floor, knees bent, soles on the floor, hip width (was shoulder width: knees opened in a "V"). */
export const KNEES_UP = legs(140, 15, 'narrow');
/** Body lying / sitting on the floor: torso and legs (feet placed in plant.js clearFloor, arms in the pattern). */
export const FLOOR_TRUNK = ['pelvis', 'spine', 'chest', 'head', 'thigh_L', 'thigh_R', 'shin_L', 'shin_R'];
/**
 * Height of the lowest hull point of a torso lying / sitting on the floor (m): top of the mat (1 cm) − 0.5 cm (skin compresses a bit; the hull
 * is ~0.4 cm below the skin).
 */
export const FLOOR_REST = 0.005;
/**
 * Shifts the pose vertically: lowest point of the torso (envelope.js) at `y`. lift: only upward (if it went into the floor). The torso on the floor used to be
 * placed by joint heights: in sit-up and russian twist the buttocks were 1.5–1.9 cm inside the mat, and in sit-up the hips dropped 3.6 cm as the torso rose
 * (collision scan 2026-12-18).
 */
export function restOn(pose, { y = FLOOR_REST, bones = FLOOR_TRUNK, lift = false } = {}) {
  const dy = y - envelopeLowest(fk({ ...pose, plant: null }), bones);
  if (lift && dy <= 0) return pose;
  const r = pose.root.pos;
  return { ...pose, root: { ...pose.root, pos: [r[0], r[1] + dy, r[2]] }, plant: null };
}
/** Supine on the floor; knees bent, soles on the floor. Torso on the mat at its lowest point. */
export function supineFloor(spec = {}) {
  const p = buildPose({ legs: KNEES_UP, ...spec, root: { rot: [-90, 0, 0], ...spec.root } });
  return restOn(place(p, { at: ['thigh_L', 'thigh_R', 'chest'], y: 0.1, z: 0 }));
}
/** Prone on the floor; incline: torso angle to the floor (~15 for push-up). */
export function prone(spec = {}, incline = 0) {
  return buildPose({ ...spec, root: { rot: [90 - incline, 0, 0] } });
}
/** Side-lying. side: the bottom side ('R' → left side up). */
/**
 * In side-lying the body centre is this far above the floor: the bottom shoulder and hip touch the top of the mat (1 cm). It used to be 0.19: the mat thickness
 * was not counted; the bottom shoulder was 2.4 cm, the hand under the head 2.8 cm, the bottom foot 1.8 cm inside the mat (collision scan).
 */
export const SIDE_Y = 0.205;
export function sideLying(side, spec = {}, tilt = 0) {
  const a = (90 - tilt) * (side === 'R' ? 1 : -1);
  return buildPose({ ...spec, root: { rot: [0, 0, a] } });
}
