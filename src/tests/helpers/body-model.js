// For tests: reads the published model (public/model/body.glb) in Node and returns the muscle meshes in the bind
// pose as vertices in metres, triangles and skin weights. Posed vertices are computed with linear blend skinning
// as in the scene.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';
import { BIND_POS } from '../../motion/fk.js';
import { TWIST_JOINTS, withTwist, baseJoint } from '../../twist-bones.js';

let cache = null;

/**
 * @returns {Promise<{ jointOf: string[], meshes: { name: string, kind: 'muscle'|'tendon'|'bone', key: string|null, side: string|null,
 *   positions: Float32Array, index: Uint32Array, skinIndex: Uint16Array, skinWeight: Float32Array }[] }>}
 */
export async function loadBody() {
  if (cache) return cache;
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read('public/model/body.glb');
  const meshes = [];
  let jointOf = null;
  for (const node of doc.getRoot().listNodes().filter((n) => n.getMesh())) {
    const skin = node.getSkin();
    const joints = skin.listJoints();
    jointOf ??= joints.map((j) => j.getName().replace(/^j__/, ''));
    const ibm = skin.getInverseBindMatrices();
    const m0 = new THREE.Matrix4().fromArray(ibm.getElement(0, []));
    // In the bind pose the joint world matrix = translation(joint centre); vertex(m) = J0 · IBM0 · vertex.
    const toWorld = new THREE.Matrix4().makeTranslation(...BIND_POS[jointOf[0]]).multiply(m0);
    for (const prim of node.getMesh().listPrimitives()) {
      const P = prim.getAttribute('POSITION'), J = prim.getAttribute('JOINTS_0'), Wt = prim.getAttribute('WEIGHTS_0');
      const n = P.getCount();
      const positions = new Float32Array(n * 3), skinIndex = new Uint16Array(n * 4), skinWeight = new Float32Array(n * 4);
      const el = [], v = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        v.fromArray(P.getElement(i, el)).applyMatrix4(toWorld).toArray(positions, i * 3);
        J.getElement(i, el); for (let c = 0; c < 4; c++) skinIndex[i * 4 + c] = el[c];
        Wt.getElement(i, el); let s = 0; for (let c = 0; c < 4; c++) s += el[c];
        for (let c = 0; c < 4; c++) skinWeight[i * 4 + c] = el[c] / (s || 1);
      }
      const idx = prim.getIndices();
      const index = Uint32Array.from(idx ? idx.getArray() : [...Array(n).keys()]);
      const name = node.getMesh().getName() || node.getName();
      const mm = /^([mtb])__(.+?)(?:__([LRC]))?$/.exec(name);
      meshes.push({ name, kind: { m: 'muscle', t: 'tendon', b: 'bone' }[mm?.[1]] ?? 'bone', key: mm?.[2] ?? null, side: mm?.[3] ?? null, positions, index, skinIndex, skinWeight });
    }
  }
  // Like the scene's skeleton: upper arm helper bones (twist-bones.js) at the end of the joint list.
  jointOf = [...jointOf, ...TWIST_JOINTS];
  cache = { jointOf, meshes };
  return cache;
}

/**
 * Skin matrices from the joint world transforms (fk; upper arm helper bones via withTwist): vertex' = R_j (vertex − bind_j) + pos_j.
 * @param {{ pos: Record<string, THREE.Vector3>, quat: Record<string, THREE.Quaternion> }} F
 * @param {string[]} jointOf
 * @returns {THREE.Matrix4[]}
 */
export function skinMatrices(F, jointOf) {
  const T = withTwist(F);
  return jointOf.map((j) => { const b = BIND_POS[baseJoint(j)]; return new THREE.Matrix4().compose(T.pos[j], T.quat[j], new THREE.Vector3(1, 1, 1))
    .multiply(new THREE.Matrix4().makeTranslation(-b[0], -b[1], -b[2])); });
}

/** Linear skinning: posed vertices. */
export function skin(mesh, mats, out = new Float32Array(mesh.positions.length)) {
  const { positions: p, skinIndex: si, skinWeight: sw } = mesh;
  const e = mats.map((m) => m.elements);
  for (let i = 0; i < p.length / 3; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
    let ox = 0, oy = 0, oz = 0;
    for (let c = 0; c < 4; c++) {
      const w = sw[i * 4 + c];
      if (!w) continue;
      const m = e[si[i * 4 + c]];
      ox += w * (m[0] * x + m[4] * y + m[8] * z + m[12]);
      oy += w * (m[1] * x + m[5] * y + m[9] * z + m[13]);
      oz += w * (m[2] * x + m[6] * y + m[10] * z + m[14]);
    }
    out[i * 3] = ox; out[i * 3 + 1] = oy; out[i * 3 + 2] = oz;
  }
  return out;
}

/** Signed volume of a closed surface (approximate on an open surface; good enough for a ratio). */
export function volume(pos, index) {
  let v = 0;
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    v += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1])
       - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c])
       + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
  }
  return v / 6;
}

/** Surface area (meaningful on an open surface too). */
export function area(pos, index) {
  let s = 0;
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    s += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  }
  return s / 2;
}

/** The mesh's unique edges (vertex pairs). */
export function edges(index) {
  const seen = new Set(), out = [];
  for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = index[t + k], b = index[t + (k + 1) % 3];
    const key = a < b ? a * 4194304 + b : b * 4194304 + a;
    if (seen.has(key)) continue;
    seen.add(key); out.push(a, b);
  }
  return Uint32Array.from(out);
}

/** Fraction of edges whose length changes by more than the factor `limit` (stretched or shortened). */
export function stretch(p0, p1, E, limit = 1.6) {
  let bad = 0;
  const hi = limit * limit, lo = 1 / hi;
  for (let i = 0; i < E.length; i += 2) {
    const a = E[i] * 3, b = E[i + 1] * 3;
    const l0 = (p0[a] - p0[b]) ** 2 + (p0[a + 1] - p0[b + 1]) ** 2 + (p0[a + 2] - p0[b + 2]) ** 2;
    const l1 = (p1[a] - p1[b]) ** 2 + (p1[a + 1] - p1[b + 1]) ** 2 + (p1[a + 2] - p1[b + 2]) ** 2;
    const r = l1 / (l0 || 1e-12);
    if (r > hi || r < lo) bad++;
  }
  return bad / (E.length / 2);
}
