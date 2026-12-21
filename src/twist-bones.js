// Helper ("twist") bones that spread the arm's rotation about its own axis along the bone: shoulder to elbow on the upper arm, elbow to
// wrist on the forearm.
//
// Root cause (2026-12-18 shoulder knot): in linear blend skinning deltoid vertices blend between the shoulder girdle (clavicle) and the
// humerus. When the upper arm rotates by θ about its own axis the two bones' rotations differ by θ; a half-half vertex collapses towards the axis
// by cos(θ/2) (arms crossed on the chest ~90°, hanging two-hand equipment ~98°: 30% of deltoid volume is lost, the muscle shrivels like a knot).
// The model had no bone to carry this rotation. Here each upper arm gets three helper bones, children of the clavicle at the same place as
// the humerus: they carry the arm direction (swing) fully and 0, 1/3, 2/3 of the axial rotation (twist); the humerus itself 3/3. A muscle vertex's
// humerus share is spread over these bones by the vertex's position along the humerus: no rotation at the shoulder end, growing towards the elbow. As neighbouring
// bones differ by θ/3, the blend collapse stays at cos(θ/6) (4% at 99°). The bone (skeleton mesh) rotates fully with the humerus.
//
// Forearm (2026-12-18 wrist rotation): the model's forearm is a single bone (a hinge like the ulna) and pronation is at the hand joint; when the hand
// rotated close to 180° the wrist end of the forearm muscles (forearm + hand mixed) collapsed the same way, and the forearm didn't rotate at all. In reality the radius
// rotates in place at the elbow and its wrist end crosses over the ulna: pronation increases along the forearm. Each forearm gets six helper bones
// at the elbow, children of the forearm: they carry 1/6 … 6/6 of the hand's rotation about the forearm axis (forearmSplit) (the forearm bone itself 0).
// Between the wrist vertices (last helper + hand) only wrist bending remains.
import * as THREE from 'three';
import { BIND_POS, PARENT } from './motion/fk.js';

/** Upper arm: rotation shares carried by the helper bones; 1 = the humerus itself. */
export const TWIST_LEVELS = [0, 1 / 3, 2 / 3];
/**
 * As the arm approaches overhead (arm direction turned more than these angles from the bind axis) the axial rotation becomes undefined: the humerus axis
 * is tilted 9°, so even a pure forward raise decomposes like a "90° rotation" at 160°. In this range the helper bones slowly join the humerus
 * (the old behaviour): no jumps with overhead arms.
 */
export const TWIST_FADE = [130, 160];
/**
 * Range over which the rotation is spread along the humerus (shoulder joint 0, elbow 1): no rotation at the level of the humeral head (deltoid and rotator cuff bulk,
 * soft tissue bound to the scapula/acromion), increasing linearly from the surgical neck (~6 cm down) to the elbow. With the spread starting at the shoulder
 * joint the deltoid's rotation share rose to 45% and the posterior deltoid stretched 30% more than in a pose without rotation (measured: 2026-12-18
 * shoulder knot note); starting at 0.2 it is 11% in the worst exercise.
 */
export const TWIST_SPAN = [0.2, 1];
/**
 * Forearm: pronation shares carried by the helpers; 0 = the forearm bone itself (elbow, ulna), 1 = all of the hand's rotation (wrist).
 * The forearm turns up to 180° from the bind pose (full supination): 180/6 = 30° between neighbouring levels, a blended vertex collapses
 * cos(15°) = 3.4%. With three levels (60° steps) it was 13%: even pronator quadratus, bound entirely to the forearm, lost 15% of its volume.
 */
export const FOREARM_LEVELS = Array.from({ length: 12 }, (_, k) => (k + 1) / 12);
/**
 * Range over which pronation is spread along the forearm (elbow 0, wrist 1): the radial head rotates in place at the elbow, the wrist end fully; linear
 * in between. The humerus share of muscles starting above the elbow (brachioradialis, ECRL/ECRB, supinator, pronator teres, FCU) ends in the first
 * quarter of the forearm (4% at t 0.2): rotation starts there. Starting at 0 these vertices blended between the non-rotating humerus and the rotating forearm
 * and collapsed (brachioradialis volume 81%).
 */
export const FOREARM_SPAN = [0.25, 1];
/** How far the forearm share approaches the hand's rotation together with the hand share (twistWeights): with half hand share, half of the remaining rotation. */
const FOLLOW = 1;

/**
 * Chains whose rotation is spread (main joint → settings). end: other end of the bone axis; parent: parent of the helpers; own: where the main joint
 * sits on the vertex share scale (upper arm: humerus is 1 at the elbow end, forearm: 0 at the elbow end); levels: helper shares; span: spread
 * range. self: the joint's own axial rotation is spread (upper arm). driver: child joint whose rotation is spread (forearm: the hand's pronation).
 */
export const TWIST_CHAINS = Object.fromEntries([
  ...['L', 'R'].map((s) => [`upperarm_${s}`, { side: s, end: `forearm_${s}`, parent: `clavicle_${s}`, own: 1, levels: TWIST_LEVELS, span: TWIST_SPAN, driver: null }]),
  ...['L', 'R'].map((s) => [`forearm_${s}`, { side: s, end: `hand_${s}`, parent: `forearm_${s}`, own: 0, levels: FOREARM_LEVELS, span: FOREARM_SPAN, driver: `hand_${s}` }]),
]);

/** Joint name of a helper bone. */
export const twistJoint = (base, k) => `${base}_tw${k}`;
/** All helper joint names (added to the skeleton in this order). */
export const TWIST_JOINTS = Object.entries(TWIST_CHAINS).flatMap(([b, c]) => c.levels.map((_, k) => twistJoint(b, k)));
/** Helper joint → main joint (other names are unchanged). */
export const baseJoint = (name) => (name ? name.replace(/_tw\d+$/, '') : name);

const AXIS = Object.fromEntries(Object.entries(TWIST_CHAINS).map(([b, c]) => {
  const d = BIND_POS[c.end].map((v, k) => v - BIND_POS[b][k]);
  const L = Math.hypot(...d);
  return [b, { a: new THREE.Vector3(...d).divideScalar(L), L }];
}));

// ---- Forearm rotation: anatomical decomposition of the hand's rotation relative to the forearm ----
/**
 * Frame of the forearm axis: local -y (finger direction) is turned to the forearm bone axis (elbow → wrist, bind pose) by the shortest path.
 * The local axes are the world axes in the bind pose, while the forearm bone is tilted ~17° (carrying angle): rotation must be about this axis, or the wrist
 * slides out of place when rotating.
 */
const BASIS = Object.fromEntries(['L', 'R'].map((s) => [s, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), AXIS[`forearm_${s}`].a)]));
const BASIS_INV = Object.fromEntries(['L', 'R'].map((s) => [s, BASIS[s].clone().invert()]));
const D2R = Math.PI / 180;
const _e = new THREE.Euler(), _s = new THREE.Quaternion();

/**
 * The hand's local rotation relative to the forearm → forearm rotation + wrist. The wrist does not rotate about its own axis (two degrees of freedom: deviation, flexion); the hand's
 * rotation about the forearm axis is the radius rotating around the ulna (pronation/supination). Decomposition: first rotation about the forearm axis, then
 * at the wrist deviation (palm axis) and flexion (thumb axis): YZX Euler in the forearm frame. A swing-twist decomposition counted the wrist's large
 * flexion + deviation combination as rotation (16° at 46° + 38°). Deviation–flexion order: deviation doesn't exceed ±40°, so no gimbal
 * lock (±90°); with flexion first, rotation and deviation could not be told apart on a hand pressing the floor (wrist extended 90°).
 * twist is wrapped, as left/right signed degrees, so that supination in the bind direction doesn't exceed +100°: the anatomical range [-180, 0]
 * stays in one piece (no ±180 jump in full pronation).
 * @param {'L'|'R'} side @param {THREE.Quaternion} q the hand's local rotation relative to the forearm
 * @returns {{ twist: number, dev: number, flex: number }} radians; twist about +y of the forearm frame (on the left hand + = supination)
 */
export function forearmSplit(side, q, out = { twist: 0, dev: 0, flex: 0 }) {
  _s.copy(BASIS_INV[side]).multiply(q).multiply(BASIS[side]);
  _e.setFromQuaternion(_s, 'YZX');
  const sg = side === 'L' ? 1 : -1;
  let r = _e.y * sg;
  if (r > 100 * D2R) r -= 2 * Math.PI;
  out.twist = r * sg; out.dev = _e.z; out.flex = _e.x;
  return out;
}
const _split = { twist: 0, dev: 0, flex: 0 };
/** Rotation by θ about the forearm axis (in the hand's local frame; same direction as forearmSplit's twist). */
function forearmTurn(side, theta, out) {
  return out.copy(BASIS[side]).multiply(_t.setFromAxisAngle(_Y, theta)).multiply(BASIS_INV[side]);
}
const _Y = new THREE.Vector3(0, 1, 0);

/**
 * A vertex's rotation share along the bone: 0 up to the start of the chain's range (span), 1 at its end, linear in between. Upper arm: from below the humeral
 * head (acromion, deltoid origin, humeral head: 0) to the elbow; forearm: elbow to wrist.
 * @param {number} x @param {number} y @param {number} z bind pose, m
 */
export function twistShare(base, x, y, z) {
  const { a, L } = AXIS[base], p = BIND_POS[base], span = TWIST_CHAINS[base].span;
  const t = ((x - p[0]) * a.x + (y - p[1]) * a.y + (z - p[2]) * a.z) / L;
  return Math.min(1, Math.max(0, (t - span[0]) / (span[1] - span[0])));
}

/**
 * Spreads a muscle vertex's main joint share (humerus / forearm) over the helper bones (in place). The vertex is split linearly between the two levels around
 * its rotation share (twistShare); if the vertex has no empty slot the share goes to the nearest level. The total is unchanged. Does nothing if jointOf
 * lacks the helper joints (skeleton not extended).
 * @param {ArrayLike<number>} positions bind pose, m @param {Uint16Array|number[]} skinIndex @param {Float32Array|number[]} skinWeight
 * @param {(string|null)[]} jointOf
 * @returns {number} number of changed vertices
 */
export function twistWeights(positions, skinIndex, skinWeight, jointOf) {
  const chains = ladders(jointOf);
  if (!chains.length) return 0;
  let changed = 0;
  const n = skinWeight.length / 4;
  for (let v = 0; v < n; v++) {
    const o = v * 4;
    // Chains in order (upper arms, then forearms): if one fills an empty slot the other sees it.
    for (const ch of chains) {
      let slot = -1, free = 0, h = 0;
      for (let c = 0; c < 4; c++) {
        const i = skinIndex[o + c], wc = skinWeight[o + c];
        if (!wc) free++;
        else if (i === ch.J) slot = c;
        else if (i === ch.D) h = wc;
      }
      if (slot < 0) continue;
      const w = skinWeight[o + slot];
      let f = twistShare(ch.base, positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]);
      // A vertex that also moves with the hand (hand share h): the forearm share approaches the hand's full rotation. A partly rotated level blended with a fully
      // rotated hand collapses the vertex towards the axis (linear blend; at 180° pronation the wrist muscles lost 30% of their volume).
      if (h) f += (1 - f) * Math.min(1, (FOLLOW * h) / (h + w));
      const { idx, at } = ch;
      let k = 0;
      while (k < at.length - 2 && f > at[k + 1]) k++;
      const u = (f - at[k]) / (at[k + 1] - at[k]);
      if (free && u > 1e-3 && u < 1 - 1e-3) {
        skinIndex[o + slot] = idx[k]; skinWeight[o + slot] = w * (1 - u);
        for (let c = 0; c < 4; c++) if (!skinWeight[o + c]) { skinIndex[o + c] = idx[k + 1]; skinWeight[o + c] = w * u; break; }
      } else {
        const to = idx[u < 0.5 ? k : k + 1];
        if (to === ch.J) continue;
        skinIndex[o + slot] = to;
      }
      changed++;
    }
  }
  return changed;
}

/** Level ladder per chain (once per skeleton array): joint indices and shares, in share order. */
const _ladders = new WeakMap();
function ladders(jointOf) {
  let out = _ladders.get(jointOf);
  if (out) return out;
  out = [];
  for (const [base, chain] of Object.entries(TWIST_CHAINS)) {
    const J = jointOf.indexOf(base);
    const levels = chain.levels.map((_, k) => jointOf.indexOf(twistJoint(base, k)));
    if (J < 0 || levels.some((i) => i < 0)) continue;
    // The main joint at its own share (upper arm 1, forearm 0).
    const ladder = [[J, chain.own], ...chain.levels.map((f, k) => [levels[k], f])].sort((p, q) => p[1] - q[1]);
    out.push({ base, J, D: chain.driver ? jointOf.indexOf(chain.driver) : -2, idx: ladder.map((l) => l[0]), at: ladder.map((l) => l[1]) });
  }
  if (typeof jointOf === 'object') _ladders.set(jointOf, out);
  return out;
}

const _t = new THREE.Quaternion(), _a = new THREE.Vector3();
/**
 * Local rotations of the helper bones (relative to their parents).
 * Upper arm: q is the main joint's local rotation (relative to the clavicle); helper = q · R(axis, (g − 1)·θ), g = the level's share.
 * Forearm: q is the hand's local rotation (relative to the forearm); helper = g·(the hand's forearm rotation) about the forearm axis.
 * @param {string} base @param {THREE.Quaternion} q @param {THREE.Quaternion[]} out length = number of levels in the chain
 */
export function twistLocals(base, q, out) {
  const chain = TWIST_CHAINS[base];
  if (chain.driver) {
    const { twist } = forearmSplit(chain.side, q, _split);
    chain.levels.forEach((g, k) => forearmTurn(chain.side, g * twist, out[k]));
    return out;
  }
  const { a } = AXIS[base];
  let d = q.x * a.x + q.y * a.y + q.z * a.z, w = q.w;
  if (w < 0) { d = -d; w = -w; }
  const theta = 2 * Math.atan2(d, w);
  const swing = Math.acos(THREE.MathUtils.clamp(_a.copy(a).applyQuaternion(q).dot(a), -1, 1)) * (180 / Math.PI);
  const keep = 1 - THREE.MathUtils.smoothstep(swing, TWIST_FADE[0], TWIST_FADE[1]);
  chain.levels.forEach((f, k) => {
    const g = 1 - keep * (1 - f);
    out[k].copy(q).multiply(_t.setFromAxisAngle(a, (g - 1) * theta));
  });
  return out;
}

/**
 * Adds the helper bones' world positions and rotations to the fk output (new object; F is not modified).
 * @param {{ pos: Record<string, THREE.Vector3>, quat: Record<string, THREE.Quaternion> }} F
 */
export function withTwist(F) {
  const pos = { ...F.pos }, quat = { ...F.quat };
  for (const [base, chain] of Object.entries(TWIST_CHAINS)) {
    const parent = F.quat[chain.parent];
    const driver = chain.driver ?? base;
    const local = F.quat[PARENT[driver]].clone().invert().multiply(F.quat[driver]);
    const out = twistLocals(base, local, chain.levels.map(() => new THREE.Quaternion()));
    out.forEach((l, k) => { pos[twistJoint(base, k)] = F.pos[base].clone(); quat[twistJoint(base, k)] = parent.clone().multiply(l); });
  }
  return { pos, quat };
}

/**
 * Adds the helper bones to the skeleton in the scene: on the upper arm children of the clavicle (at the same place as the humerus), on the forearm children of the forearm (at the elbow).
 * Each skinned mesh's skeleton is rebuilt with these bones; the inverse bind matrix is a copy of the mesh's own main joint matrix (same world matrix in the bind
 * pose, vertex compression is in that matrix too). Call before the model has been posed.
 * @param {THREE.Object3D} root @param {THREE.SkinnedMesh[]} meshes
 * @returns {{ base: string, bone: THREE.Bone, driver: THREE.Bone, twist: THREE.Bone[] }[]}
 */
export function addTwistBones(root, meshes) {
  const byName = new Map();
  root.traverse((o) => { if (o.isBone) byName.set(o.name, o); });
  const chains = [];
  for (const [base, chain] of Object.entries(TWIST_CHAINS)) {
    const bone = byName.get(`j__${base}`), driver = byName.get(`j__${chain.driver ?? base}`);
    const parent = chain.driver ? bone : bone?.parent;
    if (!bone || !driver || !parent?.isBone) continue;
    const twist = chain.levels.map((_, k) => {
      const b = new THREE.Bone();
      b.name = `j__${twistJoint(base, k)}`;
      if (!chain.driver) b.position.copy(bone.position);
      b.rotation.order = bone.rotation.order;
      parent.add(b);
      return b;
    });
    chains.push({ base, bone, driver, twist });
  }
  root.updateMatrixWorld(true);
  const rebuilt = new Map();
  for (const m of meshes) {
    if (!m.isSkinnedMesh) continue;
    let sk = rebuilt.get(m.skeleton);
    if (!sk) {
      const bones = [...m.skeleton.bones], inv = [...m.skeleton.boneInverses];
      for (const c of chains) {
        const i = bones.indexOf(c.bone);
        if (i < 0) continue;
        for (const b of c.twist) { bones.push(b); inv.push(m.skeleton.boneInverses[i].clone()); }
      }
      sk = new THREE.Skeleton(bones, inv);
      rebuilt.set(m.skeleton, sk);
    }
    m.bind(sk, m.bindMatrix);
  }
  return chains;
}

const _locals = Array.from({ length: Math.max(...Object.values(TWIST_CHAINS).map((c) => c.levels.length)) }, () => new THREE.Quaternion());
/** After setPose: local rotations of the helper bones from the main joint (on the forearm from the hand). @param {ReturnType<typeof addTwistBones>} chains */
export function poseTwistBones(chains) {
  for (const c of chains) {
    twistLocals(c.base, c.driver.quaternion, _locals);
    c.twist.forEach((b, k) => b.quaternion.copy(_locals[k]));
  }
}
