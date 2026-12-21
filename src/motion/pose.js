// Pose: local Euler angles (degrees) per joint. In bind pose (standing) every joint's
// axes match the world axes: +x the body's left, +y up, +z front.
import * as THREE from 'three';

/** Joints in the same order as the model's skeleton (tools/lib/rig.mjs JOINTS). */
export const JOINT_NAMES = [
  'pelvis', 'spine', 'chest', 'neck', 'head',
  'clavicle_L', 'upperarm_L', 'forearm_L', 'hand_L', 'fingers_L',
  'clavicle_R', 'upperarm_R', 'forearm_R', 'hand_R', 'fingers_R',
  'thigh_L', 'shin_L', 'foot_L',
  'thigh_R', 'shin_R', 'foot_R',
];

/** First the bone's own axis (y, twist), then sideways (z), last fore-aft (x). */
export const EULER_ORDER = 'XZY';

/**
 * @typedef {[number, number, number]} Vec3
 * @typedef {{ root: { pos: Vec3, rot: Vec3 }, joints: Record<string, Vec3>, plant?: 'feet'|null }} Pose
 */

/** Standing pose. plant: 'feet' → feet stay on the floor, the torso comes down accordingly. */
export const BIND = Object.freeze({ root: Object.freeze({ pos: [0, 0, 0], rot: [0, 0, 0] }), joints: Object.freeze({}), plant: 'feet' });

export const ease = (t) => t * t * (3 - 2 * t);

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
const _e = new THREE.Euler(0, 0, 0, EULER_ORDER);

/** Degree Euler → quaternion. */
export function quat(e, out = new THREE.Quaternion()) {
  _e.set((e?.[0] ?? 0) * D2R, (e?.[1] ?? 0) * D2R, (e?.[2] ?? 0) * D2R, EULER_ORDER);
  return out.setFromEuler(_e);
}
/** Quaternion → degree Euler. */
export function euler(q) {
  _e.setFromQuaternion(q, EULER_ORDER);
  return [_e.x * R2D, _e.y * R2D, _e.z * R2D];
}

const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
function slerpEuler(a, b, t) {
  quat(a, _qa);
  quat(b, _qb);
  return euler(_qa.slerp(_qb, t));
}

/**
 * Blend between two poses (joints spherical, position linear). Missing joint = 0.
 * @param {Pose} a @param {Pose} b @param {number} t 0..1
 * @returns {Pose}
 */
export function lerpPose(a, b, t) {
  const joints = {};
  for (const j of JOINT_NAMES) {
    const ja = a.joints[j], jb = b.joints[j];
    if (!ja && !jb) continue;
    joints[j] = slerpEuler(ja, jb, t);
  }
  return {
    root: {
      pos: a.root.pos.map((v, i) => v + (b.root.pos[i] - v) * t),
      rot: slerpEuler(a.root.rot, b.root.rot, t),
    },
    joints,
    plant: (t < 0.5 ? a.plant : b.plant) ?? null,
  };
}

/**
 * Key poses in the loop are equally spaced: n keys, key i at phase i/n; wraps from the last to the first.
 * @param {Pose[] & { dense?: Pose[] }} keys @param {number} phase 0..1
 */
export function samplePose(keys, phase) {
  // keys.dense: pre-solved dense keys for constrained (rigid bar / machine arm) movements; linear interpolation between them
  // (instead of re-solving the arms in in-between poses; see rigid.js). Their count differs from the pattern's own keys.
  const dense = keys.dense;
  if (dense) {
    const m = dense.length;
    const u = (((phase % 1) + 1) % 1) * m;
    const i = Math.floor(u);
    return lerpPose(dense[i], dense[(i + 1) % m], u - i);
  }
  const n = keys.length;
  // Path keys (glide): k0 … kN is the way there, kN-1 … k1 the way back (n = 2N). A half rep is one smooth transition: linear between keys,
  // slowing at the ends. If each key interval were eased separately, the movement would stop and restart at every in-between key placed to follow
  // a fixed path in joint space (foot / pelvis travelling straight on a sled).
  if (keys[0]?.glide && n >= 2) {
    const p = ((phase % 1) + 1) % 1;
    const x = (n / 2) * ease(p < 0.5 ? 2 * p : 2 - 2 * p);
    const u = p < 0.5 ? x : n - x;
    const i = Math.min(Math.floor(u), n - 1);
    return lerpPose(keys[i % n], keys[(i + 1) % n], u - i);
  }
  const s = (((phase % 1) + 1) % 1) * n;
  const i = Math.floor(s);
  // Rotating loop (spin): keys are equally spaced samples of one turn, linear between them; rotation continues at constant speed without stopping on keys
  // (jump rope: rope and wrists).
  return lerpPose(keys[i], keys[(i + 1) % n], keys[0]?.spin ? s - i : ease(s - i));
}

// ---- Joint angles from limb directions ----

const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]).normalize();

/**
 * World rotation that makes the bone's down axis point along u and its bend plane face w.
 * bendSign: +1 → the bent lower segment goes to local +z (elbow), -1 → to local -z (knee).
 */
function aimRotation(u, w, bendSign) {
  const y = u.clone().negate();
  const z = w.clone().multiplyScalar(bendSign);
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

/** Component of c perpendicular to u (unit), or null. */
function perp(u, c) {
  if (!c) return null;
  const p = c.clone().addScaledVector(u, -c.dot(u));
  return p.lengthSq() > 1e-8 ? p.normalize() : null;
}

/**
 * Bend plane: component of the lower segment perpendicular to the upper one. When the limb is nearly straight this direction is
 * noise (e.g. leg 5° abducted → knee bends sideways, thigh rotates 90° about its own axis);
 * then the expected bend direction (hint) is used, with a smooth transition between.
 */
function bendPlane(u, f, hint, bendDeg) {
  const pf = perp(u, f), ph = perp(u, hint);
  const s = THREE.MathUtils.smoothstep(bendDeg, 4, 24);
  let w = null;
  if (pf && ph) {
    w = pf.clone().multiplyScalar(s).addScaledVector(ph, 1 - s);
    if (w.lengthSq() < 1e-6) w = s >= 0.5 ? pf : ph;
  } else w = pf ?? ph;
  for (const c of [w, perp(u, new THREE.Vector3(1, 0, 0)), perp(u, new THREE.Vector3(0, 0, 1))]) if (c && c.lengthSq() > 1e-8) return c.normalize();
  throw new Error('perpendicular axis not found');
}

/**
 * When no bend direction is given: the direction perpendicular to the upper segment in the torso's sagittal plane (backward with the thigh down,
 * downward with the hip flexed 90°; forward with the arm down, upward with the shoulder flexed 90°). A fixed world direction made the limb
 * rotate 180° about its own axis when it coincided with the upper segment (straight leg horizontal, knees extending).
 * If the upper segment points sideways (perpendicular to the sagittal plane) the old fixed direction is used.
 * @param {number} bendSign +1 arm (lower segment forward/up), -1 leg (lower segment back/down)
 */
function sagittalHint(upperDir, frameQ, bendSign) {
  const u = v3(upperDir);
  const side = new THREE.Vector3(1, 0, 0).applyQuaternion(frameQ);
  const h = bendSign < 0 ? new THREE.Vector3().crossVectors(side, u) : new THREE.Vector3().crossVectors(u, side);
  if (h.length() < 0.35) return bendSign < 0 ? [0, 0, -1] : [0, 0, 1]; // abducted: old default
  return h.normalize().toArray();
}

/**
 * Two-segment limb (arm / leg): given the directions of the upper and lower segments, computes the joint angles.
 * @returns {{ upper: Vec3, lower: Vec3, lowerWorld: THREE.Quaternion }}
 */
function limb(parentWorld, upperDir, lowerDir, hintDir, bendSign) {
  const u = v3(upperDir);
  const f = v3(lowerDir);
  const bend = Math.acos(THREE.MathUtils.clamp(u.dot(f), -1, 1)) * R2D;
  const w = bendPlane(u, f, hintDir && v3(hintDir), bend);
  const world = aimRotation(u, w, bendSign);
  const local = parentWorld.clone().invert().multiply(world);
  const lower = [-bendSign * bend, 0, 0];
  return { upper: euler(local), lower, lowerWorld: world.clone().multiply(quat(lower)) };
}

/** Arm elevation where the rhythm starts (degrees, from arm down) and the maximum clavicle elevation. */
export const RHYTHM_START = 90, RHYTHM_MAX = 22;
/**
 * Clavicle elevation (degrees) when the arm points along `u` in the chest frame: ~1/4 of the elevation as the arm rises above horizontal,
 * at most 22° overhead. In reality the shoulder blade rotates ~60° up as the arm rises to 180°; the clavicle elevates ~30°.
 */
export function scapularRhythm(u) {
  const elev = Math.acos(THREE.MathUtils.clamp(-u.y, -1, 1)) * R2D;
  return Math.min(RHYTHM_MAX, Math.max(0, (elev - RHYTHM_START) * 0.25));
}

/**
 * Builds a pose from a readable spec.
 * @param {{
 *   root?: { pos?: Vec3, rot?: Vec3 },
 *   axial?: Partial<Record<'pelvis'|'spine'|'chest'|'neck'|'head'|'clavicle_L'|'clavicle_R', Vec3>>,
 *   arms?: Partial<Record<'L'|'R', { upper: Vec3, fore: Vec3, hint?: Vec3, frame?: 'chest'|'world'|'body' }>>,
 *   legs?: Partial<Record<'L'|'R', { thigh: Vec3, shin: Vec3, hint?: Vec3, frame?: 'world'|'body', footYaw?: number, foot?: Vec3, footLocal?: Vec3 }>>,
 *   joints?: Record<string, Vec3>,
 *   plant?: 'feet'|null,
 * }} spec
 *   Arm directions default to the chest frame (arms turn with the torso when it leans);
 *   leg directions to the world frame (relative to the floor). 'body': frame before the root rotation (relative to the body).
 * @returns {Pose}
 */
export function buildPose(spec = {}) {
  const joints = {};
  const axial = spec.axial ?? {};
  for (const [j, e] of Object.entries(axial)) joints[j] = [...e];
  // Includes the root rotation: in lying / hanging poses 'world' really means world.
  const qRoot = quat(spec.root?.rot);
  const qPelvis = qRoot.clone().multiply(quat(axial.pelvis));
  const qChest = qPelvis.clone().multiply(quat(axial.spine)).multiply(quat(axial.chest));
  const inFrame = (frame, d, chestQ) => (frame === 'world' ? d
    : frame === 'body' ? v3(d).applyQuaternion(qRoot).toArray()
    : v3(d).applyQuaternion(chestQ).toArray());

  for (const side of ['L', 'R']) {
    const arm = spec.arms?.[side];
    if (arm) {
      const f = arm.frame ?? 'chest';
      const upperDir = inFrame(f, arm.upper, qChest);
      // Scapulohumeral rhythm: as the arm rises overhead the shoulder girdle also elevates and rotates (unless the pattern set the clavicle itself).
      if (!axial[`clavicle_${side}`] && spec.rhythm !== false) {
        const k = scapularRhythm(v3(upperDir).applyQuaternion(qChest.clone().invert()));
        if (k) joints[`clavicle_${side}`] = [0, 0, side === 'L' ? k : -k];
      }
      const qClav = qChest.clone().multiply(quat(joints[`clavicle_${side}`] ?? axial[`clavicle_${side}`]));
      const r = limb(qClav, upperDir, inFrame(f, arm.fore, qChest), arm.hint ? inFrame(f, arm.hint, qChest) : sagittalHint(upperDir, qChest, 1), 1);
      joints[`upperarm_${side}`] = r.upper;
      joints[`forearm_${side}`] = r.lower;
    }
    const leg = spec.legs?.[side];
    if (leg) {
      const f = leg.frame ?? 'world';
      const thighDir = inFrame(f, leg.thigh);
      const r = limb(qPelvis, thighDir, inFrame(f, leg.shin), leg.hint ? inFrame(f, leg.hint) : sagittalHint(thighDir, qPelvis, -1), -1);
      joints[`thigh_${side}`] = r.upper;
      joints[`shin_${side}`] = r.lower;
      if (leg.footLocal) {
        joints[`foot_${side}`] = [...leg.footLocal];
      } else {
        // Sole parallel to the floor, toes turned footYaw degrees out (foot: another direction in the world frame).
        const yaw = (leg.footYaw ?? 0) * (side === 'L' ? 1 : -1);
        const target = leg.foot ? quat(leg.foot) : quat([0, yaw, 0]);
        if (f === 'body') target.premultiply(qRoot);
        joints[`foot_${side}`] = euler(r.lowerWorld.clone().invert().multiply(target));
      }
    }
  }
  Object.assign(joints, spec.joints ?? {});
  return {
    root: { pos: [...(spec.root?.pos ?? [0, 0, 0])], rot: [...(spec.root?.rot ?? [0, 0, 0])] },
    joints,
    plant: spec.plant === undefined ? 'feet' : spec.plant,
  };
}
