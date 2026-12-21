#!/usr/bin/env node
// Collision scanner: in every phase of every catalog exercise it finds, with numbers, where the body passes through itself (limb into limb),
// through equipment / machine or below the floor. Detection only: it fixes no file.
//
//   node tools/collision-scan.mjs                 → reports/collision-scan.md (+ collision-scan.json)
//   node tools/collision-scan.mjs push_up plank   → only these exercises, no report written, summary to the console
//
// Method
// - Body volume: for each bone (21 main joints) an "around-axis hull" from the skin-weighted model vertices in the bind pose (muscle + tendon + bone;
//   with the scene's weight fixes applied): vertices mostly bound to the bone are split into 1 cm slices along the bone axis and
//   10° angles; in each bin the outermost vertex's distance from the axis is the hull radius. A point is moved into the bone's frame in that
//   phase; penetration = hull radius − point's distance from the axis (positive: inside). The forearm frame is taken from the helper bone
//   carrying half the pronation (twist-bones.js).
// - Body points: the same vertices thinned on a 1 cm grid (per bone) and posed with linear skinning as in the scene.
// - Equipment: in every phase equipment is built and placed as in the player (createProp / placeProp); the surface of every visible triangle is
//   sampled in world space every 1 cm. A sample inside a bone hull is penetration. For pad boxes (userData.box) the reverse direction is also
//   tested: a body point inside the box (a limb may be left inside the pad).
// - Floor: a body point's y is below the floor (top of the mat if there is one, 1 cm).
// - Body–body: body points of bone A inside the hull of bone B; neighbouring joints (and shoulder / hip roots) excluded.
// Thresholds and false alarm filtering: reports/collision-scan.md.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { PATTERNS } from '../src/motion/patterns.js';
import { samplePose } from '../src/motion/pose.js';
import { fk, BIND_POS, PARENT } from '../src/motion/fk.js';
import { createProp, placeProp } from '../src/motion/props.js';
import { gripFrom } from '../src/motion/hands.js';
import { withTwist, baseJoint } from '../src/twist-bones.js';
import { fixMuscleWeights } from '../src/skin-weights.js';
import { loadBody, skinMatrices } from '../src/tests/helpers/body-model.js';
import * as MAT from '../src/motion/gear/mat.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const catalog = JSON.parse(readFileSync(new URL('../src/data/exercises.json', import.meta.url), 'utf8'));

/** Number of phases (0, 1/16 … 15/16). */
export const PHASES = 16;
/**
 * Error thresholds (m). gear: hard equipment (pad, bar, machine) — soft tissue can compress this much on a surface sat or leaned on.
 * line: thin line (cable, band, rope): a line going deeper than this is passing through the limb. body: limb into limb. floor: below the floor.
 */
export const LIMITS = { gear: 0.015, line: 0.01, body: 0.02, floor: 0.015 };
/** In a hand / finger hull, equipment points this close to that hand's palm grip point count as the held handle (palm–grip contact is not an error). */
export const GRIP_FREE = 0.08;
/**
 * Root regions: the part of the upper arm within this distance of the shoulder, and of the thigh from the hip, is not tested against the trunk (and the thigh not against the other thigh)
 * (armpit, groin: the hulls naturally overlap there).
 */
export const ROOT_FREE = { upperarm: 0.12, thigh: 0.15 };
/** Exercises recently touched by another change (marked in the report). */
export const IN_PROGRESS = Object.fromEntries([
  ['mountain_climber', 'floor support fixed in a63bb02; the remaining event is new'],
  ['barbell_upright_row', 'top of the upright row fixed in a63bb02'],
  ...['wrist_curl', 'reverse_wrist_curl', 'band_finger_extension', 'dumbbell_pronation', 'dumbbell_supination'].map((id) => [id, 'supported forearm fixed in a63bb02']),
  ...['plank', 'push_up', 'close_grip_push_up', 'scapular_push_up', 'bird_dog', 'stomach_vacuum', 'side_plank', 'ab_wheel_rollout'].map((id) => [id, 'floor support adjusted in a63bb02 (contact); penetration had not been tested']),
]);

const SIDES = ['L', 'R'];
export const BONES = ['pelvis', 'spine', 'chest', 'neck', 'head',
  ...SIDES.flatMap((s) => ['clavicle', 'upperarm', 'forearm', 'hand', 'fingers', 'thigh', 'shin', 'foot'].map((b) => `${b}_${s}`))];
const BI = Object.fromEntries(BONES.map((b, i) => [b, i]));
const kindOf = (b) => b.replace(/_[LR]$/, '');
const sideOf = (b) => (/_([LR])$/.exec(b) ?? [])[1] ?? null;
const TR = { pelvis: 'pelvis/hip', spine: 'lower back/abdomen', chest: 'chest/upper back', neck: 'neck', head: 'head', clavicle: 'shoulder girdle', upperarm: 'upper arm', forearm: 'forearm', hand: 'hand', fingers: 'fingers', thigh: 'thigh', shin: 'calf/shin', foot: 'foot' };
/** Readable bone name: "right forearm". */
export const boneName = (b) => (sideOf(b) ? `${sideOf(b) === 'L' ? 'left' : 'right'} ` : '') + TR[kindOf(b)];

const DT = 0.01, NTH = 36, VOX = 0.01, SAMPLE = 0.01, CELL = 0.08;
const TORSO = new Set(['pelvis', 'spine', 'chest', 'neck', 'head']);

// ---------- Body ----------

/** Hull axis direction (bind space). */
function axisOf(b, verts) {
  const k = kindOf(b), s = sideOf(b);
  const v = (j) => new THREE.Vector3(...BIND_POS[j]);
  const child = { pelvis: 'spine', spine: 'chest', chest: 'neck', neck: 'head', clavicle: 'upperarm', upperarm: 'forearm', forearm: 'hand', hand: 'fingers', thigh: 'shin', shin: 'foot' }[k];
  if (child) return v(s ? `${child}_${s}` : child).sub(v(b)).normalize();
  if (k === 'head') return new THREE.Vector3(0, 1, 0);
  if (k === 'fingers') return v(`fingers_${s}`).sub(v(`hand_${s}`)).normalize();
  // Foot: principal axis of the vertices (heel to toes), pointing forward.
  const c = verts.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / verts.length);
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of verts) { const d = [p.x - c.x, p.y - c.y, p.z - c.z]; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += d[i] * d[j]; }
  let a = new THREE.Vector3(0, 0, 1);
  for (let it = 0; it < 50; it++) a = new THREE.Vector3(C[0][0] * a.x + C[0][1] * a.y + C[0][2] * a.z, C[1][0] * a.x + C[1][1] * a.y + C[1][2] * a.z, C[2][0] * a.x + C[2][1] * a.y + C[2][2] * a.z).normalize();
  return a.z < 0 ? a.negate() : a;
}

/** An empty angle bin is filled from its neighbours in gaps of at most this many bins; in wider gaps there is no tissue in that direction (0). */
const MAX_GAP = 3;
/** Fills empty angle bins from neighbours (circular linear interpolation, narrow gaps); an empty inner slice from neighbouring slices. */
function fillProfile(r, nT) {
  const empty = [];
  for (let i = 0; i < nT; i++) {
    const row = r.subarray(i * NTH, (i + 1) * NTH);
    const full = [];
    for (let j = 0; j < NTH; j++) if (row[j] > 0) full.push(j);
    if (full.length === 0) { empty.push(i); continue; }
    const out = row.slice();
    for (let j = 0; j < NTH; j++) {
      if (row[j] > 0) continue;
      let lo = j, hi = j;
      while (!(row[((lo % NTH) + NTH) % NTH] > 0)) lo--;
      while (!(row[hi % NTH] > 0)) hi++;
      if (hi - lo - 1 > MAX_GAP) continue;
      const a = row[((lo % NTH) + NTH) % NTH], b = row[hi % NTH];
      out[j] = a + (b - a) * ((j - lo) / (hi - lo));
    }
    row.set(out);
  }
  // Empty inner slice (between two filled slices): bin-by-bin minimum of the neighbouring slices.
  for (const i of empty) {
    let lo = i - 1, hi = i + 1;
    while (lo >= 0 && empty.includes(lo)) lo--;
    while (hi < nT && empty.includes(hi)) hi++;
    if (lo < 0 || hi >= nT) continue;
    for (let j = 0; j < NTH; j++) r[i * NTH + j] = Math.min(r[lo * NTH + j], r[hi * NTH + j]);
  }
}

let BODY = null;
/** The model is read once: bone hulls and thinned body points. */
export async function prepareBody() {
  if (BODY) return BODY;
  const body = await loadBody();
  const jointOf = body.jointOf;
  const baseIdx = jointOf.map((j) => BI[baseJoint(j)]);
  const byBone = BONES.map(() => []);
  const probe = { bind: [], si: [], sw: [], bone: [] };
  const seen = new Set();
  const w = new Float32Array(BONES.length);
  for (const m0 of body.meshes) {
    const si = m0.skinIndex.slice(), sw = m0.skinWeight.slice();
    if (m0.kind !== 'bone') fixMuscleWeights(m0.name, m0.positions, si, sw, jointOf);
    const p = m0.positions;
    for (let i = 0; i < p.length / 3; i++) {
      w.fill(0);
      for (let c = 0; c < 4; c++) w[baseIdx[si[i * 4 + c]]] += sw[i * 4 + c];
      let b = 0;
      for (let k = 1; k < w.length; k++) if (w[k] > w[b]) b = k;
      const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
      byBone[b].push(x, y, z);
      const key = `${b}:${Math.floor(x / VOX)}:${Math.floor(y / VOX)}:${Math.floor(z / VOX)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      probe.bind.push(x, y, z);
      for (let c = 0; c < 4; c++) { probe.si.push(si[i * 4 + c]); probe.sw.push(sw[i * 4 + c]); }
      probe.bone.push(b);
    }
  }
  const vols = BONES.map((b, bi) => {
    const arr = byBone[bi];
    const verts = [];
    for (let i = 0; i < arr.length; i += 3) verts.push(new THREE.Vector3(arr[i], arr[i + 1], arr[i + 2]));
    const a = axisOf(b, verts);
    const c = verts.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / verts.length);
    const u = new THREE.Vector3(1, 0, 0);
    if (Math.abs(u.dot(a)) > 0.9) u.set(0, 0, 1);
    u.addScaledVector(a, -u.dot(a)).normalize();
    const v = new THREE.Vector3().crossVectors(a, u);
    let t0 = Infinity, t1 = -Infinity;
    const tl = verts.map((p) => { const t = p.clone().sub(c).dot(a); t0 = Math.min(t0, t); t1 = Math.max(t1, t); return t; });
    const nT = Math.max(1, Math.ceil((t1 - t0) / DT));
    const r = new Float32Array(nT * NTH);
    verts.forEach((p, k) => {
      const q = p.clone().sub(c);
      const x = q.dot(u), y = q.dot(v);
      const i = Math.min(nT - 1, Math.floor((tl[k] - t0) / DT));
      const j = Math.floor((((Math.atan2(y, x) / (2 * Math.PI)) + 1) % 1) * NTH) % NTH;
      const rho = Math.hypot(x, y);
      if (rho > r[i * NTH + j]) r[i * NTH + j] = rho;
    });
    fillProfile(r, nT);
    let rmax = 0;
    for (const x of r) rmax = Math.max(rmax, x);
    // Position of the bone's own joint on the axis (for the root region rule).
    const tJoint = new THREE.Vector3(...BIND_POS[b]).sub(c).dot(a);
    const frame = kindOf(b) === 'forearm' ? `forearm_${sideOf(b)}_tw5` : b;
    return { bone: b, a, u, v, c, t0, nT, r, rmax, tJoint, frame };
  });
  const n = probe.bone.length;
  BODY = {
    jointOf, vols,
    probe: { n, bind: Float32Array.from(probe.bind), si: Uint16Array.from(probe.si), sw: Float32Array.from(probe.sw), bone: Uint8Array.from(probe.bone),
      // Distance of the point from its own bone's joint (bind pose): root region rule.
      dRoot: Float32Array.from({ length: n }, (_, i) => { const j = BIND_POS[BONES[probe.bone[i]]]; return Math.hypot(probe.bind[i * 3] - j[0], probe.bind[i * 3 + 1] - j[1], probe.bind[i * 3 + 2] - j[2]); }) },
  };
  return BODY;
}

/** Bone frames in one phase: rows world point → (t, x, y) and a rough capsule (for the grid). */
function framesOf(F, T) {
  return BODY.vols.map((V) => {
    const R = T.quat[V.frame], P = T.pos[V.frame], O = new THREE.Vector3(...BIND_POS[V.bone]);
    const rows = [V.a, V.u, V.v].map((d) => {
      const w = d.clone().applyQuaternion(R); // a·R⁻¹(p−P) = (R a)·(p−P)
      return [w.x, w.y, w.z, -w.dot(P) + d.dot(O.clone().sub(V.c))];
    }).flat();
    const toWorld = (t) => V.c.clone().addScaledVector(V.a, t).sub(O).applyQuaternion(R).add(P);
    return { rows: Float64Array.from(rows), p0: toWorld(V.t0), p1: toWorld(V.t0 + V.nT * DT), V };
  });
}

/** Penetration of a point into a bone hull (m; positive inside) and position along the axis; null outside the hull's length. */
function depthIn(fr, x, y, z) {
  const R = fr.rows, V = fr.V;
  const t = R[0] * x + R[1] * y + R[2] * z + R[3];
  const s = (t - V.t0) / DT - 0.5;
  if (s < -0.5 || s > V.nT - 0.5) return null;
  const px = R[4] * x + R[5] * y + R[6] * z + R[7], py = R[8] * x + R[9] * y + R[10] * z + R[11];
  const rho = Math.hypot(px, py);
  if (rho > V.rmax) return null;
  const i0 = Math.max(0, Math.min(V.nT - 1, Math.floor(s))), i1 = Math.min(V.nT - 1, i0 + 1), fi = Math.max(0, Math.min(1, s - i0));
  const th = ((((Math.atan2(py, px) / (2 * Math.PI)) + 1) % 1) * NTH) - 0.5;
  const j0 = ((Math.floor(th) % NTH) + NTH) % NTH, j1 = (j0 + 1) % NTH, fj = th - Math.floor(th);
  const r = V.r;
  const a = r[i0 * NTH + j0] * (1 - fj) + r[i0 * NTH + j1] * fj, b = r[i1 * NTH + j0] * (1 - fj) + r[i1 * NTH + j1] * fj;
  return { d: a * (1 - fi) + b * fi - rho, t };
}

/** Coarse grid of bone capsules: cell → candidate bones. */
function gridOf(frames) {
  const g = new Map();
  const ab = new THREE.Vector3(), cp = new THREE.Vector3();
  frames.forEach((fr, bi) => {
    const r = fr.V.rmax, lo = fr.p0.clone().min(fr.p1).subScalar(r), hi = fr.p0.clone().max(fr.p1).addScalar(r);
    ab.subVectors(fr.p1, fr.p0);
    const L2 = ab.lengthSq();
    for (let ix = Math.floor(lo.x / CELL); ix <= Math.floor(hi.x / CELL); ix++)
      for (let iy = Math.floor(lo.y / CELL); iy <= Math.floor(hi.y / CELL); iy++)
        for (let iz = Math.floor(lo.z / CELL); iz <= Math.floor(hi.z / CELL); iz++) {
          cp.set((ix + 0.5) * CELL, (iy + 0.5) * CELL, (iz + 0.5) * CELL);
          const t = Math.max(0, Math.min(1, cp.clone().sub(fr.p0).dot(ab) / (L2 || 1)));
          if (cp.distanceTo(fr.p0.clone().addScaledVector(ab, t)) > r + CELL * 0.87) continue;
          const k = key(ix, iy, iz);
          const l = g.get(k);
          if (l) l.push(bi); else g.set(k, [bi]);
        }
  });
  return g;
}
const key = (ix, iy, iz) => ((ix + 512) * 1024 + (iy + 512)) * 1024 + (iz + 512);
const cellOf = (g, x, y, z) => g.get(key(Math.floor(x / CELL), Math.floor(y / CELL), Math.floor(z / CELL)));

/** Posed body points (linear skinning as in the scene). */
function skinProbe(F) {
  const { probe, jointOf } = BODY;
  const e = skinMatrices(F, jointOf).map((m) => m.elements);
  const out = new Float32Array(probe.n * 3);
  for (let i = 0; i < probe.n; i++) {
    const x = probe.bind[i * 3], y = probe.bind[i * 3 + 1], z = probe.bind[i * 3 + 2];
    let ox = 0, oy = 0, oz = 0;
    for (let c = 0; c < 4; c++) {
      const w = probe.sw[i * 4 + c];
      if (!w) continue;
      const m = e[probe.si[i * 4 + c]];
      ox += w * (m[0] * x + m[4] * y + m[8] * z + m[12]);
      oy += w * (m[1] * x + m[5] * y + m[9] * z + m[13]);
      oz += w * (m[2] * x + m[6] * y + m[10] * z + m[14]);
    }
    out[i * 3] = ox; out[i * 3 + 1] = oy; out[i * 3 + 2] = oz;
  }
  return out;
}

// ---------- Body–body rules ----------

/** Bone pairs never tested: joint neighbours and naturally overlapping regions. */
const SKIP = new Set();
const skip = (a, b) => { SKIP.add(`${a}|${b}`); SKIP.add(`${b}|${a}`); };
for (const b of BONES) if (PARENT[b]) skip(b, PARENT[b]);
for (const [a, b] of [['pelvis', 'chest'], ['spine', 'neck'], ['clavicle_L', 'clavicle_R'], ['neck', 'head']]) skip(a, b);
for (const s of SIDES) {
  for (const t of ['spine', 'neck', 'head', `upperarm_${s}`, `clavicle_${s === 'L' ? 'R' : 'L'}`]) skip(`clavicle_${s}`, t);
  skip(`upperarm_${s}`, 'chest'); // shoulder: armpit and chest muscle attach to the humerus
  skip(`thigh_${s}`, 'pelvis'); // hip
}
/** Root region: the part of this bone near its joint is not tested against these bones (both directions). */
const ROOT_NEAR = {
  upperarm: (o) => ['spine', 'pelvis', 'neck'].includes(o) || kindOf(o) === 'clavicle',
  thigh: (o) => ['pelvis', 'spine'].includes(o) || kindOf(o) === 'thigh',
};

// ---------- Equipment ----------

const MAT_NAME = new Map([[MAT.CHROME, 'chrome'], [MAT.STEEL, 'steel'], [MAT.KNURL, 'knurl'], [MAT.FRAME, 'frame'], [MAT.ARM, 'arm'], [MAT.UPHOLSTERY, 'pad'],
  [MAT.RUBBER, 'rubber'], [MAT.IRON, 'plate'], [MAT.KETTLE, 'bell'], [MAT.SLAB, 'weight stack'], [MAT.PIN, 'pin'], [MAT.CABLE_MAT, 'rope'], [MAT.WOOD, 'box'],
  [MAT.LOOP_BAND, 'mini band'], [MAT.BAND, 'band']]);
/** Thin line (cable, band, rope): by material or part name. Handle, clip, frame are hard equipment. */
const LINE_MATS = new Set([MAT.CABLE_MAT, MAT.BAND, MAT.LOOP_BAND]);
const LINE_NAMES = new Set(['line', 'rope_L', 'rope_R', 'loop', 'rope']);

function visibleChain(o) { for (let x = o; x; x = x.parent) if (x.visible === false) return false; return true; }
function partName(o, root) {
  for (let x = o; x && x !== root; x = x.parent) if (x.name) return x.name;
  return null;
}
/** Readable part name of the equipment: "cable:line", "machine[hack_squat]:pad". */
function gearLabel(o, root) {
  const s = root.userData.spec;
  const head = s.kind ? `${s.type}[${s.kind}]` : s.type;
  return `${head}:${partName(o, root) ?? MAT_NAME.get(o.material) ?? 'body'}`;
}

const _t = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
/**
 * Points ~SAMPLE apart on the world surface of the visible triangles (vertices included); only those inside the box (around the body).
 * @param {(x: number, y: number, z: number) => void} visit
 */
function sampleMesh(mesh, box, visit) {
  const g = mesh.geometry, P = g.attributes.position;
  if (!P || P.count === 0) return;
  if (!g.boundingSphere) g.computeBoundingSphere();
  const sph = g.boundingSphere.clone().applyMatrix4(mesh.matrixWorld);
  if (!box.intersectsSphere(sph)) return;
  const M = mesh.matrixWorld, idx = g.index;
  const nTri = (idx ? idx.count : P.count) / 3;
  const [A, B, C] = _t;
  for (let f = 0; f < nTri; f++) {
    const ia = idx ? idx.getX(f * 3) : f * 3, ib = idx ? idx.getX(f * 3 + 1) : f * 3 + 1, ic = idx ? idx.getX(f * 3 + 2) : f * 3 + 2;
    A.fromBufferAttribute(P, ia).applyMatrix4(M); B.fromBufferAttribute(P, ib).applyMatrix4(M); C.fromBufferAttribute(P, ic).applyMatrix4(M);
    const lo = Math.min(A.x, B.x, C.x), hi = Math.max(A.x, B.x, C.x);
    if (hi < box.min.x || lo > box.max.x) continue;
    if (Math.max(A.y, B.y, C.y) < box.min.y || Math.min(A.y, B.y, C.y) > box.max.y) continue;
    if (Math.max(A.z, B.z, C.z) < box.min.z || Math.min(A.z, B.z, C.z) > box.max.z) continue;
    const e1x = B.x - A.x, e1y = B.y - A.y, e1z = B.z - A.z, e2x = C.x - A.x, e2y = C.y - A.y, e2z = C.z - A.z;
    const k1 = Math.max(1, Math.ceil(Math.hypot(e1x, e1y, e1z) / SAMPLE)), k2 = Math.max(1, Math.ceil(Math.hypot(e2x, e2y, e2z) / SAMPLE));
    for (let i = 0; i <= k1; i++) for (let j = 0; j <= k2; j++) {
      const a = i / k1, b = j / k2;
      if (a + b > 1 + 1e-9) continue;
      visit(A.x + a * e1x + b * e2x, A.y + a * e1y + b * e2y, A.z + a * e1z + b * e2z);
    }
  }
}

// ---------- Verification: is the point inside the body ----------

/** The hull is star-shaped around one axis: it fills concave hollows (groin, armpit, between fingers). A point inside the hull
 *  counts as inside if posed body points surround it in every direction: thin rays in 26 directions (face, edge, corner directions of a cube)
 *  (radius max(0.8 cm, distance × tan 8°)) must hit a body point within ENCLOSE_R; at most MISS directions may be empty. */
export const ENCLOSE_R = 0.2, MISS = 2;
const TOPK = 4, SEP = 0.02, PC = 0.05;
const DIRS = [];
for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (i || j || k) { const n = Math.hypot(i, j, k); DIRS.push([i / n, j / n, k / n]); }
/** Bones that don't count as surrounding in body–body verification: A itself and bones not tested against A (neighbours). */
const EXCLUDE = BONES.map((A) => Uint8Array.from(BONES, (B) => (B === A || SKIP.has(`${A}|${B}`) ? 1 : 0)));

function pointGrid(pts) {
  const g = new Map();
  for (let i = 0; i < pts.length / 3; i++) {
    const k = key(Math.floor(pts[i * 3] / PC), Math.floor(pts[i * 3 + 1] / PC), Math.floor(pts[i * 3 + 2] / PC));
    const l = g.get(k);
    if (l) l.push(i); else g.set(k, [i]);
  }
  return g;
}

/** Number of rays around the point that hit a body point (0..26). */
function enclosed(pts, g, x, y, z, excl) {
  const bone = BODY.probe.bone, hit = new Uint8Array(DIRS.length), R2 = ENCLOSE_R * ENCLOSE_R, n = Math.ceil(ENCLOSE_R / PC);
  const cx = Math.floor(x / PC), cy = Math.floor(y / PC), cz = Math.floor(z / PC);
  let count = 0;
  for (let ix = cx - n; ix <= cx + n; ix++) for (let iy = cy - n; iy <= cy + n; iy++) for (let iz = cz - n; iz <= cz + n; iz++) {
    const l = g.get(key(ix, iy, iz));
    if (!l) continue;
    for (const i of l) {
      if (excl && excl[bone[i]]) continue;
      const dx = pts[i * 3] - x, dy = pts[i * 3 + 1] - y, dz = pts[i * 3 + 2] - z;
      const L2 = dx * dx + dy * dy + dz * dz;
      if (L2 > R2 || L2 < 1e-8) continue;
      for (let k = 0; k < DIRS.length; k++) {
        if (hit[k]) continue;
        const D = DIRS[k], c = dx * D[0] + dy * D[1] + dz * D[2];
        if (c <= 0) continue;
        const tol = Math.max(0.008, c * 0.14);
        if (L2 - c * c < tol * tol) { hit[k] = 1; if (++count === DIRS.length) return count; }
      }
    }
  }
  return count;
}

// ---------- Scan ----------

/** The exercise cycle (as in the player). */
export const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params ?? {}, id);

/**
 * Scans one exercise.
 * @returns {{ id: string, error?: string, events: { kind: 'gear'|'line'|'body'|'floor', a: string, b: string, depth: number, phase: number, phases: number, at: number[] }[] }}
 */
export async function scanMotion(id, { phases = PHASES, motion, limits = LIMITS } = {}) {
  await prepareBody();
  let m = motion;
  if (!m) try { m = motionOf(id); } catch (e) { return { id, error: `pattern could not be generated: ${e.message}`, events: [] }; }
  const props = (m.props ?? []).map((spec) => { try { return createProp(spec); } catch { return null; } }).filter(Boolean);
  const hasMat = props.some((p) => p.userData.spec.type === 'mat');
  const floorY = hasMat ? 0.01 : 0;
  // If both hands grip the same equipment (dumbbell, kettlebell, plate, single handle) the fingers of the two hands overlap: the hand–hand pair is not tested.
  const clasped = props.some((p) => p.userData.spec.attach === 'hands');
  const HANDS = new Set(['hand', 'fingers']);
  const pairs = new Map(); // key → { kind, a, b, worst, phase, at, hits: Set }
  const note = (kind, a, b, depth, ph, x, y, z) => {
    const k = `${kind}|${a}|${b}`;
    let e = pairs.get(k);
    if (!e) pairs.set(k, (e = { kind, a, b, depth: -Infinity, phase: 0, at: null, hits: new Set() }));
    if (depth > limits[kind]) e.hits.add(ph);
    if (depth > e.depth) { e.depth = depth; e.phase = ph; e.at = [x, y, z]; }
  };
  const { probe } = BODY;
  const stats = { tried: 0, kept: 0 };
  for (let pi = 0; pi < phases; pi++) {
    const ph = pi / phases;
    const F = fk(samplePose(m.keys, ph));
    const T = withTwist(F);
    const frames = framesOf(F, T);
    const grid = gridOf(frames);
    const pts = skinProbe(F);
    // Around the body (narrows equipment sampling).
    const box = new THREE.Box3();
    for (let i = 0; i < probe.n; i++) box.expandByPoint(_t[0].set(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]));
    box.expandByScalar(0.02);
    // Floor and body–body.
    // Candidates per pair in this phase: for exact measures (floor, pad box) the deepest; for hull measures the deepest TOPK points at least 2 cm apart.
    const local = new Map();
    const keep = (kind, a, b, d, x, y, z, exact = false) => {
      if (d <= limits[kind]) return;
      const k = `${kind}|${a}|${b}`;
      let l = local.get(k);
      if (!l) local.set(k, (l = { kind, a, b, ex: null, cand: [] }));
      if (exact) { if (!l.ex || d > l.ex[0]) l.ex = [d, x, y, z]; return; }
      const c = l.cand;
      const near = c.findIndex((q) => (q[1] - x) ** 2 + (q[2] - y) ** 2 + (q[3] - z) ** 2 < SEP * SEP);
      if (near >= 0) { if (d > c[near][0]) c[near] = [d, x, y, z]; else return; }
      else if (c.length < TOPK) c.push([d, x, y, z]);
      else if (d > c[c.length - 1][0]) c[c.length - 1] = [d, x, y, z];
      else return;
      c.sort((p, q) => q[0] - p[0]);
    };
    for (let i = 0; i < probe.n; i++) {
      const x = pts[i * 3], y = pts[i * 3 + 1], z = pts[i * 3 + 2];
      const A = BONES[probe.bone[i]];
      if (floorY - y > 0) keep('floor', A, 'floor', floorY - y, x, y, z, true);
      const cands = cellOf(grid, x, y, z);
      if (!cands) continue;
      for (const bi of cands) {
        const B = BONES[bi];
        if (B === A || SKIP.has(`${A}|${B}`)) continue;
        const ka = kindOf(A), kb = kindOf(B);
        if (clasped && HANDS.has(ka) && HANDS.has(kb)) continue;
        if (ROOT_NEAR[ka]?.(B) && probe.dRoot[i] < ROOT_FREE[ka]) continue;
        const r = depthIn(frames[bi], x, y, z);
        if (!r || r.d <= 0) continue;
        if (ROOT_NEAR[kb]?.(A) && r.t - frames[bi].V.tJoint < ROOT_FREE[kb]) continue;
        keep('body', A, B, r.d, x, y, z);
      }
    }
    // Equipment.
    const J = { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) };
    const grips = Object.fromEntries(SIDES.map((s) => [s, gripFrom(J, s, new THREE.Vector3())]));
    for (const obj of props) {
      try { placeProp(obj, J); } catch { continue; }
      obj.updateMatrixWorld(true);
      const spec = obj.userData.spec;
      if (spec.type === 'mat') continue; // tested as the floor
      obj.traverse((o) => {
        if (!o.isMesh || !visibleChain(o)) return;
        const label = gearLabel(o, obj);
        const kind = LINE_MATS.has(o.material) || LINE_NAMES.has(partName(o, obj)) ? 'line' : 'gear';
        sampleMesh(o, box, (x, y, z) => {
          const cands = cellOf(grid, x, y, z);
          if (!cands) return;
          for (const bi of cands) {
            const B = BONES[bi], kb = kindOf(B);
            const r = depthIn(frames[bi], x, y, z);
            if (!r || r.d <= 0) continue;
            if ((kb === 'hand' || kb === 'fingers') && grips[sideOf(B)].distanceTo(_t[1].set(x, y, z)) < GRIP_FREE) continue;
            keep(kind, B, label, r.d, x, y, z);
          }
        });
      });
      // Pad boxes: is a body point inside the box (a limb may be left inside the pad).
      obj.traverse((o) => {
        if (!o.userData.box || !visibleChain(o)) return;
        const { size, center } = o.userData.box;
        const inv = o.matrixWorld.clone().invert();
        const label = `${spec.type}:${o.name || 'box'}`;
        for (let i = 0; i < probe.n; i++) {
          const l = _t[2].set(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]).applyMatrix4(inv);
          let d = Infinity;
          for (let c = 0; c < 3; c++) d = Math.min(d, size[c] / 2 - Math.abs(l.getComponent(c) - center[c]));
          if (d <= 0) continue;
          const B = BONES[probe.bone[i]];
          if ((kindOf(B) === 'hand' || kindOf(B) === 'fingers') && grips[sideOf(B)].distanceTo(_t[1].set(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2])) < GRIP_FREE) continue;
          keep('gear', B, label, d, pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2], true);
        }
      });
    }
    // Hull candidates are verified with the real body points: is the point really inside the body (surrounded in every direction).
    const pgrid = pointGrid(pts);
    for (const l of local.values()) {
      const excl = l.kind === 'body' ? EXCLUDE[BI[l.a]] : null;
      let best = l.ex;
      for (const q of l.cand) {
        stats.tried++;
        if (best && best[0] >= q[0]) break;
        if (enclosed(pts, pgrid, q[1], q[2], q[3], excl) >= DIRS.length - MISS) { best = q; stats.kept++; break; }
      }
      if (best) note(l.kind, l.a, l.b, best[0], ph, best[1], best[2], best[3]);
    }
  }
  const events = [...pairs.values()].filter((e) => e.hits.size > 0)
    .map((e) => ({ kind: e.kind, a: e.a, b: e.b, depth: e.depth, phase: e.phase, phases: e.hits.size, at: e.at.map((v) => Math.round(v * 1000) / 1000) }))
    .sort((p, q) => q.depth - p.depth);
  return { id, events, checked: stats };
}

/** Close-up region (qa fit) from the bone. */
export function fitOf(a, b) {
  const k = kindOf(a);
  if (b === 'floor') return { hand: 'hands', fingers: 'hands', foot: 'feet', shin: 'feet', head: 'head', neck: 'head' }[k] ?? 'body';
  return { hand: 'hands', fingers: 'hands', forearm: 'arms', upperarm: 'arms', clavicle: 'arms', foot: 'feet', shin: 'feet', head: 'head', neck: 'head', pelvis: 'torso', spine: 'torso', chest: 'torso', thigh: 'body' }[k] ?? 'body';
}
export const qaUrl = (id, e) => `http://localhost:5173/?qa=${id}&t=${+e.phase.toFixed(4)}&fit=${fitOf(e.a, e.b)}`;
const KIND_LABEL = { gear: 'body–equipment', line: 'body–cable/band', body: 'body–body', floor: 'below floor' };
const pairText = (e) => (e.kind === 'body' ? `${boneName(e.a)} → ${boneName(e.b)}` : `${boneName(e.a)} ↔ ${e.b}`);
const cm = (d) => (d * 100).toFixed(1);
/** Severity: deep (≥ 4 cm, visibly passes through), medium (2.5–4 cm), shallow (< 2.5 cm; may be hull margin and tissue compression). */
export const severity = (d) => (d >= 0.04 ? 'deep' : d >= 0.025 ? 'medium' : 'shallow');

/** The whole catalog. */
export async function scanAll({ ids = Object.keys(catalog), phases = PHASES, log = () => {} } = {}) {
  await prepareBody();
  const out = [];
  for (const id of ids) {
    const t = Date.now();
    out.push(await scanMotion(id, { phases }));
    log(`${id} ${Date.now() - t} ms`);
  }
  return out;
}

/** Markdown report. */
export function report(results, { phases = PHASES, seconds } = {}) {
  const bad = results.filter((r) => r.events.length);
  const ranked = bad.map((r) => ({ ...r, worst: r.events[0] })).sort((p, q) => q.worst.depth - p.worst.depth);
  const L = [];
  L.push('# Collision scan (body–equipment, body–body, floor)', '');
  L.push(`Generated by: \`node tools/collision-scan.mjs\` (deterministic; ${phases} phases: 0, 1/${phases} … ${phases - 1}/${phases}${seconds ? `; duration ${seconds} s` : ''}). Manual edits are lost on regeneration.`, '');
  L.push(`Exercises scanned: **${results.length}** · with errors: **${bad.length}** · pattern not generated: ${results.filter((r) => r.error).length}`, '');
  L.push('## Measure and thresholds', '');
  L.push('- **Body volume**: for each bone an around-axis hull from the skin-weighted model vertices (1 cm slice × 10° angle, outermost vertex). Penetration = hull radius − point distance from the axis. The hull slightly fills concave places (e.g. armpit, palm): small values may be soft tissue contact.');
  L.push(`- **Body–equipment**: the visible equipment surface is sampled every 1 cm; a point inside a hull is penetration. Pad boxes are also tested in reverse. Error threshold **> ${cm(LIMITS.gear)} cm** for hard equipment (tissue compression when sitting / leaning), **> ${cm(LIMITS.line)} cm** for cable / band / rope.`);
  L.push(`- **Palm–grip**: in the hand and finger hulls, equipment points closer than ${cm(GRIP_FREE)} cm to that hand's palm grip point don't count (the held handle).`);
  L.push(`- **Floor**: body point **> ${cm(LIMITS.floor)} cm** below the floor (top of the mat if there is one, y = 1 cm).`);
  L.push(`- **Body–body**: a posed vertex of bone A **> ${cm(LIMITS.body)} cm** inside the hull of B. Untested pairs: joint neighbours (e.g. forearm–upper arm, thigh–shin), within the trunk (pelvis–lower back–chest–neck–head, except head–chest), shoulder girdle–trunk/upper arm, upper arm–chest, thigh–pelvis. Root region: the ${cm(ROOT_FREE.upperarm)} cm of the upper arm from the shoulder and ${cm(ROOT_FREE.thigh)} cm of the thigh from the hip are not tested against lower back/pelvis/neck (for the thigh, the other thigh).`);
  L.push('- **Pair counting**: a pair\'s "phases" column is the number of phases over the threshold / total phases; depth is from the worst phase.', '');
  const tried = results.reduce((n, r) => n + (r.checked?.tried ?? 0), 0), kept = results.reduce((n, r) => n + (r.checked?.kept ?? 0), 0);
  L.push('## False alarm filtering', '');
  L.push(`- **Inside check**: since the hull fills concave hollows (groin, armpit, between fingers), every candidate point in a hull is checked against the posed body points: thin rays in 26 directions (radius max(0.8 cm, distance × tan 8°)) must hit the body within ${cm(ENCLOSE_R)} cm, at most ${MISS} directions may be empty (in body–body, A itself and its neighbours don't count). This scan checked ${tried} candidates and confirmed ${kept}; unconfirmed pair phases were not counted. Floor and pad box are exact geometry: no check.`);
  L.push('- **Self check**: the bind pose (arms at the sides) has no events (only sole 0.2 cm); a dumbbell held in both hands in the bind pose passes through the groin and is caught (tools/tests/collision-scan.test.mjs).');
  L.push('- **Examples checked** (with numbers): dumbbell_sumo_squat phase 0.5 — the dumbbell head is within 5 cm of the pelvis joint, body within 3–10 cm in 25 of 26 directions (real); hack_squat back pad and preacher pad pass 2–3 cm from the chest joint (real); sissy_squat heel rises 45° but the ankle stays at bind height: toes 10 cm below the floor (real); walking_lunge rear toes 12 cm below (real). Filter rules: both hands gripping the same equipment (fingers overlap: hand–hand pair not tested), the frame of the cable D handle (hard equipment, threshold 1.5 cm; the first version counted it as cable and gave false alarms), palm–grip.');
  L.push('- **Shallow (< 2.5 cm) events**: mostly back pad / seat / foot plate contact (shoulder girdle ↔ pad 2.0 cm, pelvis ↔ seat 2.0 cm, sole ↔ rubber 2.0 cm). The hull takes the outermost vertex of a bin, so it measures ~0.5 cm too much; these are not a fix priority.');
  L.push('- **Machines**: src/motion/machines.js is being changed separately; `machine[...]` rows may differ in the next scan.', '');
  L.push('URL: `?qa=<id>&t=<phase>&fit=<region>` 6-angle visual review image.', '');
  L.push('## Ranked list (worst event per exercise, deepest first)', '');
  const sev = (k) => ranked.filter((r) => severity(r.worst.depth) === k).length;
  L.push(`Severity (by the exercise's worst event): deep ≥ 4 cm: **${sev('deep')}** · medium 2.5–4 cm: **${sev('medium')}** · shallow < 2.5 cm: **${sev('shallow')}** (shallow ones are mostly sitting / leaning contact or hull margin; look at the deep ones first).`, '');
  L.push('| # | exercise | severity | type | pair | cm | phase | phases held | other pairs | note | URL |', '|---|---|---|---|---|---|---|---|---|---|---|');
  ranked.forEach((r, i) => {
    const w = r.worst;
    L.push(`| ${i + 1} | \`${r.id}\` | ${severity(w.depth)} | ${KIND_LABEL[w.kind]} | ${pairText(w)} | ${cm(w.depth)} | ${+w.phase.toFixed(4)} | ${w.phases}/${phases} | ${r.events.length - 1} | ${IN_PROGRESS[r.id] ?? ''} | ${qaUrl(r.id, w)} |`);
  });
  L.push('', '## All pairs per exercise', '');
  for (const r of ranked) {
    L.push(`### ${r.id}${IN_PROGRESS[r.id] ? ` — ${IN_PROGRESS[r.id]}` : ''}`, '');
    for (const e of r.events.slice(0, 12)) L.push(`- ${KIND_LABEL[e.kind]}: ${pairText(e)} — **${cm(e.depth)} cm**, phase ${+e.phase.toFixed(4)}, in ${e.phases}/${phases} phases · ${qaUrl(r.id, e)}`);
    if (r.events.length > 12) L.push(`- … ${r.events.length - 12} more pairs (collision-scan.json)`);
    L.push('');
  }
  const errs = results.filter((r) => r.error);
  if (errs.length) { L.push('## Patterns not generated', ''); for (const r of errs) L.push(`- \`${r.id}\`: ${r.error}`); L.push(''); }
  L.push('## Clean', '', results.filter((r) => !r.events.length && !r.error).map((r) => `\`${r.id}\``).join(', '), '');
  return L.join('\n');
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === (await import('node:path')).resolve(process.argv[1]);
if (isMain) {
  process.chdir(ROOT);
  const only = process.argv.slice(2);
  const t0 = Date.now();
  const results = await scanAll({ ids: only.length ? only : undefined, log: only.length ? console.log : () => {} });
  const seconds = Math.round((Date.now() - t0) / 1000);
  if (only.length) {
    for (const r of results) {
      console.log(`\n${r.id}${r.error ? ` ERROR ${r.error}` : ''}`);
      for (const e of r.events) console.log(`  ${KIND_LABEL[e.kind].padEnd(19)} ${pairText(e).padEnd(48)} ${cm(e.depth).padStart(5)} cm  phase ${e.phase.toFixed(3)}  ${e.phases}/${PHASES}  @${e.at.join(',')}`);
    }
  } else {
    mkdirSync('reports', { recursive: true });
    writeFileSync('reports/collision-scan.md', report(results, { seconds }));
    writeFileSync('reports/collision-scan.json', JSON.stringify(results.map((r) => ({ id: r.id, error: r.error, events: r.events.map((e) => ({ ...e, depth: Math.round(e.depth * 1000) / 1000 })) })), null, 1));
    const bad = results.filter((r) => r.events.length).length;
    console.log(`${results.length} exercises scanned, collisions in ${bad}; ${seconds} s → reports/collision-scan.md`);
  }
}
