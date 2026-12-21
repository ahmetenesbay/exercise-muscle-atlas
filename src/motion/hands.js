// Hands: a palm on the floor presses flat; a held bar / handle runs through the palm and the fingers wrap around it.
// In the bind pose the hand axes match the world axes: fingers -y, palm +z, left thumb +x.
import * as THREE from 'three';
import { fk } from './fk.js';
import { quat, euler } from './pose.js';
import { forearmRotation, forearmRotationOf, FOREARM_ROM, measure, ROM } from './anatomy.js';
import { FLAT_FINGERS, FLAT_ROLL, handPoints, hullPoints, HAND_HULL } from './hulls.js';
import { envelopeDeepest } from './envelope.js';

/** Forearm rotation beyond the anatomical range (degrees; 0 = in range). */
const excessOf = (r) => Math.max(0, r - FOREARM_ROM[1], FOREARM_ROM[0] - r);
/**
 * When choosing between the two grip branches (thumb to one side / the other; ~180° apart in forearm rotation) the wrong one lands far outside the range.
 * Up to ROOT_SLACK beyond the range is ignored in the choice: limitForearm closes this small excess at the end; the current posture decides.
 * (With the limit at the exact range, the rope knot in the cable crunch and the palm direction in the bayesian curl jumped to the opposite branch.)
 */
const ROOT_SLACK = 8;
const rootCost = (r) => Math.max(0, excessOf(r) - ROOT_SLACK);
const rotExcess = (pose, s) => rootCost(forearmRotation(fk(pose), s));

/**
 * Grip point (from the hand joint, in the hand's local axes, meters): the pocket between the palm and the curled fingers. The fingers bend
 * as one piece, so the pocket's place depends on the curl angle: measured from the model's hand vertices (tests/grip-pocket.test.js); a 1.6–2.2 cm handle
 * does not sink into the skin and the palm + fingers wrap it ~250°. The fingers used to bend -110° and stick to the palm, leaving this point
 * inside the fingers: the handle cut through them and looked like the "fingers do not wrap the handle".
 */
export const GRIP_LOCAL = { L: [0.002, -0.04, 0.054], R: [-0.002, -0.04, 0.054] };
/** When gripping, the wrist extends slightly (the bar comes closer to the forearm line) and the fingers wrap the bar (right angle: the pocket stays open). */
export const GRIP_EXTENSION = 30;
export const GRIP_CURL = -90;
const CUP_CURL = -50;
/** Fist: fingers close into the palm. */
export const FIST_CURL = -105;

/** Bars held with an underhand grip (palm up / forward); the rest are overhand. */
const UNDERHAND = new Set(['barbell_curl', 'preacher_curl', 'chin_up', 'reverse_grip_lat_pulldown', 'reverse_grip_triceps_pushdown', 'wrist_curl']);
/** Equipment where both hands hold the same handle. */
const BARS = new Set(['barbell', 'ez_bar', 'pullup_bar', 'handle_bar', 'roller', 'kettlebell']);

const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

/** @param {{pos: Record<string, THREE.Vector3>, quat: Record<string, THREE.Quaternion>}} F fk result */
export const gripPoint = (F, side, out) => out.fromArray(GRIP_LOCAL[side]).applyQuaternion(F.quat[`hand_${side}`]).add(F.pos[`hand_${side}`]);
/** Thumb–little finger axis (the direction the handle lies in the palm). */
export const thumbAxis = (F, side, out) => out.copy(X).applyQuaternion(F.quat[`hand_${side}`]);
export const palmNormal = (F, side, out) => out.copy(Z).applyQuaternion(F.quat[`hand_${side}`]);
export const fingerDir = (F, side, out) => out.set(0, -1, 0).applyQuaternion(F.quat[`hand_${side}`]);

/** Grip point from the joints in the scene (J.pos / J.quat): for placing equipment. */
export function gripFrom(J, side, out) {
  const q = J.quat(`hand_${side}`, _q);
  return J.pos(`hand_${side}`, out).add(_v.fromArray(GRIP_LOCAL[side]).applyQuaternion(q));
}

/** World rotation of the hand → local angle in the pose (relative to the forearm). */
function setHandWorld(pose, F, side, world) {
  const local = F.quat[`forearm_${side}`].clone().invert().multiply(world);
  pose.joints[`hand_${side}`] = euler(local);
}

/** Wrist angle: grip extension + the pattern's own bend (e.g. the wrist flexes and extends in wrist curl). */
const extension = (flex = 0) => quat([GRIP_EXTENSION + flex, 0, 0]);

/**
 * For a bar on the back the hand sits on the bar from above: thumb axis along the bar (overhand), palm on the bar's rear-top face (down-forward
 * in the chest frame), hand (metacarpals) continuing the forearm but leaning forward at least BACK_BAR_FINGERS[0] degrees from the torso's
 * upright (at most [1]); fingers wrap down the front of the bar. Wrist near neutral, slightly flexed; not bent back. The model's fingers are
 * a single joint: the thumb going under the bar is not drawn.
 * The hand used not to be adjusted: the palm faced back, the straight fingers were open like a claw above the bar, the wrist was bent back.
 */
export const BACK_BAR_FINGERS = [60, 100];
function onBackBar(pose, side) {
  const F = fk(pose);
  const q = F.quat.chest, inv = q.clone().invert();
  const u = new THREE.Vector3().subVectors(F.pos[`hand_${side}`], F.pos[`forearm_${side}`]).applyQuaternion(inv);
  const [lo, hi] = BACK_BAR_FINGERS.map((d) => d * (Math.PI / 180));
  const a = Math.min(hi, Math.max(lo, Math.atan2(u.z, u.y)));
  const x = new THREE.Vector3(-1, 0, 0).applyQuaternion(q);
  const f = new THREE.Vector3(0, Math.cos(a), Math.sin(a)).applyQuaternion(q);
  const y = f.negate(), z = new THREE.Vector3().crossVectors(x, y);
  setHandWorld(pose, F, side, new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(x, y, z)));
  pose.joints[`fingers_${side}`] = [GRIP_CURL, 0, 0];
}

/** Palm flat on the floor: fingers toward the torso's head direction (horizontal), palm down. */
/**
 * An empty hand with the wrist below this and the forearm pointing down counts as pressing on the floor (m). The wrist of a flat palm is at ~6 cm (kit.js HAND_Y). It used to be
 * 0.15: a hand 15 cm off the floor, ready to catch a fall (bottom of the nordic), was also glued to the floor and the wrist deviated 33° in in-between poses.
 */
const HAND_FLOOR = 0.12;
function flatten(pose, F, side, turnIn = 0, maxRoll = FLAT_ROLL) {
  const f = _v.set(0, 1, 0).applyQuaternion(F.quat.chest).setY(0);
  if (f.lengthSq() < 1e-4) f.set(0, 0, 1).applyQuaternion(F.quat.chest).setY(0);
  f.normalize();
  if (turnIn) {
    // Fingers turned in (close-grip push-up): turnIn degrees toward -x on the left hand, +x on the right.
    const a = turnIn * (Math.PI / 180), lat = new THREE.Vector3().crossVectors(Y, f);
    f.multiplyScalar(Math.cos(a)).addScaledVector(lat, -(side === 'L' ? 1 : -1) * Math.sin(a)).normalize();
  }
  const y = f.clone().negate(), z = new THREE.Vector3(0, -1, 0);
  const x = new THREE.Vector3().crossVectors(y, z);
  // Fingers in the palm plane, hand tilted slightly thumb side up (hulls.js FLAT_FINGERS / FLAT_ROLL; wrist height FLAT_HAND_DEPTH):
  // the model's thumb is fixed 3 cm below the palm (opposed), so with the palm fully flat the thumb tip sank into the floor. Tilt means radial deviation
  // and forearm rotation: if either exceeds the joint limit (bottom of the push-up, forearm at the pronation limit) the tilt is reduced.
  const flat = new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(x, y, z));
  pose.joints[`fingers_${side}`] = [FLAT_FINGERS, 0, 0];
  let best = null;
  // Last resort: reverse tilt (only if the radial deviation limit is exceeded; e.g. the hand catching the fall in the nordic).
  for (const r of [maxRoll, maxRoll * 0.66, maxRoll * 0.33, 0, -4, -8]) {
    const trial = { ...pose, joints: { ...pose.joints } };
    setHandWorld(trial, F, side, flat.clone().multiply(quat([0, side === 'L' ? r : -r, 0])));
    const dev = measure(trial)[`wrist_dev_${side}`], [dlo, dhi] = ROM.wrist_dev;
    const over = excessOf(forearmRotationOf(trial, side)) + Math.max(0, dev - dhi + 1, dlo + 1 - dev);
    if (!best || over < best.over) best = { over, joints: trial.joints };
    if (over === 0) break;
  }
  pose.joints[`hand_${side}`] = best.joints[`hand_${side}`];
}

/**
 * Two hands on the same bar: thumb axis parallel to the bar, fingers continuing the forearm, palm direction by overhand/underhand grip.
 * wrists: bar direction from the line through the wrists (hands side by side, one short handle). With hands 9 cm apart the grip points move on a
 * 5 cm lever as the hand turns: rotating by the line through the points did not converge in in-between poses, the hand turned perpendicular to the handle.
 */
function gripBar(pose, under, wrists = false) {
  const flex = { L: pose.joints.hand_L?.[0] ?? 0, R: pose.joints.hand_R?.[0] ?? 0 };
  // On a single handle each hand grips in the direction closest to the pattern's posture (handle from below / above): with hands stacked (pallof:
  // one on top of the other, thumbs up) one gets an overhand and the other an underhand grip; forearm rotation stays in the anatomical range.
  let sign = null;
  for (let it = 0; it < 3; it++) {
    const F = fk(pose);
    const d = wrists ? F.pos.hand_L.clone().sub(F.pos.hand_R) : gripPoint(F, 'L', new THREE.Vector3()).sub(gripPoint(F, 'R', new THREE.Vector3()));
    if (d.lengthSq() < 1e-4) return;
    d.normalize();
    const worldOf = (s, sg) => {
      const u = new THREE.Vector3().subVectors(F.pos[`hand_${s}`], F.pos[`forearm_${s}`]);
      u.addScaledVector(d, -u.dot(d));
      if (u.lengthSq() < 1e-6) return null;
      const y = u.normalize().negate();
      const x = d.clone().multiplyScalar(sg);
      const z = new THREE.Vector3().crossVectors(x, y);
      return new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(x, y, z)).multiply(extension(flex[s]));
    };
    if (wrists && !sign) {
      // Of the two directions, the one whose forearm rotation is in the anatomical range; if both, the one closer to the hand's current thumb direction.
      sign = {};
      for (const s of ['L', 'R']) {
        const cost = (sg) => { const w = worldOf(s, sg); if (!w) return 0; const p = { ...pose, joints: { ...pose.joints } }; setHandWorld(p, F, s, w); return rotExcess(p, s); };
        const a = cost(1), b = cost(-1);
        sign[s] = Math.abs(a - b) > 1 ? (a < b ? 1 : -1) : X.clone().applyQuaternion(F.quat[`hand_${s}`]).dot(d) >= 0 ? 1 : -1;
      }
    }
    for (const s of ['L', 'R']) {
      const world = worldOf(s, sign ? sign[s] : under ? 1 : -1);
      if (!world) continue;
      setHandWorld(pose, F, s, world);
      pose.joints[`fingers_${s}`] = [GRIP_CURL, 0, 0];
    }
  }
}

/**
 * A cable handle is held perpendicular to the cable: the hand is rotated about the forearm axis by the smallest angle that makes the thumb axis
 * (where the handle lies) perpendicular to the cable. If the handle is in line with the cable, the cable seems to run past the hand and the handle slips out of it.
 */
function alignToCable(pose, side, anchor, ref) {
  const F = fk(pose);
  const g = gripPoint(F, side, new THREE.Vector3());
  const c = _v.fromArray(anchor).sub(g).normalize().clone();
  const f = F.pos[`hand_${side}`].clone().sub(F.pos[`forearm_${side}`]).normalize();
  const t0 = thumbAxis(F, side, new THREE.Vector3());
  const perp = t0.clone().addScaledVector(f, -t0.dot(f));
  const A = t0.dot(f) * f.dot(c), B = perp.dot(c), C = new THREE.Vector3().crossVectors(f, t0).dot(c);
  const r = Math.hypot(B, C);
  if (r < 1e-3 || Math.abs(A) > r) return; // cable in line with the forearm, or no solution
  // A + B cosθ + C sinθ = 0 → θ = atan2(C, B) ± acos(-A / r); the smaller one
  const base = Math.atan2(C, B), d = Math.acos(-A / r);
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  // There are two solutions (thumb up / down): the one closer to the thumb direction in the movement's first pose (ref) is chosen, so it
  // does not jump between roots.
  const thumbAt = (a) => new THREE.Vector3().addScaledVector(f, t0.dot(f)).addScaledVector(perp, Math.cos(a)).addScaledVector(new THREE.Vector3().crossVectors(f, t0), Math.sin(a));
  // First the solution with forearm rotation in the anatomical range (FOREARM_ROM); if both, the one closer to ref.
  const bad = (a) => rootCost(forearmRotation(F, side, F.quat[`hand_${side}`].clone().premultiply(new THREE.Quaternion().setFromAxisAngle(f, a))));
  // With ref (thumb direction in the previous sample) continuity comes first; without it, the solution that respects the ROM.
  const th = [wrap(base + d), wrap(base - d)].sort((a, b) => (ref ? thumbAt(b).dot(ref) - thumbAt(a).dot(ref) : Math.abs(bad(a) - bad(b)) > 1 ? bad(a) - bad(b) : Math.abs(a) - Math.abs(b)))[0];
  const world = F.quat[`hand_${side}`].clone().premultiply(new THREE.Quaternion().setFromAxisAngle(f, th));
  setHandWorld(pose, F, side, world);
  return thumbAt(th);
}

/**
 * Palm direction of a hand holding a dumbbell: rotated about the forearm axis so the palm normal turns toward the `dir` direction in the chest frame
 * (its component perpendicular to the forearm). dir.x is +x for the left hand, -x for the right (sideways = outward). frame: 'chest' (default),
 * 'world' (world direction, not mirrored) or 'head' (head frame: a palm holding a plate against the head turns with it as the head tilts).
 */
function orientPalm(pose, side, dir, frame = 'chest') {
  const F = fk(pose);
  const f = F.pos[`hand_${side}`].clone().sub(F.pos[`forearm_${side}`]).normalize();
  const tg = frame === 'world' ? new THREE.Vector3(...dir).normalize()
    : new THREE.Vector3(dir[0] * (side === 'L' ? 1 : -1), dir[1], dir[2]).normalize().applyQuaternion(F.quat[frame === 'head' ? 'head' : 'chest']);
  const proj = (v) => v.clone().addScaledVector(f, -v.dot(f));
  const a = proj(palmNormal(F, side, new THREE.Vector3())), b = proj(tg);
  if (a.lengthSq() < 1e-6 || b.lengthSq() < 1e-6) return;
  a.normalize(); b.normalize();
  const th = Math.atan2(new THREE.Vector3().crossVectors(a, b).dot(f), a.dot(b));
  setHandWorld(pose, F, side, F.quat[`hand_${side}`].clone().premultiply(new THREE.Quaternion().setFromAxisAngle(f, th)));
}

/**
 * A machine arm's handle is parallel to the arm's rotation axis: the hand is rotated about the forearm axis so its local +x axis (thumb on the left,
 * little finger on the right) is as close as possible to `dir`. In the pec deck the handle is vertical, thumbs up; in presses
 * horizontal, thumbs in (palm forward, pronation: forearm rotation stays in the anatomical range); on the T-bar V-handle a neutral grip,
 * thumbs forward.
 */
function alignThumb(pose, side, dir) {
  const F = fk(pose);
  const f = F.pos[`hand_${side}`].clone().sub(F.pos[`forearm_${side}`]).normalize();
  const proj = (v) => v.clone().addScaledVector(f, -v.dot(f));
  const a = proj(thumbAxis(F, side, new THREE.Vector3())), b = proj(dir);
  if (a.lengthSq() < 1e-6 || b.lengthSq() < 1e-6) return;
  a.normalize(); b.normalize();
  const th = Math.atan2(new THREE.Vector3().crossVectors(a, b).dot(f), a.dot(b));
  setHandWorld(pose, F, side, F.quat[`hand_${side}`].clone().premultiply(new THREE.Quaternion().setFromAxisAngle(f, th)));
}
/**
 * Wrist straight without sideways deviation: the hand turns about the palm normal so the hand line (wrist to finger base) continues the forearm line
 * in the palm plane (flexion / extension is kept, the palm direction does not change). In the bind pose the hand is in ~10° ulnar deviation from the forearm; with the palm
 * down or in, this deviation remained as the hand angling outward: in the hand gripper and band finger extension the hand pointed 15–24° outward in front
 * of the body (re-review hand_gripper #3, band_finger_extension #4, 2026-12-19). The pattern requests it with motion.wristStraight.
 */
function straightWrist(pose, side) {
  const F = fk(pose), n = palmNormal(F, side, new THREE.Vector3());
  const proj = (v) => v.addScaledVector(n, -v.dot(n));
  const a = proj(F.pos[`fingers_${side}`].clone().sub(F.pos[`hand_${side}`])), b = proj(F.pos[`hand_${side}`].clone().sub(F.pos[`forearm_${side}`]));
  if (a.lengthSq() < 1e-8 || b.lengthSq() < 1e-8) return;
  a.normalize(); b.normalize();
  const th = Math.atan2(new THREE.Vector3().crossVectors(a, b).dot(n), a.dot(b));
  setHandWorld(pose, F, side, F.quat[`hand_${side}`].clone().premultiply(new THREE.Quaternion().setFromAxisAngle(n, th)));
}
/** One strand of the triceps rope: from the knot (cable hook) to the fist (m); half of a 70 cm rope minus the end knob. */
export const ROPE_STRAND = 0.3;

/**
 * The rope knot: the two strands (ROPE_STRAND) join at the knot; the knot is the strands' length ahead of the middle of the fists toward the pulley (perpendicular
 * to the line joining the fists). props.js draws it, ropeHold turns the hand to match.
 */
export function ropeKnot(gL, gR, anchor, out = new THREE.Vector3()) {
  const across = gL.clone().sub(gR);
  const half = across.length() / 2;
  across.normalize();
  out.addVectors(gL, gR).multiplyScalar(0.5);
  const u = new THREE.Vector3().fromArray(anchor).sub(out);
  u.addScaledVector(across, -u.dot(across)).normalize();
  return out.addScaledVector(u, Math.sqrt(Math.max(ROPE_STRAND ** 2 - half ** 2, 0.05 ** 2)));
}

/**
 * The rope runs through the fist: the hand is rotated about the forearm axis so the thumb–little finger axis is as close as possible to the strand going
 * to the knot; the rope leaves from one end of the fist, not through the palm or fingers. Whether the knot is on the thumb side (cable crunch:
 * rope leaves the top of the fist) or the little finger side (face pull: thumbs point at the face) is chosen by the anatomical range of
 * forearm rotation. Applying it again gives the same result (patterns also use it in the arm solve: the grip point moves as the hand turns).
 */
export function ropeHold(pose, anchor) {
  const out = { ...pose, joints: { ...pose.joints } };
  const sign = {};
  for (let it = 0; it < 3; it++) {
    const F = fk(out);
    const gL = gripPoint(F, 'L', new THREE.Vector3()), gR = gripPoint(F, 'R', new THREE.Vector3());
    const knot = ropeKnot(gL, gR, anchor);
    const strand = { L: knot.clone().sub(gL), R: gR.clone().sub(knot) }; // the hand's local +x direction (little finger side on the right hand)
    for (const s of ['L', 'R']) {
      if (!sign[s]) {
        const cost = (sg) => { const p = { ...out, joints: { ...out.joints } }; alignThumb(p, s, strand[s].clone().multiplyScalar(sg)); return rotExcess(p, s); };
        const a = cost(1), b = cost(-1);
        sign[s] = Math.abs(a - b) > 1 ? (a < b ? 1 : -1) : X.clone().applyQuaternion(F.quat[`hand_${s}`]).dot(strand[s]) >= 0 ? 1 : -1;
      }
      alignThumb(out, s, strand[s].multiplyScalar(sign[s]));
    }
  }
  for (const s of ['L', 'R']) out.joints[`fingers_${s}`] = [GRIP_CURL, 0, 0];
  return out;
}

const NEG_X = new THREE.Vector3(-1, 0, 0), NEG_Y = new THREE.Vector3(0, -1, 0), NEG_Z = new THREE.Vector3(0, 0, -1);
/** Machine kind → target direction of the hand's local +x axis (left, right). */
export const LEVER_THUMB = { pec_deck: [Y, NEG_Y], torso_rot: [Y, NEG_Y], rear_delt: [Y, NEG_Y], chest_press: [NEG_X, NEG_X], shoulder_press: [NEG_X, NEG_X], t_bar: [Z, NEG_Z], leg_curl_lying: [NEG_X, NEG_X], leg_press: [NEG_Z, Z], hack_squat: [NEG_Z, Z], calf_frame: [NEG_Z, Z] };

/**
 * In cable handle movements (if the cable carries its own handle), a function that keeps the handle perpendicular to the cable in every pose; otherwise null.
 * Applied to the movement's dense samples so it holds in in-between poses too (see patterns.js).
 */
export function cableAligner(motion) {
  const hold = [];
  for (const p of motion.props) {
    if (p.type !== 'cable' || !p.anchor || p.grips === false || p.toBar) continue;
    // Two-handed rope / V-handle (face pull, pallof, crunch…) handles are held along the rope: only the single-hand D-handle is perpendicular to the cable.
    if (p.attach === 'hand_L' || p.attach === 'hand_R') hold.push([p.attach.slice(-1), p.anchor]);
  }
  if (!hold.length) return null;
  // Ordered samples (in phase order): each hand uses the previous sample's thumb direction for continuity.
  return (poses) => {
    const prev = {};
    return poses.map((pose) => {
      const q = { ...pose, joints: { ...pose.joints } };
      hold.forEach(([s, a], i) => { prev[i] = alignToCable(q, s, a, prev[i]) ?? prev[i]; });
      return limitForearm(q);
    });
  };
}

/** Wrist extension on the dip bar: palm faces the top of the bar (down-in), the bar sits in the palm just below the wrist. */
export const DIP_EXTENSION = 50;
/** Most wrist deviation (radial/ulnar) along the bar in the dip, degrees (ROM: ulnar 30 + grip allowance 10). */
const DIP_DEVIATION = 28;

/**
 * Parallel bars (dip): both hands on bars parallel to the body's forward direction (+z). Thumb forward, fingers continue the forearm (in the plane
 * perpendicular to the bar) downward and the wrist extends by DIP_EXTENSION: the palm presses the bar from above, fingers wrap around the outside
 * of the bar. The grip point (GRIP_LOCAL) becomes the bar axis. The world direction is set absolutely: applying it again gives the same result.
 */
export function gripDip(pose) {
  const F = fk(pose);
  for (const s of ['L', 'R']) {
    const f = new THREE.Vector3().subVectors(F.pos[`hand_${s}`], F.pos[`forearm_${s}`]).normalize();
    const u = f.clone().addScaledVector(Z, -f.dot(Z));
    if (u.lengthSq() < 1e-6) continue;
    u.normalize();
    // If the forearm is inclined along the bar (elbow back at the bottom of the dip) the hand is not turned fully into the bar plane: the wrist deviates at most
    // DIP_DEVIATION, and for the rest the bar crosses the palm slightly diagonally (as in reality). Otherwise the wrist deviated 50° ulnar.
    const tilt = u.angleTo(f), lim = DIP_DEVIATION * (Math.PI / 180);
    if (tilt > lim) u.lerp(f, 1 - lim / tilt).normalize();
    const y = u.negate();
    const x = Z.clone().multiplyScalar(s === 'L' ? 1 : -1).addScaledVector(y, -Z.dot(y) * (s === 'L' ? 1 : -1)).normalize(); // thumb forward (on the right hand the thumb is local -x)
    const z = new THREE.Vector3().crossVectors(x, y); // palm: toward the body's midline (down-in once the wrist extends)
    const world = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)).multiply(quat([DIP_EXTENSION, 0, 0]));
    setHandWorld(pose, F, s, world);
    pose.joints[`fingers_${s}`] = [GRIP_CURL, 0, 0];
  }
  return pose;
}

/** The elbow rotates at most this much about the shoulder–wrist line (degrees). */
const SWIVEL_MAX = 45;
/** While rotating, the elbow moves at most this much (m): in a bent arm the elbow position is the movement's form (elbow angle in push-up, press). */
const ELBOW_SHIFT = 0.05;
/** Excess rotation is pulled this far inside the limit (degrees): in-between poses between keys and dense samples stay in range too. */
const ROT_MARGIN = 2;
/** If the elbow is bent more than this (degrees) it is not swivelled (except a hand on the floor). */
const SWIVEL_ELBOW = 50;
/** Elbow flexion (degrees): angle between the upper arm and forearm directions. */
const elbowFlex = (F, s) => {
  const u = F.pos[`forearm_${s}`].clone().sub(F.pos[`upperarm_${s}`]), f = F.pos[`hand_${s}`].clone().sub(F.pos[`forearm_${s}`]);
  return (u.angleTo(f) * 180) / Math.PI;
};
/** First the hand turns at most this much about the forearm axis (degrees): the palm/bar angle checks allow ≤ 15°. */
const TURN_FIRST = 8;

/**
 * The arm rotates φ (radians) about the line joining the shoulder and wrist joints; the hand stays fixed in the world. The elbow moves,
 * the palm direction and grip point do not change; part of the forearm rotation goes into shoulder internal/external rotation.
 */
function swivel(pose, F, s, phi) {
  const ax = F.pos[`hand_${s}`].clone().sub(F.pos[`upperarm_${s}`]).normalize();
  const up = new THREE.Quaternion().setFromAxisAngle(ax, phi).multiply(F.quat[`upperarm_${s}`]);
  const joints = { ...pose.joints };
  joints[`upperarm_${s}`] = euler(F.quat[`clavicle_${s}`].clone().invert().multiply(up));
  const fore = up.multiply(quat(pose.joints[`forearm_${s}`]));
  joints[`hand_${s}`] = euler(fore.invert().multiply(F.quat[`hand_${s}`]));
  return { ...pose, joints };
}

/**
 * The hand turns about the forearm axis (elbow→wrist) to bring forearm rotation at most maxDeg closer to goal; wrist flexion and deviation
 * do not change. (The wrist→grip point axis would keep the grip point fixed, but with a bent wrist, e.g. bar on the back in a squat, it breaks the wrist.)
 */
function turnHand(pose, s, goal, maxDeg = Infinity) {
  const F = fk(pose);
  const D2R = Math.PI / 180;
  const f = F.pos[`hand_${s}`].clone().sub(F.pos[`forearm_${s}`]).normalize();
  const turn = (a) => new THREE.Quaternion().setFromAxisAngle(f, a).multiply(F.quat[`hand_${s}`]);
  // k: rotation measured for a 1° hand turn (≈ ±1, signed by direction).
  const r = forearmRotation(F, s), k = forearmRotation(F, s, turn(D2R)) - r;
  if (Math.abs(k) < 1e-3) return pose;
  const deg = Math.max(-maxDeg, Math.min(maxDeg, goal - r));
  const out = { ...pose, joints: { ...pose.joints } };
  setHandWorld(out, F, s, turn((deg / k) * D2R));
  return out;
}

/** Brings forearm rotation toward goal by swivelling the elbow about the shoulder–wrist line (hand fixed); the elbow moves at most ELBOW_SHIFT. */
function swivelToward(pose, s, goal) {
  const F = fk(pose);
  const D2R = Math.PI / 180;
  const r0 = forearmRotation(F, s);
  // The elbow's distance from the shoulder–wrist line limits the swivel angle (in a straight arm the elbow turns in place).
  const sh = F.pos[`upperarm_${s}`], ax = F.pos[`hand_${s}`].clone().sub(sh).normalize();
  const off = F.pos[`forearm_${s}`].clone().sub(sh);
  const de = off.addScaledVector(ax, -off.dot(ax)).length();
  const maxPhi = Math.min(SWIVEL_MAX * D2R, de > 1e-4 ? 2 * Math.asin(Math.min(1, ELBOW_SHIFT / (2 * de))) : Infinity);
  // Forearm rotation of the swivelled arm without forward kinematics: upper arm and forearm rotate by R in the world, the hand stays.
  const R = new THREE.Quaternion(), turned = { quat: { ...F.quat } };
  const rAt = (phi) => {
    R.setFromAxisAngle(ax, phi);
    turned.quat[`upperarm_${s}`] = R.clone().multiply(F.quat[`upperarm_${s}`]);
    turned.quat[`forearm_${s}`] = R.clone().multiply(F.quat[`forearm_${s}`]);
    return forearmRotation(turned, s);
  };
  // Secant method: swivel angle → forearm rotation (~1°/° in a straight arm, less in a bent arm).
  let best = { phi: 0, r: r0 }, phi = 0, r = r0;
  let slope = (rAt(D2R) - r0) / D2R;
  for (let i = 0; i < 6 && Math.abs(slope) > 0.05 / D2R; i++) {
    const next = Math.min(maxPhi, Math.max(-maxPhi, phi + (goal - r) / slope));
    if (Math.abs(next - phi) < 1e-5) break;
    const rn = rAt(next);
    if (Math.abs(rn - goal) < Math.abs(best.r - goal)) best = { phi: next, r: rn };
    slope = Math.abs(rn - r) > 1e-6 ? (rn - r) / (next - phi) : slope;
    phi = next; r = rn;
    if (Math.abs(rn - goal) < 0.25) break;
  }
  return best.phi ? swivel(pose, F, s, best.phi) : pose;
}

/**
 * Pulls forearm rotation into the anatomical range (anatomy.js FOREARM_ROM: ±90° from neutral). Patterns and hand placement set the palm direction
 * (thumb along the bar, palm flat on the floor, palm direction with a dumbbell) without looking at the elbow; all the rotation fell on the hand joint
 * (34 exercises in the catalog were 1–21° beyond the limit). Order: (1) the hand turns at most TURN_FIRST about the forearm axis (the palm direction changes by that much;
 * the bar lies slightly diagonally in the palm, the forearm stays upright in a press); (2) if the arm is straight (elbow < SWIVEL_ELBOW) or the hand is on the floor, the remaining excess
 * goes to the shoulder: the elbow swivels about the shoulder–wrist line (hand fixed, elbow moves at most ELBOW_SHIFT); (3) the hand closes what still remains.
 * A hand flat on the floor only gets (2). A pose within range is not touched. Runs inside the arm solver (handFitter → rigid.js) and after cable
 * alignment.
 * @param {import('./pose.js').Pose} pose @param {{ L?: boolean, R?: boolean }} [fixed] sides whose hand cannot turn (hand on the floor)
 */
export function limitForearm(pose, fixed = {}) {
  let out = pose;
  const [lo, hi] = FOREARM_ROM;
  for (const s of ['L', 'R']) {
    const r0 = forearmRotationOf(out, s);
    // Small margin on top: a resting arm stays exactly in the bind pose (0); measurement noise (~1e-4°) must not move the hand.
    if (r0 >= lo && r0 <= hi + 0.01) continue;
    const goal = r0 > hi ? hi - ROT_MARGIN : lo + ROT_MARGIN;
    const outside = () => excessOf(forearmRotationOf(out, s)) > 0;
    if (!fixed[s]) out = turnHand(out, s, goal, TURN_FIRST);
    // In a bent arm, swivelling the elbow spoils the movement's form (forearm verticality in a press, elbow angle in a push-up); there the hand takes the rotation.
    // A hand on the floor has no other way.
    if (outside() && (fixed[s] || elbowFlex(fk(out), s) < SWIVEL_ELBOW)) out = swivelToward(out, s, goal);
    if (!fixed[s] && outside()) out = turnHand(out, s, goal);
  }
  return out;
}

const DOWN = new THREE.Vector3(0, -1, 0);
/** Hanging arm: upper arm and forearm at most this far from vertical (degrees). */
const HANG_DEG = 30;
/**
 * Is the arm hanging at the side: upper arm and forearm ≤ HANG_DEG from vertical, hand within 30 cm of the same side's thigh and beside it (in the thigh's
 * frame sideways distance ≥ forward distance: hands resting on the knees, floor or bench do not count).
 */
export function hangsBeside(F, s) {
  const sh = F.pos[`upperarm_${s}`], el = F.pos[`forearm_${s}`], wr = F.pos[`hand_${s}`];
  const lim = HANG_DEG * (Math.PI / 180);
  if (_v.subVectors(el, sh).angleTo(DOWN) > lim || _v.subVectors(wr, el).angleTo(DOWN) > lim) return false;
  const a = F.pos[`thigh_${s}`], ab = new THREE.Vector3().subVectors(F.pos[`shin_${s}`], a);
  const t = THREE.MathUtils.clamp(_v.subVectors(wr, a).dot(ab) / ab.lengthSq(), 0, 1);
  const off = new THREE.Vector3().subVectors(wr, a.clone().addScaledVector(ab, t));
  if (off.length() > 0.3) return false;
  off.applyQuaternion(F.quat[`thigh_${s}`].clone().invert());
  return (s === 'L' ? off.x : -off.x) >= Math.abs(off.z);
}
/** Single-hand loads carried with a hanging arm: neutral grip (palm toward the thigh). */
const SIDE_LOADS = new Set(['dumbbell', 'plate', 'kettlebell']);

/** Radius of the dumbbell head (hex plate), by mass (m; props.js draws it). */
export const dumbbellRadius = (kg = 12) => Math.min(0.1, 0.04 + 0.0058 * Math.sqrt(kg));
/**
 * Plate pinched with one hand (450 mm, 50 mm): top edge in the palm (finger base level, `depth` below the wrist), fingers flat on the outer
 * face, thumb on the inner face. The plate's outer face is inside the palm: its center is `in` inward from the wrist in the palm direction.
 */
export const PINCH_PLATE = { r: 0.225, t: 0.05, in: 0.04, depth: 0.08 };
/**
 * Plate held with two hands (russian twist): 10 kg iron plate (Ø 32 cm). Gripped at its two side edges: grip points on the edge,
 * palms facing each other (the plate center). A 45 cm plate used to be held at the middle of its front face (visual review russian_twist #1).
 */
export const RIM_PLATE = { r: 0.16, t: 0.035 };
/** While pinching, fingers almost straight (on the plate face), wrist straight. */
const PINCH_CURL = -10;
/**
 * A one-hand pinched plate hangs vertically under gravity: its face is parallel to the palm but vertical (normal = horizontal component of the palm direction), its center
 * directly below the pinched edge. The plate used to take the hand's rotation as is: with wrist extension and arm angle it leaned 55°,
 * its center 17 cm out in the finger direction (visual review plate_pinch #1, #2).
 * @param {THREE.Vector3} hand wrist (hand joint) world position @param {THREE.Quaternion} hq world rotation of the hand
 * @param {THREE.Vector3} pos output: plate center @param {THREE.Quaternion} q output: plate rotation (local z = normal)
 */
export function pinchedPlate(hand, hq, pos, q) {
  const n = new THREE.Vector3().copy(Z).applyQuaternion(hq).setY(0);
  if (n.lengthSq() < 1e-6) n.set(1, 0, 0).applyQuaternion(hq).setY(0).cross(Y);
  n.normalize();
  const rim = new THREE.Vector3(0, -1, 0).applyQuaternion(hq).multiplyScalar(PINCH_PLATE.depth).add(hand).addScaledVector(n, PINCH_PLATE.in);
  pos.copy(rim).setY(rim.y - PINCH_PLATE.r);
  q.setFromRotationMatrix(_m.makeBasis(new THREE.Vector3().crossVectors(Y, n), Y, n));
  return pos;
}

/**
 * Gap between the load and the thigh surface (m): in reality the arm hangs vertically and the load almost touches the thigh. The cross-section model deviates
 * ±1.5 cm from the real muscle surface (buttock flesh when the hip is back); a 2.5 cm target gives 0.9–3.1 cm in practice (tests/side-load.test.js).
 */
const THIGH_CLEAR = 0.025;
/**
 * Leg cross section, an ellipse around the bone line (m; from the model's muscle surface, bind pose). side: lateral half width, ~9 cm
 * in the upper half of the hip–knee line (iliotibial band), down to 5.6 cm toward the knee; 8.5 cm above the hip joint (greater trochanter);
 * shin 6 cm. depth: front-back half thickness; front: the section's center is this far in front of the bone line.
 */
function legSection(seg, t) {
  if (seg === 'shin') return { side: 0.06, depth: 0.06, front: 0 };
  const side = t < 0 ? 0.085 : t < 0.5 ? 0.09 : 0.09 - (0.09 - 0.056) * ((t - 0.5) / 0.5);
  return { side, depth: 0.1, front: 0.01 };
}
/** Sample points (world) from the face of the load toward the thigh. */
function loadInner(F, s, spec, out = []) {
  const sg = s === 'L' ? 1 : -1;
  const medial = new THREE.Vector3(-sg, 0, 0).applyQuaternion(F.quat.pelvis);
  if (spec.type === 'plate') {
    const c = new THREE.Vector3(), q = new THREE.Quaternion();
    pinchedPlate(F.pos[`hand_${s}`], F.quat[`hand_${s}`], c, q);
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(q), u = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    if (n.dot(medial) < 0) n.negate();
    const r = PINCH_PLATE.r * 0.9;
    for (const [a, b] of [[0, 0], [0, 1], [0, -1], [1, 0], [-1, 0], [0.6, 0.6], [-0.6, 0.6], [0.6, -0.6], [-0.6, -0.6]]) {
      out.push(c.clone().addScaledVector(n, PINCH_PLATE.t / 2).addScaledVector(u, a * r).addScaledVector(Y, b * r));
    }
    return out;
  }
  const g = gripPoint(F, s, new THREE.Vector3());
  if (spec.type === 'kettlebell') { out.push(g.addScaledVector(Y, -0.19).addScaledVector(medial, 0.1)); return out; }
  const ax = thumbAxis(F, s, new THREE.Vector3()).normalize();
  const m = medial.clone().addScaledVector(ax, -medial.dot(ax)).normalize();
  const R = dumbbellRadius(spec.kg);
  // On a dumbbell loaded at one end (spec.end) only the head on the thumb side (right hand thumb -x).
  const thumb = s === 'L' ? 1 : -1;
  for (const a of [-0.15, -0.115, -0.08, 0.08, 0.115, 0.15]) if (!spec.end || Math.sign(a) === thumb) out.push(g.clone().addScaledVector(ax, a).addScaledVector(m, R));
  return out;
}
/**
 * Lateral gap of the load points (world) to the leg surface on the same side (m; negative: inside the leg), in the pelvis frame. The leg is the
 * legSection ellipse around the bone line: if a point is in front of or behind the section, that part does not bound it.
 */
function legGap(F, s, pts) {
  const sg = s === 'L' ? 1 : -1;
  const inv = F.quat.pelvis.clone().invert(), o = F.pos.pelvis;
  const loc = (v) => v.clone().sub(o).applyQuaternion(inv);
  const segs = [['thigh', loc(F.pos[`thigh_${s}`]), loc(F.pos[`shin_${s}`])], ['shin', loc(F.pos[`shin_${s}`]), loc(F.pos[`foot_${s}`])]];
  let gap = Infinity;
  for (const w of pts) {
    const p = loc(w);
    for (const [seg, a, b] of segs) {
      const dy = b.y - a.y, dz = b.z - a.z, L2 = dy * dy + dz * dz;
      if (L2 < 1e-9) continue;
      // Points outside the part's length (above the knee for the shin, above the trochanter for the thigh) ignore that part.
      const t = ((p.y - a.y) * dy + (p.z - a.z) * dz) / L2;
      if (t < (seg === 'thigh' ? -0.25 : 0) || t > 1) continue;
      // Forward distance in the section: perpendicular to the part, in the sagittal plane (+z on a vertical part, +y on a part raised forward).
      const L = Math.sqrt(L2), c = legSection(seg, t);
      const fwd = ((p.y - a.y - dy * t) * dz - (p.z - a.z - dz * t) * dy) / L - c.front;
      if (Math.abs(fwd) >= c.depth) continue;
      gap = Math.min(gap, sg * (p.x - (a.x + (b.x - a.x) * t)) - c.side * Math.sqrt(1 - (fwd / c.depth) ** 2));
    }
  }
  return gap;
}
/**
 * Hand on the hip: palm in (on top of the hip bone), fingers along the forearm direction but lying on the waist surface (the forearm's inward component is dropped:
 * the wrist extends back, no sideways deviation), slightly curled. Only the palm direction used to be turned about the forearm axis: the fingers pointed in-down,
 * toward the groin, their tips inside the pelvis.
 */
function handOnHip(pose, s) {
  const F = fk(pose), sg = s === 'L' ? 1 : -1;
  const n = new THREE.Vector3(-sg, 0, 0).applyQuaternion(F.quat.pelvis);
  const f = F.pos[`hand_${s}`].clone().sub(F.pos[`forearm_${s}`]).normalize();
  f.addScaledVector(n, -f.dot(n)).normalize();
  const z = n.addScaledVector(f, -n.dot(f)).normalize(), y = f.clone().negate(), x = new THREE.Vector3().crossVectors(y, z);
  setHandWorld(pose, F, s, new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(x, y, z)));
  pose.joints[`fingers_${s}`] = [-15, 0, 0];
}
/** Target sink of the hand on the hip into the hull (m): the palm touches the skin (the hull takes the outermost vertex, so it measures ~0.5 cm extra). */
const WAIST_TOUCH = 0.005;
/**
 * Hands on hips: the arm opens and closes at the shoulder (abductArm), the hand and finger hull goes into the pelvis / waist / chest hull (envelope.js) only
 * enough to touch. The pattern's fixed palm target used to be written for the waist and the fingers were 7–11 cm inside the pelvis (side plank,
 * lateral hip lift, copenhagen, banded side walk; collision scan 2026-12-18). Rule test body-clearance.test.js.
 * @param {import('./pose.js').Pose} pose @param {'L'|'R'} s
 */
function restOnWaist(pose, s) {
  const D2R = Math.PI / 180, hand = `hand_${s}`;
  // The arm opens sideways: sink decreases with angle, bisection within ±30° (if the hand does not touch the waist it closes in).
  const touch = (p) => {
    const depth = (phi) => { const F = fk(abductArm(p, s, phi)); return envelopeDeepest(F, handPoints(F, s), WAIST); };
    let lo = -30 * D2R, hi = 30 * D2R;
    if (depth(hi) > WAIST_TOUCH || depth(lo) < WAIST_TOUCH) return null;
    for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (depth(m) > WAIST_TOUCH) lo = m; else hi = m; }
    return abductArm(p, s, hi);
  };
  // The palm also rests on the waist as the wrist extends back: the angle at which fingers and palm touch together (where the palm stays closest to the hull).
  let best = null;
  for (const ext of [0, 10, 20, 30]) {
    const t = touch({ ...pose, joints: { ...pose.joints, [hand]: euler(quat(pose.joints[hand] ?? [0, 0, 0]).multiply(quat([ext, 0, 0]))) } });
    if (!t) continue;
    const F = fk(t), palm = envelopeDeepest(F, hullPoints(F, hand, HAND_HULL), WAIST);
    if (!best || palm > best.palm + 0.002) best = { pose: t, palm };
  }
  return best ? best.pose : pose;
}
/** Hulls the hand on the hip may touch: torso and thighs (when the hip flexes the fingers come down onto the front of the thigh). */
const WAIST = ['pelvis', 'spine', 'chest', 'thigh_L', 'thigh_R'];
/** Rotates the arm at the shoulder by φ (radians; + abducts) about the pelvis's front axis; elbow and hand angles do not change. */
function abductArm(pose, s, phi) {
  const F = fk(pose);
  const ax = new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat.pelvis);
  const up = new THREE.Quaternion().setFromAxisAngle(ax, (s === 'L' ? 1 : -1) * phi).multiply(F.quat[`upperarm_${s}`]);
  return { ...pose, joints: { ...pose.joints, [`upperarm_${s}`]: euler(F.quat[`clavicle_${s}`].clone().invert().multiply(up)) } };
}
/**
 * A single-hand load on a hanging arm is right beside the thigh: the arm opens and closes at the shoulder (same angle over the movement), so the load's inner face
 * stays THIGH_CLEAR from the leg surface at its closest moment in the keys. The arm used to hang in the pattern's fixed 'at the side' direction (~15° open
 * from the shoulder): the dumbbell was 5–12 cm from the thigh, the plate 13 cm (visual review dumbbell_shrug #1, suitcase_carry #1).
 * @returns {Record<'L'|'R', number>} arm angle correction (radians); empty if no load hangs at the side
 */
function thighHug(poses, holds, hanging) {
  const out = {};
  for (const s of ['L', 'R']) {
    const p = holds[s];
    if (!p || p.attach !== `hand_${s}` || !SIDE_LOADS.has(p.type) || !hanging[s]) continue;
    const sg = s === 'L' ? 1 : -1;
    const sets = poses.map((pose) => { const F = fk(pose); return { F, pts: loadInner(F, s, p) }; });
    const gapAt = (phi) => {
      let g = Infinity;
      for (const { F, pts } of sets) {
        const S = F.pos[`upperarm_${s}`];
        const R = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat.pelvis), sg * phi);
        g = Math.min(g, legGap(F, s, pts.map((w) => w.clone().sub(S).applyQuaternion(R).add(S))));
      }
      return g;
    };
    if (!Number.isFinite(gapAt(0))) continue;
    // The gap increases with φ: bisection, ±20°.
    let lo = -20 * (Math.PI / 180), hi = 20 * (Math.PI / 180);
    if (gapAt(lo) >= THIGH_CLEAR) { out[s] = lo; continue; }
    if (gapAt(hi) <= THIGH_CLEAR) { out[s] = hi; continue; }
    for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (gapAt(mid) < THIGH_CLEAR) lo = mid; else hi = mid; }
    out[s] = (lo + hi) / 2;
  }
  return out;
}

/** Arm across the chest: hand on the other side of the midline (or on it), in front of the chest joint and within 35 cm of it. */
function crossedOnChest(F, s) {
  const l = _v.subVectors(F.pos[`hand_${s}`], F.pos.chest).applyQuaternion(_q.copy(F.quat.chest).invert());
  return (s === 'L' ? l.x : -l.x) < 0.02 && l.z > 0 && l.length() < 0.35;
}
/** Palm turns toward the body's midline (inward in the pelvis frame): on a hanging arm the palm faces the thigh (forearm neutral). */
function palmToThigh(pose, s) {
  const medial = new THREE.Vector3(s === 'L' ? -1 : 1, 0, 0).applyQuaternion(fk(pose).quat.pelvis);
  orientPalm(pose, s, medial.toArray(), 'world');
}

/** Handle in one hand (dumbbell, cable handle): the hand keeps its own posture, the wrist extends slightly, the fingers wrap. */
function gripOwn(pose, side, curl = GRIP_CURL, ext = GRIP_EXTENSION) {
  pose.joints[`hand_${side}`] = euler(quat(pose.joints[`hand_${side}`]).multiply(quat([ext, 0, 0])));
  pose.joints[`fingers_${side}`] = [curl, 0, 0];
}

/**
 * A function that adds the hand postures to a single pose of the movement (same for keys and in-between poses).
 * Also adjusts the equipment definitions (with a bar, the cable attaches to the middle of the bar).
 * @param {import('./patterns.js').Motion} motion
 * @param {string} id
 * @returns {(k: import('./pose.js').Pose) => import('./pose.js').Pose}
 */
export function handFitter(motion, id) {
  const props = motion.props;
  const under = UNDERHAND.has(id);
  // A single cable handle in two hands (woodchopper, pallof): like a bar, thumb axes along the handle.
  const bar = props.find((p) => p.attach === 'hands' && (BARS.has(p.type) || (p.type === 'cable' && p.grip === 'single')));
  const holds = { L: null, R: null };
  // Machine arm handle: vertical in the pec deck (neutral grip, thumb up), horizontal in presses (side axis).
  const machine = props.find((p) => p.type === 'machine');
  const thumb = LEVER_THUMB[machine?.kind];
  // On machines where the hands are free the palms hold the side handles.
  if (machine?.sideHandles) holds.L = holds.R = machine;
  // Bar on the back: both hands sit on the bar from above.
  const backBar = props.find((p) => p.type === 'barbell' && p.attach === 'back');
  if (backBar) holds.L = holds.R = backBar;
  for (const p of props) {
    if (p.attach === 'hands' || p.attach === 'dip') holds.L = holds.R = holds.L ?? p;
    else if (p.attach === 'hand_L' || p.attach === 'hand_R') holds[p.attach.slice(-1)] ??= p;
  }
  // With a bar the cable attaches to the middle of the bar; the cable has no handle of its own.
  if (bar && bar.type !== 'cable') for (const p of props) if (p.type === 'cable' && p.attach === 'hands') { p.grips = false; p.toBar = true; }
  const rope = props.find((p) => p.type === 'cable' && p.attach === 'hands' && p.grip === 'rope');
  // Hands whose arm hangs at the side in every key: if empty or carrying a single-hand load (the pattern gave no palm direction), the palm turns to the thigh.
  // The bind pose is the anatomical position (palm forward, full supination); a loosely hanging arm has a neutral forearm. The free hand used to stay in the bind
  // pose, so the resting arm in one-arm movements and the arms in lunge / tibialis raise / shrug hung palm forward.
  // With a single-hand load a hanging forearm is enough (the arm can hang under / in front of the torso: single-leg RDL, side bend, dumbbell
  // rows); the arm used to be required beside the thigh for a load too, leaving the palm facing forward / back (78–86°) in these.
  // With the arms crossed on the chest (the pattern's hands are empty, hand on the other side of the midline, in front of the chest) the palms rest on the chest.
  const hangF = motion.keys.map((k) => fk(k));
  const forearmHangs = (F, s) => _v.subVectors(F.pos[`hand_${s}`], F.pos[`forearm_${s}`]).angleTo(DOWN) <= HANG_DEG * (Math.PI / 180);
  const restPalm = {}, onChest = {};
  for (const s of ['L', 'R']) {
    const p = holds[s];
    const h = motion.hands && (motion.hands.L || motion.hands.R ? motion.hands[s] : motion.hands);
    const carried = p && p.attach === `hand_${s}` && SIDE_LOADS.has(p.type) && !motion.palmDir && !motion.thumbUp;
    restPalm[s] = !h && !motion.plantHands && (p ? carried && hangF.every((F) => forearmHangs(F, s)) : hangF.every((F) => hangsBeside(F, s)));
    onChest[s] = !h && !p && !motion.plantHands && hangF.every((F) => crossedOnChest(F, s));
  }
  const hanging = { L: hangF.every((F) => hangsBeside(F, 'L')), R: hangF.every((F) => hangsBeside(F, 'R')) };
  const fitPose = (k, ki = 0) => {
    const pose = { ...k, joints: { ...k.joints } };
    // Two palms side by side on a short handle (single cable handle, kettlebell handle: hand spacing ~9 cm, rigid.js): handle direction from the line through the wrists.
    if (bar) gripBar(pose, under, bar.type === 'cable' || bar.type === 'kettlebell');
    const dip = holds.L?.attach === 'dip';
    if (dip) gripDip(pose);
    for (const s of ['L', 'R']) {
      const p = holds[s];
      if ((bar && p === bar) || dip) continue;
      if (p === backBar) { onBackBar(pose, s); continue; }
      if (p) {
        const cup = (p.type === 'dumbbell' || p.type === 'plate') && p.attach === 'hands';
        const rim = p.type === 'plate' && p.attach === 'hands';
        // motion.wristExtension: if the pattern wants a straight wrist (lateral / front raise: palm fully to the floor) it replaces the grip extension.
        // A plate is pinched in one hand: fingers straight, wrist straight (PINCH_PLATE).
        const pinch = p.type === 'plate' && p.attach === `hand_${s}`;
        // In the hand gripper the finger curl is the pattern's (the handle closes with the fingers): not overwritten.
        const own = p.type === 'gripper' ? pose.joints[`fingers_${s}`]?.[0] ?? GRIP_CURL : null;
        gripOwn(pose, s, own ?? (cup ? CUP_CURL : pinch ? PINCH_CURL : GRIP_CURL), pinch ? 0 : motion.wristExtension ?? GRIP_EXTENSION);
        // Dumbbell presses: palm direction per the pattern's definition (pronation: forward / toward the feet; rotating in the Arnold).
        // A single-hand cable handle (lateral raise) follows the same definition; the handle is then turned perpendicular to the cable (cableAligner).
        if (motion.palmDir && (p.type === 'dumbbell' || (p.type === 'cable' && p.attach !== 'hands'))) orientPalm(pose, s, motion.palmDir[ki % motion.palmDir.length]);
        if (thumb && p.type === 'machine') alignThumb(pose, s, thumb[s === 'L' ? 0 : 1]);
        // Plate by the edges: palms face each other (inward in the chest frame).
        if (rim) orientPalm(pose, s, [-1, 0, 0]);
        // motion.thumbUp (rotator cuff): neutral grip, thumb always up; forearm rotation stays constant over the movement.
        if (motion.thumbUp && p.attach !== 'hands') alignThumb(pose, s, s === 'L' ? Y : NEG_Y);

      }
    }
    for (const s of ['L', 'R']) if (restPalm[s]) palmToThigh(pose, s);
    for (const s of ['L', 'R']) if (onChest[s]) orientPalm(pose, s, [0, 0, -1]);
    // The rope leaves the fist on the thumb side toward the knot.
    if (rope) Object.assign(pose.joints, ropeHold(pose, rope.anchor).joints);
    // motion.hands: posture of the free hands (the pattern's form definition). shape: 'fist' | 'on_hips' (palm on the hip);
    // palm: palm direction in the chest frame (x: outward + on the left hand, mirrored on the right).
    // { L: {...}, R: {...} } for different hands side by side; frame: 'world' → palm is a world direction (not mirrored).
    if (motion.hands) for (const s of ['L', 'R']) {
      const h = motion.hands.L || motion.hands.R ? motion.hands[s] : motion.hands;
      if (holds[s] || !h) continue;
      const { shape, palm, frame } = h;
      if (palm) orientPalm(pose, s, palm, frame);
      if (shape === 'fist') pose.joints[`fingers_${s}`] = [FIST_CURL, 0, 0];
      else if (shape === 'on_hips') { handOnHip(pose, s); Object.assign(pose.joints, restOnWaist(pose, s).joints); }
      else if (shape === 'flat') {
        // Palm flat on the floor (like flatten): fingers in the palm plane, thumb side up by FLAT_ROLL (the fingers used to stay loosely
        // curled: in the side plank the fingertips were 2–3 cm inside the mat).
        const Fh = fk(pose);
        setHandWorld(pose, Fh, s, Fh.quat[`hand_${s}`].clone().multiply(quat([0, s === 'L' ? FLAT_ROLL : -FLAT_ROLL, 0])));
        pose.joints[`fingers_${s}`] = [FLAT_FINGERS, 0, 0];
      }
    }
    // motion.wristStraight: no sideways wrist deviation (true: both hands, or sides such as ['R']; hand gripper, finger band).
    const straight = motion.wristStraight === true ? ['L', 'R'] : motion.wristStraight ?? [];
    for (const s of straight) straightWrist(pose, s);
    const F = fk(pose);
    // Only a hand on the floor: wrist near the floor (HAND_FLOOR) and forearm pointing down (not hands lying beside the head).
    const down = (s) => F.pos[`hand_${s}`].y - F.pos[`forearm_${s}`].y < -0.5 * F.pos[`hand_${s}`].distanceTo(F.pos[`forearm_${s}`]);
    // motion.plantHands (push-up): hands on the floor in every pose; no condition (the arm solver got stuck on a discontinuous hand posture in in-between poses).
    // motion.handTurnIn: fingers of a palm on the floor turned in (degrees; so the forearm does not over-pronate in the close-grip push-up).
    // motion.handRoll: maximum tilt of a palm on the floor (degrees, default FLAT_ROLL; 0 in the push-up, see push.js).
    const flat = {};
    for (const s of ['L', 'R']) if (!holds[s] && (motion.plantHands || (F.pos[`hand_${s}`].y < HAND_FLOOR && down(s)))) { flatten(pose, F, s, motion.handTurnIn ?? 0, motion.handRoll ?? FLAT_ROLL); flat[s] = true; }
    // Forearm rotation within the anatomical range: part of it goes to the shoulder (a hand flat on the floor stays put).
    return limitForearm(pose, flat);
  };
  // Single-hand load on a hanging arm beside the thigh: the arm rotates as a whole at the shoulder (forearm rotation unchanged).
  const hug = thighHug(motion.keys.map((k, i) => fitPose(k, i)), holds, hanging);
  if (!Object.keys(hug).length) return fitPose;
  return (k, ki = 0) => {
    let pose = fitPose(k, ki);
    for (const s of ['L', 'R']) if (hug[s]) pose = abductArm(pose, s, hug[s]);
    return pose;
  };
}

/**
 * Adds hand postures to a movement's key poses (the poses are copied).
 * @param {import('./patterns.js').Motion} motion
 * @param {string} id
 */
export function fitHands(motion, id) {
  const fit = handFitter(motion, id);
  return { ...motion, keys: motion.keys.map((k, i) => fit(k, i)) };
}
