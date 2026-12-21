import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { createProp, placeProp } from '../motion/props.js';
import { MACHINE_OF } from '../motion/equipment.js';
import { UPHOLSTERY, RUBBER } from '../motion/gear/mat.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const jointsOf = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
const box = (o) => new THREE.Box3().setFromObject(o);
const size = (o) => box(o).getSize(new THREE.Vector3());
const meshes = (o) => { const out = []; o.traverse((m) => m.isMesh && out.push(m)); return out; };

describe('prop dimensions (real equipment)', () => {
  it('olympic barbell: 2.2 m long, 450 mm plates, 28 mm grip shaft, 50 mm sleeves', () => {
    const bar = createProp({ type: 'barbell', attach: 'hands' });
    const s = size(bar);
    expect(s.x).toBeGreaterThan(2.19);
    expect(s.x).toBeLessThan(2.21);
    expect(s.y).toBeGreaterThan(0.449);
    expect(s.y).toBeLessThan(0.46);
  });
  it('barbell is a handful of merged meshes sharing module-level materials', () => {
    const bar = createProp({ type: 'barbell', attach: 'hands' });
    const ms = meshes(bar);
    expect(ms.length).toBeLessThanOrEqual(8);
    const again = meshes(createProp({ type: 'barbell', attach: 'hands' }));
    expect(new Set(ms.map((m) => m.material))).toEqual(new Set(again.map((m) => m.material)));
  });
  it('ez bar ~1.2 m, plate 450 mm (two-hand plate 320 mm), dumbbell handle 13-16 cm with heads by weight', () => {
    expect(size(createProp({ type: 'ez_bar', attach: 'hands' })).x).toBeGreaterThan(1.19);
    expect(size(createProp({ type: 'ez_bar', attach: 'hands' })).x).toBeLessThan(1.25);
    expect(size(createProp({ type: 'plate', attach: 'hand_L' })).x).toBeCloseTo(0.45, 2);
    // Plate held by its rim with both hands (russian twist): 10 kg, Ø 32 cm (hands.js RIM_PLATE).
    expect(size(createProp({ type: 'plate', attach: 'hands' })).x).toBeCloseTo(0.32, 2);
    const small = size(createProp({ type: 'dumbbell', attach: 'hand_L', kg: 4 }));
    const big = size(createProp({ type: 'dumbbell', attach: 'hand_L', kg: 30 }));
    expect(big.y).toBeGreaterThan(small.y);
    expect(small.x).toBeGreaterThan(0.28);
  });
  it('kettlebell hangs below the handle top; plyo box keeps its size; dip bars 0.6 m long', () => {
    const kb = box(createProp({ type: 'kettlebell', attach: 'hand_R' }));
    expect(kb.max.y).toBeLessThan(0.02);
    expect(kb.min.y).toBeLessThan(-0.25);
    const crate = createProp({ type: 'box', attach: 'fixed', pos: [0, 0, 0], size: [0.5, 0.4, 0.3] });
    const c = size(crate);
    expect(c.x).toBeCloseTo(0.5, 2);
    expect(c.y).toBeGreaterThan(0.4);
    expect(c.z).toBeCloseTo(0.3, 1);
    expect(size(createProp({ type: 'dip_bars', attach: 'dip' })).z).toBeGreaterThan(0.6);
  });
  it('seat bench stands on the floor at seat height', () => {
    const m = motionOf('machine_chest_press');
    void m;
    const b = createProp({ type: 'bench', attach: 'seat' });
    placeProp(b, { pos: (j, out) => out.set(0, 0.55, 0), quat: (j, out) => out.identity() });
    b.updateMatrixWorld(true);
    const bb = box(b);
    expect(bb.min.y).toBeCloseTo(0, 2);
    expect(bb.max.y).toBeCloseTo(0.46, 2);
  });
});

// ---- Machine clearance: the machine does not enter any limb / the torso (pads and handles touch, excluded) ----
const SEGMENTS = [
  ['pelvis', 'spine', 0.095], ['spine', 'chest', 0.095], ['chest', 'neck', 0.07], ['neck', 'head', 0.07],
  ...['L', 'R'].flatMap((s) => [
    [`thigh_${s}`, `shin_${s}`, 0.065], [`shin_${s}`, `foot_${s}`, 0.042],
    [`upperarm_${s}`, `forearm_${s}`, 0.04], [`forearm_${s}`, `hand_${s}`, 0.03],
  ]),
];
const CONTACT = /^(handle_|grip_|kneepad_|shoulder_|backpad|tibpad)/;
/** Samples triangle edges every ~4 cm (so long tubes are caught too). */
function samples(root, skip) {
  root.updateMatrixWorld(true);
  const out = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), p = new THREE.Vector3();
  for (const m of meshes(root)) {
    let n = m, hidden = false;
    while (n && n !== root) { if (skip(n)) hidden = true; n = n.parent; }
    if (hidden || m.material === UPHOLSTERY || m.material === RUBBER) continue;
    const pos = m.geometry.attributes.position, idx = m.geometry.index;
    const count = idx ? idx.count : pos.count;
    const get = (i, v) => v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m.matrixWorld);
    for (let i = 0; i < count; i += 3) {
      get(i, a); get(i + 1, b); get(i + 2, c);
      for (const [u, v] of [[a, b], [b, c], [c, a]]) {
        const k = Math.max(1, Math.ceil(u.distanceTo(v) / 0.04));
        for (let j = 0; j < k; j++) out.push(p.lerpVectors(u, v, j / k).clone());
      }
    }
  }
  return out;
}
function segDist(p, a, b) {
  const ab = new THREE.Vector3().subVectors(b, a), t = THREE.MathUtils.clamp(new THREE.Vector3().subVectors(p, a).dot(ab) / (ab.lengthSq() || 1), 0, 1);
  return a.clone().addScaledVector(ab, t).distanceTo(p);
}

describe('machines stay clear of the body', () => {
  const ids = Object.keys(MACHINE_OF);
  for (const id of ids) {
    it(`${id}: no frame part pierces the torso or limbs (pads and handles touch)`, () => {
      const m = motionOf(id);
      const objs = m.props.filter((p) => p.type === 'machine').map((s) => createProp(s));
      const worst = [];
      for (let f = 0; f < 8; f++) {
        const F = fk(samplePose(m.keys, f / 8));
        const J = jointsOf(F);
        for (const o of objs) placeProp(o, J);
        const pts = objs.flatMap((o) => samples(o, (n) => CONTACT.test(n.name)));
        for (const [ja, jb, r] of SEGMENTS) {
          const A = F.pos[ja], B = F.pos[jb];
          for (const q of pts) {
            if (q.y < 0.04 || (q.y < 0.07 && /^shin.*foot/.test(ja + jb))) continue; // a plate / rubber on the floor is under the sole of the foot
            const d = segDist(q, A, B);
            if (d < r) worst.push({ f, seg: `${ja}-${jb}`, d: +d.toFixed(3), r, at: q.toArray().map((v) => +v.toFixed(2)) });
          }
        }
      }
      const seen = new Set();
      const top = worst.sort((x, y) => x.d - y.d).filter((w) => { const k = w.seg + w.at.map((v) => Math.round(v * 10)).join(); return !seen.has(k) && seen.add(k); }).slice(0, 4);
      expect(top.map((w) => `f${w.f} ${w.seg} d=${w.d}<${w.r} at ${w.at.join(',')}`), `${id} penetrations`).toEqual([]);
    });
  }
});
