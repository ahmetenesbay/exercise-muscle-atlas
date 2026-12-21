// A one-hand load (dumbbell, kettlebell, plate) carried in an arm hanging at the side stays right beside the thigh: at the closest moment there is a 0.5–3.5 cm gap between the load's inner face
// and the thigh / hip surface (in reality the arm hangs vertically, the load almost touches the thigh; visual review dumbbell_shrug #1, suitcase_carry #1:
// dumbbell ~9–13 cm out from the thigh, arm ~15° open at the shoulder). A plate pinched in one hand hangs vertically by gravity: its face parallel to the thigh
// (normal horizontal and sideways), its centre below the palm (visual review plate_pinch #1, #2: plate tilted 55°, sticking outwards).
// The gap is measured from the model's real muscle surface (linear skin; tests/helpers/body-model.js).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { hangsBeside } from '../motion/hands.js';
import { createProp, placeProp } from '../motion/props.js';
import { loadBody, skinMatrices, skin } from './helpers/body-model.js';

const R2D = 180 / Math.PI;
const N = 8;
const ids = Object.keys(catalog);
const built = new Map();
const motionOf = (id) => built.get(id) ?? built.set(id, PATTERNS[catalog[id].pattern](catalog[id].params, id)).get(id);
const J = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
const SIDE_LOADS = new Set(['dumbbell', 'kettlebell', 'plate']);

/** One-hand loads in the hand of an arm hanging at the side at every key: { id, s, spec }. */
function sideLoads() {
  const out = [];
  for (const id of ids) {
    const m = motionOf(id);
    const keys = m.keys.map((k) => fk(k));
    for (const spec of m.props) {
      if (!SIDE_LOADS.has(spec.type) || (spec.attach !== 'hand_L' && spec.attach !== 'hand_R')) continue;
      const s = spec.attach.slice(-1);
      if (keys.every((F) => hangsBeside(F, s))) out.push({ id, s, spec });
    }
  }
  return out;
}

/** World vertices of the implement. */
function propVerts(obj) {
  obj.updateMatrixWorld(true);
  const out = [];
  obj.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld));
  });
  return out;
}

const BIN = 0.02;
/**
 * Lateral gap (m; negative: load inside the leg) between the load and the thigh / hip / shin surface of the same side. In the pelvis frame, the outermost
 * point of the leg surface in 2 cm cells of (y, z); each load vertex is compared with the outermost of its own and neighbouring cells.
 */
function sideGap(body, F, s, verts) {
  const mats = skinMatrices(F, body.jointOf);
  const inv = F.quat.pelvis.clone().invert(), o = F.pos.pelvis;
  const sg = s === 'L' ? 1 : -1;
  const local = (v) => v.clone().sub(o).applyQuaternion(inv);
  const legJ = new Set([`thigh_${s}`, `shin_${s}`, 'pelvis']);
  const outer = new Map();
  const key = (y, z) => `${Math.floor(y / BIN)},${Math.floor(z / BIN)}`;
  const v = new THREE.Vector3();
  for (const mesh of body.meshes) {
    if (mesh.kind === 'bone') continue;
    const P = skin(mesh, mats);
    for (let i = 0; i < P.length / 3; i++) {
      let bw = 0, bj = -1;
      for (let c = 0; c < 4; c++) if (mesh.skinWeight[i * 4 + c] > bw) { bw = mesh.skinWeight[i * 4 + c]; bj = mesh.skinIndex[i * 4 + c]; }
      if (!legJ.has(body.jointOf[bj])) continue;
      const l = local(v.fromArray(P, i * 3));
      const lat = sg * l.x;
      if (lat < 0.03) continue;
      const k = key(l.y, l.z);
      if (!(outer.get(k) >= lat)) outer.set(k, lat);
    }
  }
  let gap = Infinity;
  for (const w of verts) {
    const l = local(w);
    const by = Math.floor(l.y / BIN), bz = Math.floor(l.z / BIN);
    for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const m = outer.get(`${by + dy},${bz + dz}`);
      if (m !== undefined) gap = Math.min(gap, sg * l.x - m);
    }
  }
  return gap;
}

describe('a load carried at the side hangs beside the thigh', () => {
  const list = sideLoads();

  it('the rule sees the side carries', () => {
    const has = (id, s) => list.some((h) => h.id === id && h.s === s);
    for (const id of ['dumbbell_shrug', 'farmers_walk', 'plate_pinch', 'walking_lunge']) expect(has(id, 'L') && has(id, 'R'), id).toBe(true);
    expect(has('suitcase_carry', 'R')).toBe(true);
  }, 60000);

  it('a plate pinched in one hand hangs vertically: normal level (±15°) and across the thigh (±15°), centre under the hand', () => {
    const bad = [];
    const plates = ids.flatMap((id) => motionOf(id).props.filter((p) => p.type === 'plate' && /^hand_[LR]$/.test(p.attach)).map((spec) => ({ id, spec })));
    expect(plates.length).toBeGreaterThan(0);
    for (const { id, spec } of plates) {
      const m = motionOf(id), s = spec.attach.slice(-1);
      const obj = createProp(spec);
      for (let i = 0; i < N; i++) {
        const F = fk(samplePose(m.keys, i / N));
        placeProp(obj, J(F));
        const n = new THREE.Vector3(0, 0, 1).applyQuaternion(obj.quaternion);
        const tilt = Math.asin(Math.min(1, Math.abs(n.y))) * R2D;
        const side = new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat.pelvis);
        const across = Math.acos(Math.min(1, Math.abs(n.dot(side)))) * R2D;
        const hand = F.pos[`hand_${s}`], c = obj.position;
        const off = Math.hypot(c.x - hand.x, c.z - hand.z);
        if (tilt > 15 || across > 15 || off > 0.07 || hand.y - c.y < 0.2) {
          bad.push(`${id} ${s} t=${(i / N).toFixed(2)}: tilt ${tilt.toFixed(0)}°, across ${across.toFixed(0)}°, centre ${(off * 100).toFixed(0)} cm aside, ${((hand.y - c.y) * 100).toFixed(0)} cm below`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  // Closest moment: in patterns where the leg moves (lunge, step-up, walking) the thigh moves fore and aft away from the still hanging load; the load is near it
  // not at every phase but when it passes beside the thigh. In standing holds (shrug, plate, suitcase) the gap is ~constant over the phases.
  it('the load comes within 0.5–3.5 cm of the thigh and never into it (no gap of a dumbbell width)', async () => {
    const body = await loadBody();
    const bad = [];
    for (const { id, s, spec } of list) {
      const m = motionOf(id), obj = createProp(spec);
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < N; i++) {
        const F = fk(samplePose(m.keys, i / N));
        placeProp(obj, J(F));
        const g = sideGap(body, F, s, propVerts(obj));
        lo = Math.min(lo, g); hi = Math.max(hi, g);
      }
      if (lo < 0.005 || lo > 0.035) bad.push(`${id} ${s} ${spec.type}: gap ${(lo * 100).toFixed(1)}–${(hi * 100).toFixed(1)} cm`);
    }
    expect(bad).toEqual([]);
  }, 120000);
});
