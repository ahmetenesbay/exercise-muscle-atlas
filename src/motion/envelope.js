// Body hull (runtime): surface around the torso and thigh bones measured from the model (tools/envelope-table.mjs, same hull as the collision
// scanner). Measures how far points such as hands, handles and dumbbells go into the body; the rules that place arms and equipment
// (hand on hip, handle pulled to the torso, hanging dumbbell) stop at the contact point with it. Each rule used to use its own ellipse or
// capsule: hands were 7–11 cm inside the pelvis, handles 8 cm inside the belly, dumbbells 12 cm inside the pelvis (collision scan).
import * as THREE from 'three';
import { BIND_POS } from './fk.js';
import { ENVELOPE_DATA } from './envelope-data.js';
import { withTwist } from '../twist-bones.js';

const SIDES = ['L', 'R'];
/** Bones with a hull: all of the scanner's bones (tools/envelope-table.mjs writes them). */
export const ENVELOPE_BONES = ['pelvis', 'spine', 'chest', 'neck', 'head',
  ...SIDES.flatMap((s) => ['clavicle', 'upperarm', 'forearm', 'hand', 'fingers', 'thigh', 'shin', 'foot'].map((b) => `${b}_${s}`))];
/** Bones that rest against a pad: hands and fingers excluded (gripped handle, grip). */
export const PAD_BONES = ENVELOPE_BONES.filter((b) => !/^(hand|fingers)_/.test(b));
/** Pad penetration into the body hull (m): the resting skin compresses slightly. The hull does not cover the skin everywhere (when the shoulder girdle rotates the skin goes
 *  ~1 cm outside the hull; at 1 cm the scapular skin was 1.8 cm inside the pad in shoulder press): 0.5 cm. The scanner's rigid-equipment threshold is 1.5 cm. */
export const PAD_SINK = 0.005;
/** Torso and thighs (obstacle for the arm / load rules). */
export const TRUNK_BONES = ['pelvis', 'spine', 'chest', 'thigh_L', 'thigh_R'];
const DT = 0.01, NTH = 36;

let VOLS = null;
function vols() {
  if (VOLS) return VOLS;
  VOLS = {};
  for (const [bone, d] of Object.entries(ENVELOPE_DATA)) {
    const bin = atob(d.r), u8 = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const r = Float32Array.from(new Uint16Array(u8.buffer), (x) => x / 1000);
    let rmax = 0;
    for (const x of r) rmax = Math.max(rmax, x);
    const a = new THREE.Vector3(...d.a), u = new THREE.Vector3(...d.u), v = new THREE.Vector3(...d.v), c = new THREE.Vector3(...d.c);
    VOLS[bone] = { a, u, v, c, t0: d.t0, nT: d.nT, r, rmax, O: new THREE.Vector3(...BIND_POS[bone]) };
  }
  return VOLS;
}

const _q = new THREE.Quaternion(), _p = new THREE.Vector3();
/** Forearm hull, as in the scanner, in the frame of the helper bone carrying half of the pronation. */
const TW = new WeakMap();
function frameOf(F, bone) {
  if (!bone.startsWith('forearm_')) return { P: F.pos[bone], R: F.quat[bone] };
  let T = TW.get(F);
  if (!T) TW.set(F, (T = withTwist(F)));
  const j = `${bone}_tw5`;
  return { P: T.pos[j], R: T.quat[j] };
}
/**
 * Penetration of a point into a bone hull (m; positive inside, negative outside); null outside the hull's length or widest radius.
 * @param {{ pos: Record<string, THREE.Vector3>, quat: Record<string, THREE.Quaternion> }} F fk output
 * @param {string} bone @param {THREE.Vector3} p world point
 */
export function envelopeDepth(F, bone, p) {
  const V = vols()[bone];
  if (!V) return null;
  // Into bind space: R⁻¹ (p − P) + O.
  const { P, R } = frameOf(F, bone);
  _p.copy(p).sub(P).applyQuaternion(_q.copy(R).invert()).add(V.O).sub(V.c);
  const t = _p.dot(V.a);
  const s = (t - V.t0) / DT - 0.5;
  if (s < -0.5 || s > V.nT - 0.5) return null;
  const px = _p.dot(V.u), py = _p.dot(V.v), rho = Math.hypot(px, py);
  if (rho > V.rmax + 0.05) return null;
  const i0 = Math.max(0, Math.min(V.nT - 1, Math.floor(s))), i1 = Math.min(V.nT - 1, i0 + 1), fi = Math.max(0, Math.min(1, s - i0));
  const th = ((((Math.atan2(py, px) / (2 * Math.PI)) + 1) % 1) * NTH) - 0.5;
  const j0 = ((Math.floor(th) % NTH) + NTH) % NTH, j1 = (j0 + 1) % NTH, fj = th - Math.floor(th);
  const r = V.r;
  const A = r[i0 * NTH + j0] * (1 - fj) + r[i0 * NTH + j1] * fj, B = r[i1 * NTH + j0] * (1 - fj) + r[i1 * NTH + j1] * fj;
  return A * (1 - fi) + B * fi - rho;
}

/**
 * Deepest penetration of the points into the given bone hulls (m; positive inside). -Infinity if outside the length of every hull.
 * @param {*} F @param {THREE.Vector3[]} pts @param {string[]} [bones]
 */
export function envelopeDeepest(F, pts, bones = TRUNK_BONES) {
  let d = -Infinity;
  for (const b of bones) for (const p of pts) { const x = envelopeDepth(F, b, p); if (x !== null && x > d) d = x; }
  return d;
}
/**
 * Deepest penetrating point and the outward normal there (world; from the hull axis to the point, perpendicular to the axis). pts: { p, r } (r: the point's own
 * radius, e.g. arm thickness for a point on the forearm axis). d = -Infinity if none is within a hull's length.
 * @param {*} F @param {{ p: THREE.Vector3, r?: number }[]} pts @param {string[]} [bones]
 */
export function envelopeWorst(F, pts, bones = TRUNK_BONES) {
  let best = { d: -Infinity, p: null, bone: null };
  for (const b of bones) for (const q of pts) {
    const x = envelopeDepth(F, b, q.p);
    if (x !== null && x + (q.r ?? 0) > best.d) best = { d: x + (q.r ?? 0), p: q.p, bone: b };
  }
  if (!best.p) return { ...best, n: null };
  const V = vols()[best.bone], { P, R } = frameOf(F, best.bone);
  _p.copy(best.p).sub(P).applyQuaternion(_q.copy(R).invert()).add(V.O).sub(V.c);
  const n = V.a.clone().multiplyScalar(-_p.dot(V.a)).add(_p).applyQuaternion(R);
  return { ...best, n: n.lengthSq() > 1e-10 ? n.normalize() : null };
}

/** The fk shape the hull needs, from a joint reader (placeProp's J): world position and orientation of all joints. */
export function framesOf(J) {
  const F = { pos: {}, quat: {} };
  for (const j of Object.keys(BIND_POS)) { F.pos[j] = J.pos(j, new THREE.Vector3()); F.quat[j] = J.quat(j, new THREE.Quaternion()); }
  return F;
}

/**
 * Points ~step apart on the surface of a box (world). size / center are the box's local dimensions (like userData.box), M takes local to world.
 * @param {{ size: number[], center: number[] }} box @param {THREE.Matrix4} M
 */
export function boxSurface({ size, center }, M, step = 0.03) {
  const out = [];
  const n = size.map((s) => Math.max(1, Math.ceil(s / step)));
  for (let a = 0; a < 3; a++) for (const side of [-1, 1]) {
    const b = (a + 1) % 3, c = (a + 2) % 3;
    for (let i = 0; i <= n[b]; i++) for (let j = 0; j <= n[c]; j++) {
      const l = [0, 0, 0];
      l[a] = center[a] + (side * size[a]) / 2;
      l[b] = center[b] + size[b] * (i / n[b] - 0.5);
      l[c] = center[c] + size[c] * (j / n[c] - 0.5);
      out.push(new THREE.Vector3(l[0], l[1], l[2]).applyMatrix4(M));
    }
  }
  return out;
}

/**
 * Shift of a pad being rested on, relative to the body (m, along `dir`; dir points out of the body, unit): makes the deepest penetration of the surface points
 * into the bone hulls (over all phases) exactly `sink`. Positive: the pad is pushed out (it was inside the body), negative: moved toward the body (the body was in the air).
 * Pads placed at fixed distances from joints followed the average, not the outermost part of the body (shoulder blade, shoulder in side-lying, chest):
 * on the back pad the shoulder girdle was 2 cm inside, the bottom shoulder 5 cm inside in side-lying, on the incline bench the back 3 cm in the air
 * (collision scan 2026-12-18). `out: true` only pushes outward.
 * @param {{ pos: Record<string, THREE.Vector3>, quat: Record<string, THREE.Quaternion> }[]} Fs @param {THREE.Vector3[]} pts
 * @param {THREE.Vector3} dir @param {string[]} [bones] @param {{ sink?: number, out?: boolean }} [o]
 */
export function padShift(Fs, pts, dir, bones = PAD_BONES, { sink = PAD_SINK, out = false } = {}) {
  let shift = 0;
  const q = pts.map((p) => p.clone());
  for (let it = 0; it < 8; it++) {
    let d = -Infinity;
    for (const F of Fs) d = Math.max(d, envelopeDeepest(F, q, bones));
    if (d === -Infinity) break; // outside the hull's range: cannot be measured, stays put
    let step = d - sink;
    if (out) step = Math.max(0, step);
    if (Math.abs(step) < 5e-4) break;
    // Step limited to 3 cm so that approaching from afar it does not overshoot the hull's range (widest radius + 5 cm).
    step = Math.max(-0.03, step) + (step > 0 ? 0.0005 : 0);
    shift += step;
    for (const p of q) p.addScaledVector(dir, step);
  }
  return shift;
}

/**
 * Lowest point of the bone hulls (world y, m): outer corner of every hull cell (slice × angle). A body lying / sitting on the floor is seated
 * on the ground with this (kit.js restOn).
 * @param {{ pos: Record<string, THREE.Vector3>, quat: Record<string, THREE.Quaternion> }} F @param {string[]} bones
 */
export function envelopeLowest(F, bones) {
  let low = Infinity;
  const w = new THREE.Vector3();
  for (const b of bones) {
    const V = vols()[b], { P, R } = frameOf(F, b);
    // World y = (R (q + c − O)).y + P.y; using R's y row.
    const e = new THREE.Matrix4().makeRotationFromQuaternion(R).elements, ry = [e[1], e[5], e[9]];
    const base = w.copy(V.c).sub(V.O);
    const b0 = ry[0] * base.x + ry[1] * base.y + ry[2] * base.z + P.y;
    const ay = ry[0] * V.a.x + ry[1] * V.a.y + ry[2] * V.a.z, uy = ry[0] * V.u.x + ry[1] * V.u.y + ry[2] * V.u.z, vy = ry[0] * V.v.x + ry[1] * V.v.y + ry[2] * V.v.z;
    for (let i = 0; i < V.nT; i++) {
      const ty = b0 + ay * (V.t0 + (i + 0.5) * DT);
      for (let j = 0; j < NTH; j++) {
        const r = V.r[i * NTH + j];
        if (!r) continue;
        const th = ((j + 0.5) / NTH) * 2 * Math.PI;
        const y = ty + r * (uy * Math.cos(th) + vy * Math.sin(th));
        if (y < low) low = y;
      }
    }
  }
  return low;
}

/** Padding of the leg roller (props.js padRoller): radius, half length (m). */
export const ROLLER = Object.freeze({ r: 0.042, half: 0.142 });
/** Centre of the knee roller (seated calf) is this far above the knee joint along the thigh (m): at the lower end of the thigh, above the
 *  kneecap (at 2 cm the roller fell on the edge of the knee hulls and was 3.5 cm inside the shin). */
export const KNEE_ROLLER_UP = 0.07;
/** Leg bones the roller rests on. */
export const ROLLER_BONES = ['thigh_L', 'thigh_R', 'shin_L', 'shin_R', 'foot_L', 'foot_R'];
const _rp = Array.from({ length: 15 * 16 }, () => new THREE.Vector3());
/**
 * Distance of the leg roller centre (axis along world x) from `base` along `d` (unit, out from the leg) (m): its padding sinks exactly
 * PAD_SINK into the leg hulls. The centre used to be a fixed 7 cm from the joint: the 4.2 cm radius roller was 1.5–1.8 cm inside the shin, the seated
 * calf knee roller 5.3 cm inside the thigh, 1 cm in the air in leg extension (collision scan 2026-12-19). `off0` if the leg is not within
 * the hull's range.
 * @param {*} F fk output @param {THREE.Vector3} base @param {THREE.Vector3} d @param {number} [off0]
 */
export function rollerOffset(F, base, d, off0 = 0.07) {
  let i = 0;
  for (let a = 0; a < 15; a++) for (let k = 0; k < 16; k++) {
    const t = (k / 16) * Math.PI * 2;
    _rp[i++].set(-ROLLER.half + (2 * ROLLER.half * a) / 14, ROLLER.r * Math.cos(t), ROLLER.r * Math.sin(t)).add(base).addScaledVector(d, off0);
  }
  return off0 + padShift([F], _rp, d, ROLLER_BONES);
}

/**
 * padShift, then outward in 3 mm steps until penetration drops to PAD_SINK (at most 10 cm). Toe / heel hulls are sharp: penetration changes 4 cm
 * over a 2 cm shift, padShift's steps could oscillate and stay deep (GHD footplate, leg press platform 2026-12-19).
 * @param {*[]} Fs @param {THREE.Vector3[]} pts @param {THREE.Vector3} dir @param {string[]} bones
 */
export function padClear(Fs, pts, dir, bones, sink = PAD_SINK) {
  let s = padShift(Fs, pts, dir, bones, { sink });
  const q = pts.map((p) => p.clone());
  const depth = (x) => { let d = -Infinity; for (const F of Fs) { q.forEach((p, i) => p.copy(pts[i]).addScaledVector(dir, x)); d = Math.max(d, envelopeDeepest(F, q, bones)); } return d; };
  while (s < 0.1 && depth(s) > sink) s += 0.003;
  return s;
}
