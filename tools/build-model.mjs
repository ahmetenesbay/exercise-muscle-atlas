// Z-Anatomy FBX → public/model/body.glb + manifest.json
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplifyPrimitive, meshopt, prune, dedup } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { MUSCLES, TENDONS, classifyMuscle, classifyTendon, requiredKeysMissing } from './lib/muscle-map.mjs';
import { resolveSide, isSkeletonMesh, muscleMeshName, flipTriangleWinding, dropTriangles, splitAdductorMagnus } from './lib/mesh-rules.mjs';
import { JOINTS, boneSegment, jointCenters, transferWeights } from './lib/rig.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(root, 'public', 'model');
const MUSCLE_RATIO = Number(process.env.MUSCLE_RATIO ?? 1);
const BONE_RATIO = Number(process.env.BONE_RATIO ?? 0.6);
const TENDON_RATIO = 0.5;
const MAX_BYTES = 10 * 1024 * 1024;

const silence = console.warn;
function loadFbx(file) {
  const buf = readFileSync(join(root, 'data', 'za', file));
  console.warn = () => {};
  try {
    const obj = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
    obj.updateMatrixWorld(true);
    return obj;
  } finally {
    console.warn = silence;
  }
}

/** Position-only geometry, moved to world coordinates. */
function bakedPositions(mesh) {
  const g = new THREE.BufferGeometry();
  const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
  g.setAttribute('position', src.attributes.position.clone());
  g.applyMatrix4(mesh.matrixWorld);
  // In mirrored (negative scale) meshes the triangle winding is reversed; fix it.
  if (mesh.matrixWorld.determinant() < 0) flipTriangleWinding(g.attributes.position.array);
  return g;
}

function mirrorX(geom) {
  const g = geom.clone();
  g.scale(-1, 1, 1);
  flipTriangleWinding(g.attributes.position.array);
  return g;
}

console.log('Reading FBX…');
const musclesFbx = loadFbx('MuscularSystem100.fbx');
const bonesFbx = loadFbx('SkeletalSystem100.fbx');

// 1) Group the muscles
const groups = new Map(); // `${key}__${side}` → {key, side, region, geoms, sources}
musclesFbx.traverse((o) => {
  if (!o.isMesh) return;
  const c = classifyMuscle(o.name);
  if (!c) return;
  const g = bakedPositions(o);
  g.computeBoundingBox();
  const cx = (g.boundingBox.min.x + g.boundingBox.max.x) / 2;
  const side = resolveSide(c.side, cx);
  const id = `${c.key}__${side}`;
  if (!groups.has(id)) groups.set(id, { key: c.key, side, region: c.region, geoms: [], sources: [] });
  groups.get(id).geoms.push(g);
  groups.get(id).sources.push(o.name);
});

// Tendons and sheets (not clickable)
const tendonGroups = new Map();
musclesFbx.traverse((o) => {
  if (!o.isMesh) return;
  const t = classifyTendon(o.name);
  if (!t) return;
  const id = `${t.key}__${t.side}`;
  if (!tendonGroups.has(id)) tendonGroups.set(id, { ...t, geoms: [] });
  tendonGroups.get(id).geoms.push(bakedPositions(o));
});

// Trim the sheet (aponeurosis) of the abdominal obliques that covers the front of the rectus abdominis:
// otherwise a user clicking the six-pack selects the oblique.
{
  const rect = new THREE.Box3();
  for (const side of ['L', 'R']) for (const g of groups.get(`rectus_abdominis__${side}`)?.geoms ?? []) { g.computeBoundingBox(); rect.union(g.boundingBox); }
  const halfWidth = Math.max(Math.abs(rect.min.x), Math.abs(rect.max.x)) - 0.3;
  const front = rect.min.z + (rect.max.z - rect.min.z) * 0.5;
  let dropped = 0;
  for (const key of ['external_oblique', 'internal_oblique', 'transversus_abdominis']) {
    for (const side of ['L', 'R']) {
      const grp = groups.get(`${key}__${side}`);
      if (!grp) continue;
      grp.geoms = grp.geoms.map((g) => {
        const before = g.attributes.position.count;
        const kept = dropTriangles(g.attributes.position.array, (x, y, z) => Math.abs(x) < halfWidth && z > front && y > rect.min.y && y < rect.max.y);
        dropped += (before - kept.length / 3) / 3;
        const ng = new THREE.BufferGeometry();
        ng.setAttribute('position', new THREE.BufferAttribute(kept, 3));
        return ng;
      });
    }
  }
  console.log(`triangles removed from the oblique aponeurosis: ${dropped}`);
}

// Adductor magnus is a single piece in the source: split it into the adductor part (including adductor minimus) and the hamstring part.
for (const side of ['L', 'R']) {
  const grp = groups.get(`adductor_magnus__${side}`);
  if (!grp) continue;
  groups.delete(`adductor_magnus__${side}`);
  const parts = { adductor: [], hamstring: [] };
  grp.geoms.forEach((g, i) => {
    if (grp.sources[i].startsWith('(Adductor_minimus)')) { parts.adductor.push(g); return; }
    const s = splitAdductorMagnus(g.attributes.position.array);
    for (const k of ['adductor', 'hamstring']) {
      const ng = new THREE.BufferGeometry();
      ng.setAttribute('position', new THREE.BufferAttribute(s[k], 3));
      parts[k].push(ng);
    }
  });
  for (const k of ['adductor', 'hamstring']) {
    const key = `adductor_magnus_${k}`;
    groups.set(`${key}__${side}`, { key, side, region: grp.region, geoms: parts[k], sources: grp.sources.map((s) => `${s} (${k} part)`) });
  }
}

// Mirror muscles that have only one side
const mirrored = [];
for (const m of MUSCLES) {
  const L = groups.get(`${m.key}__L`), R = groups.get(`${m.key}__R`), C = groups.get(`${m.key}__C`);
  if (C || (L && R) || (!L && !R)) continue;
  const have = L ?? R, other = L ? 'R' : 'L';
  groups.set(`${m.key}__${other}`, { ...have, side: other, geoms: have.geoms.map(mirrorX), sources: have.sources.map((s) => s + ' (mirrored)') });
  mirrored.push(`${m.key}→${other}`);
}

// 2) Bones
// Each bone vertex carries the index of the joint it is attached to in the `_joint` attribute.
const JOINT_INDEX = new Map(JOINTS.map((j, i) => [j.name, i]));
const boneGeoms = [];
const boneByName = new Map();
const unmappedBones = [];
bonesFbx.traverse((o) => {
  if (!(o.isMesh && isSkeletonMesh(o.name, o.parent?.name, o.geometry.attributes.position.count))) return;
  const seg = boneSegment(o.name, o.parent?.name);
  if (!seg) { unmappedBones.push(`${o.name} (${o.parent?.name})`); return; }
  const g = bakedPositions(o);
  g.setAttribute('_joint', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(JOINT_INDEX.get(seg)), 1));
  boneGeoms.push(g);
  boneByName.set(o.name, g);
});
if (unmappedBones.length) {
  console.error(`Bones without a skeleton part: ${unmappedBones.join(', ')}`);
  process.exit(3);
}

// 3) Scale and centre: cm → m, feet at y=0, torso at x=z=0
const all = new THREE.Box3();
for (const g of boneGeoms) { g.computeBoundingBox(); all.union(g.boundingBox); }
const offset = new THREE.Vector3((all.min.x + all.max.x) / 2, all.min.y, (all.min.z + all.max.z) / 2);
const toMeters = (g) => g.translate(-offset.x, -offset.y, -offset.z).scale(0.01, 0.01, 0.01);

// Joint centres (metres)
const centers = jointCenters(new Map([...boneByName].map(([name, g]) => {
  const src = g.attributes.position.array;
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 3) {
    out[i] = (src[i] - offset.x) * 0.01; out[i + 1] = (src[i + 1] - offset.y) * 0.01; out[i + 2] = (src[i + 2] - offset.z) * 0.01;
  }
  return [name, out];
})));
const missingJoints = JOINTS.filter((j) => !centers.has(j.name)).map((j) => j.name);
if (missingJoints.length) {
  console.error(`Joints whose centre could not be computed: ${missingJoints.join(', ')}`);
  process.exit(4);
}

// 4) glTF document
const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene('body');

function addMesh(name, geoms, ratio) {
  const merged = mergeVertices(toMeters(mergeGeometries(geoms, false)), 1e-4);
  const pos = doc.createAccessor().setType('VEC3').setArray(new Float32Array(merged.attributes.position.array)).setBuffer(buffer);
  const idx = doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(merged.index.array)).setBuffer(buffer);
  const prim = doc.createPrimitive().setAttribute('POSITION', pos).setIndices(idx);
  if (merged.attributes._joint) prim.setAttribute('_JOINT', doc.createAccessor().setType('SCALAR').setArray(new Float32Array(merged.attributes._joint.array)).setBuffer(buffer));
  const mesh = doc.createMesh(name).addPrimitive(prim);
  const node = doc.createNode(name).setMesh(mesh);
  scene.addChild(node);
  return { prim, ratio, node };
}

const prims = [];
const manifestMuscles = new Map();
for (const g of [...groups.values()].sort((a, b) => (a.key + a.side).localeCompare(b.key + b.side))) {
  prims.push(addMesh(muscleMeshName(g.key, g.side), g.geoms, MUSCLE_RATIO));
  if (!manifestMuscles.has(g.key)) manifestMuscles.set(g.key, { key: g.key, region: g.region, sides: [], sourceNames: [] });
  const e = manifestMuscles.get(g.key);
  e.sides.push(g.side);
  e.sourceNames.push(...g.sources);
}
for (const t of [...tendonGroups.values()].sort((a, b) => (a.key + a.side).localeCompare(b.key + b.side))) {
  prims.push(addMesh(`t__${t.key}__${t.side}`, t.geoms, TENDON_RATIO));
}
prims.push(addMesh('b__skeleton', boneGeoms, BONE_RATIO));

// 5) Missing-muscle check
const missing = requiredKeysMissing(new Set(manifestMuscles.keys()));
// A split muscle (adductor_magnus → two parts) is a single row in the table.
const notFound = MUSCLES.filter((m) => !manifestMuscles.has(m.key) && !manifestMuscles.has(`${m.key}_adductor`)).map((m) => m.key);

// 6) Simplify + compress
await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
await doc.transform(weld());
for (const { prim, ratio } of prims) simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio, error: 0.002 });

// 6b) Skin weights: bones 100% to their own joint, muscles transferred from nearby bones.
const setSkinAttrs = (prim, joints, weights) => {
  prim.setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(joints).setBuffer(buffer));
  prim.setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(weights).setBuffer(buffer));
};
const bonePrim = prims.at(-1).prim;
const bonePos = bonePrim.getAttribute('POSITION').getArray();
const boneJoint = Uint8Array.from(bonePrim.getAttribute('_JOINT').getArray());
{
  const n = boneJoint.length, J = new Uint8Array(n * 4), W = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { J[i * 4] = boneJoint[i]; W[i * 4] = 1; }
  setSkinAttrs(bonePrim, J, W);
  bonePrim.setAttribute('_JOINT', null);
}
{
  const musclePrims = prims.slice(0, -1).map((x) => x.prim);
  const arrays = musclePrims.map((pr) => pr.getAttribute('POSITION').getArray());
  const all = new Float32Array(arrays.reduce((s, a) => s + a.length, 0));
  let o = 0;
  for (const a of arrays) { all.set(a, o); o += a.length; }
  const t0 = Date.now();
  const { joints, weights } = transferWeights(all, bonePos, boneJoint);
  console.log(`skin weights: ${all.length / 3} vertices, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  let v = 0;
  musclePrims.forEach((pr, i) => {
    const n = arrays[i].length / 3;
    setSkinAttrs(pr, joints.slice(v * 4, (v + n) * 4), weights.slice(v * 4, (v + n) * 4));
    v += n;
  });
}

// 6c) Skeleton nodes + skin (joints have no rotation in the bind pose)
const jointNodes = new Map();
const ibm = new Float32Array(JOINTS.length * 16);
JOINTS.forEach((j, i) => {
  const w = centers.get(j.name);
  const p = j.parent ? centers.get(j.parent) : [0, 0, 0];
  const node = doc.createNode(`j__${j.name}`).setTranslation(w.map((x, k) => x - p[k]));
  if (j.parent) jointNodes.get(j.parent).addChild(node);
  else scene.addChild(node);
  jointNodes.set(j.name, node);
  ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -w[0], -w[1], -w[2], 1], i * 16);
});
const skin = doc.createSkin('body')
  .setSkeleton(jointNodes.get('pelvis'))
  .setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(ibm).setBuffer(buffer));
for (const j of JOINTS) skin.addJoint(jointNodes.get(j.name));
for (const { node } of prims) node.setSkin(skin);
await doc.transform(dedup(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
mkdirSync(OUT_DIR, { recursive: true });
const glbPath = join(OUT_DIR, 'body.glb');
await io.write(glbPath, doc);
const glbBytes = statSync(glbPath).size;

// For publishing: glTF JSON with buffers embedded as base64 (the artifact server does not serve .glb).
const { json, resources } = await io.writeJSON(doc);
for (const b of json.buffers ?? []) {
  if (!b.uri) continue;
  const data = resources[b.uri];
  b.uri = `data:application/octet-stream;base64,${Buffer.from(data).toString('base64')}`;
}
const jsonPath = join(OUT_DIR, 'body.gltf.json');
writeFileSync(jsonPath, JSON.stringify(json));
const jsonBytes = statSync(jsonPath).size;

const manifest = {
  muscles: [...manifestMuscles.values()].map((m) => ({ ...m, sides: m.sides.sort() })),
  tendons: TENDONS.map((t) => t.key).filter((k) => tendonGroups.has(`${k}__L`)),
  bones: ['skeleton'],
  joints: JOINTS.map((j) => j.name),
  stats: { muscleCount: manifestMuscles.size, meshCount: groups.size, joints: JOINTS.length, muscleRatio: MUSCLE_RATIO, boneRatio: BONE_RATIO, glbBytes, jsonBytes },
};
writeFileSync(join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');

console.log(`muscles: ${manifest.stats.muscleCount}, muscle meshes: ${groups.size}, bone parts: ${boneGeoms.length}`);
console.log(`mirrored: ${mirrored.length ? mirrored.join(', ') : 'none'}`);
console.log(`in the table but not in the data: ${notFound.length ? notFound.join(', ') : 'none'}`);
console.log(`body.glb: ${(glbBytes / 1024 / 1024).toFixed(2)} MB, body.gltf.json: ${(jsonBytes / 1024 / 1024).toFixed(2)} MB`);
if (missing.length) {
  console.error(`MISSING REQUIRED MUSCLES: ${missing.join(', ')}`);
  process.exit(1);
}
if (jsonBytes > MAX_BYTES) {
  console.error('body.gltf.json exceeds the 10 MB limit');
  process.exit(2);
}
