// Machine comparison C (2026-12-18; with ProsourceFit / Rogue / Titan / Body-Solid product dimensions). Common principle: equipment is not derived from
// the movement pose, it is built from real dimensions; the pose sits on the equipment.
//  - Dip bars 0.50–0.60 m apart (bars used to be derived from the hand x: 0.29 m, inside the shoulders); palms on top of the bars,
//    legs do not enter the uprights.
//  - Cable row station in one frame: seat, foot plate and tower joined on the floor by a single beam (used to be three separate pieces); full-faced plate.
//  - Foot plate on the back extension bench: soles press on the plate (there used to be only the ankle roller, soles in the air);
//    bench ~1.25 m (used to be 0.95 m).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { gripFrom } from '../motion/hands.js';
import { createProp, placeProp } from '../motion/props.js';
import { UPHOLSTERY } from '../motion/gear/mat.js';
import { eachVertex } from './helpers/body-verts.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const jointsOf = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
const N = 16;
const frames = (m) => Array.from({ length: N + 1 }, (_, f) => fk(samplePose(m.keys, f / N)));

describe('dip bars: real spacing, hands on the bars, legs clear of the posts', () => {
  for (const id of ['parallel_bar_dip', 'chest_dip']) {
    const m = motionOf(id), rig = m.props.find((p) => p.type === 'rig' && p.kind === 'dip');
    it(`${id}: bars are 0.50–0.60 m apart (ProsourceFit 0.50–0.67 m)`, () => {
      const gap = Math.abs(rig.bars[0][0] - rig.bars[1][0]);
      expect(gap).toBeGreaterThanOrEqual(0.5);
      expect(gap).toBeLessThanOrEqual(0.6);
    });
    it(`${id}: the grips stay on the bar axes in every phase (≤ 1.5 cm sideways)`, () => {
      for (const [i, F] of frames(m).entries()) {
        const J = jointsOf(F);
        for (const [k, s] of [[0, 'L'], [1, 'R']]) {
          const g = gripFrom(J, s, new THREE.Vector3());
          expect(Math.abs(g.x - rig.bars[k][0]), `phase ${i}/${N} ${s} grip off the bar (m)`).toBeLessThanOrEqual(0.015);
        }
      }
    });
    it(`${id}: no leg vertex inside the bar posts`, async () => {
      const len = rig.len ?? 0.6, posts = rig.bars.flatMap(([x, , z]) => [-1, 1].map((f) => [x, z + f * (len / 2 - 0.04)]));
      for (const [i, F] of frames(m).entries()) {
        if (i % 4) continue;
        let worst = Infinity;
        await eachVertex(F, (x, y, z, mesh, j) => {
          if (!/^(thigh|shin|foot)_/.test(j)) return;
          for (const [px, pz] of posts) worst = Math.min(worst, Math.hypot(x - px, z - pz));
        });
        expect(worst, `phase ${i}/${N}: leg to post axis (m; post radius 0.03)`).toBeGreaterThan(0.04);
      }
    });
  }
});

describe('seated cable row: one machine frame', () => {
  for (const id of ['seated_cable_row', 'wide_grip_seated_cable_row']) {
    it(`${id}: seat, foot plate and tower stand on one continuous floor frame`, () => {
      const m = motionOf(id), F = fk(m.keys[0]), J = jointsOf(F);
      const fixed = m.props.filter((p) => ['station', 'foot_plate', 'bench'].includes(p.type)).map((p) => createProp(p));
      expect(fixed.length, 'station + foot plate + seat').toBe(3);
      const spans = [];
      const v = new THREE.Vector3();
      for (const o of fixed) {
        placeProp(o, J);
        o.updateMatrixWorld(true);
        o.traverse((n) => {
          if (!n.isMesh || n.material === UPHOLSTERY) return;
          const pos = n.geometry.attributes.position;
          let lo = Infinity, hi = -Infinity;
          for (let k = 0; k < pos.count; k++) {
            v.fromBufferAttribute(pos, k).applyMatrix4(n.matrixWorld);
            if (v.y > 0.1 || Math.abs(v.x) > 0.4) continue;
            lo = Math.min(lo, v.z); hi = Math.max(hi, v.z);
          }
          if (hi > lo) spans.push([lo, hi]);
        });
      }
      spans.sort((a, b) => a[0] - b[0]);
      const seatZ = F.pos.pelvis.z, tower = m.props.find((p) => p.type === 'station').column[1];
      let reach = spans[0][0], gap = 0;
      expect(reach, 'floor frame starts behind the seat').toBeLessThan(seatZ);
      for (const [lo, hi] of spans) { if (lo > reach) gap = Math.max(gap, lo - reach); reach = Math.max(reach, hi); if (reach >= tower) break; }
      expect(reach, 'floor frame reaches the tower').toBeGreaterThanOrEqual(tower);
      expect(gap, 'largest floor gap between seat and tower (m)').toBeLessThanOrEqual(0.05);
    });
  }
});

describe('back extension: feet on a foot plate, bench of real length', () => {
  const m = motionOf('back_extension');
  const spec = m.props.find((p) => p.type === 'hyper');
  it('the soles rest on the foot plate in every phase', async () => {
    expect(spec.footPlate, 'foot plate').toBeTruthy();
    const P = new THREE.Vector3(...spec.footPlate.point), n = new THREE.Vector3(...spec.footPlate.normal);
    for (const [i, F] of frames(m).entries()) {
      if (i % 4) continue;
      const low = { L: Infinity, R: Infinity };
      await eachVertex(F, (x, y, z, mesh, j) => {
        if (!/^foot_/.test(j)) return;
        const s = j.endsWith('_L') ? 'L' : 'R';
        low[s] = Math.min(low[s], new THREE.Vector3(x, y, z).sub(P).dot(n));
      });
      for (const s of ['L', 'R']) {
        expect(low[s], `phase ${i}/${N} ${s} sole above the plate (m)`).toBeLessThanOrEqual(0.015);
        expect(low[s], `phase ${i}/${N} ${s} sole into the plate (m)`).toBeGreaterThanOrEqual(-0.014);
      }
    }
  });
  it('the bench is 1.15–1.45 m long (Titan 1.25 m, Body-Solid 1.35 m)', () => {
    const o = createProp(spec);
    o.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(o);
    expect(box.max.z - box.min.z).toBeGreaterThanOrEqual(1.15);
    expect(box.max.z - box.min.z).toBeLessThanOrEqual(1.45);
  });
});
