// Equipment of pulling movements: the pull-up bar is fixed (the torso rises), safe top pose of the upright row, the T-bar row bar turns on a floor pivot.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { gripPoint } from '../motion/hands.js';
import { createProp, placeProp } from '../motion/props.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const jointsOf = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
const frames = (m, n = 32) => Array.from({ length: n }, (_, f) => fk(samplePose(m.keys, f / n)));
const grips = (F) => ({ L: gripPoint(F, 'L', new THREE.Vector3()), R: gripPoint(F, 'R', new THREE.Vector3()) });

describe('pull-up / chin-up: the bar is fixed, the body moves', () => {
  for (const id of ['pull_up', 'chin_up']) {
    it(`${id}: palms stay on the same spot of the bar, the pelvis rises ≥ 0.3 m, the head never goes through the bar`, () => {
      const m = motionOf(id);
      const fs = frames(m);
      const g0 = grips(fs[0]);
      const ys = [];
      for (const [f, F] of fs.entries()) {
        const g = grips(F);
        for (const s of ['L', 'R']) expect(g[s].distanceTo(g0[s]), `f${f} ${s} palm drift (m)`).toBeLessThan(0.01);
        ys.push(F.pos.pelvis.y);
        // The bar (palm middle, along x) is outside the skull (~11 cm sphere slightly above and in front of the head joint).
        const bar = g.L.clone().add(g.R).multiplyScalar(0.5);
        const skull = F.pos.head.clone().add(new THREE.Vector3(0, 0.06, 0.03).applyQuaternion(F.quat.head));
        expect(Math.hypot(bar.y - skull.y, bar.z - skull.z), `f${f} bar vs skull`).toBeGreaterThan(0.11);
      }
      expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThanOrEqual(0.3);
      // The bar object stays put too.
      const bar = createProp(m.props.find((p) => p.type === 'pullup_bar'));
      placeProp(bar, jointsOf(fs[0]));
      const p0 = bar.position.clone();
      for (const F of fs) { placeProp(bar, jointsOf(F)); expect(bar.position.distanceTo(p0)).toBeLessThan(0.01); }
    });
  }
});

describe('barbell upright row', () => {
  it('at the top the elbows reach about shoulder height (not above), stay beside the shoulders, the bar stays close to the chest', () => {
    const m = motionOf('barbell_upright_row');
    const fs = frames(m);
    const top = fs.reduce((a, F) => (grips(F).L.y > grips(a).L.y ? F : a));
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(top.quat.chest);
    for (const s of ['L', 'R']) {
      const el = top.pos[`forearm_${s}`], sh = top.pos[`upperarm_${s}`];
      expect(el.y - sh.y, `${s} elbow above the shoulder (m)`).toBeLessThanOrEqual(0.03);
      expect(el.clone().sub(sh).dot(fwd), `${s} elbow behind the shoulder (m)`).toBeGreaterThan(-0.05);
    }
    for (const F of fs) {
      const g = grips(F), bar = g.L.clone().add(g.R).multiplyScalar(0.5);
      // In front of the chest joint: the front of the chest is ~12 cm; the bar is at most ~10 cm in front of that.
      expect(bar.clone().sub(F.pos.chest).dot(fwd), 'bar in front of the chest joint (m)').toBeLessThan(0.23);
      // Shoulder-width grip.
      expect(g.L.distanceTo(g.R)).toBeLessThan(0.55);
    }
    // At the top the bar is at chest height (below the shoulders).
    const gt = grips(top).L;
    expect(gt.y).toBeLessThan(top.pos.upperarm_L.y - 0.05);
    expect(gt.y).toBeGreaterThan(top.pos.chest.y);
  });
});

describe('T-bar row', () => {
  const m = motionOf('t_bar_row');
  const spec = m.props.find((p) => p.type === 'machine' && p.kind === 't_bar');
  it('has a floor landmine pivot behind the lifter and no crosswise barbell', () => {
    expect(spec).toBeTruthy();
    expect(m.props.some((p) => p.type === 'barbell')).toBe(false);
    const F = fk(m.keys[0]);
    expect(spec.barPivot[1]).toBeLessThan(0.08);
    expect(spec.barPivot[2]).toBeLessThan(Math.min(F.pos.foot_L.z, F.pos.foot_R.z) - 0.3);
  });
  it('the bar rotates about the pivot with constant length, passes through the palm midpoint, plates beyond the hands; close neutral grip', () => {
    const obj = createProp(spec);
    const pv = new THREE.Vector3(...spec.barPivot);
    let len;
    for (const [f, F] of frames(m).entries()) {
      placeProp(obj, jointsOf(F));
      const bar = obj.getObjectByName('tbar').userData.tubes[0];
      const d = new THREE.Vector3(0, 1, 0).applyQuaternion(bar.quaternion);
      const a = bar.position.clone().addScaledVector(d, -bar.scale.y / 2), b = bar.position.clone().addScaledVector(d, bar.scale.y / 2);
      const rear = a.distanceTo(pv) < b.distanceTo(pv) ? a : b;
      expect(rear.distanceTo(pv), `f${f} rear end at the pivot`).toBeLessThan(1e-3);
      len ??= bar.scale.y;
      expect(bar.scale.y).toBeCloseTo(len, 6);
      const g = grips(F), mid = g.L.clone().add(g.R).multiplyScalar(0.5);
      const t = mid.clone().sub(pv).dot(d);
      expect(pv.clone().addScaledVector(d, t).distanceTo(mid), `f${f} bar through the palm midpoint`).toBeLessThan(0.015);
      expect(g.L.distanceTo(g.R), 'close grip').toBeLessThan(0.16);
      const plates = obj.getObjectByName('plates').position;
      expect(plates.clone().sub(pv).dot(d), 'plates beyond the hands').toBeGreaterThan(t + 0.1);
    }
  });
});

describe('lat pulldown machine', () => {
  for (const id of ['lat_pulldown', 'reverse_grip_lat_pulldown']) {
    it(`${id}: one frame, the top pulley above the bar, the cable vertical; no separate tower; the thigh pad rests on the thighs`, () => {
      const m = motionOf(id);
      expect(m.props.some((p) => p.type === 'station')).toBe(false);
      const spec = m.props.find((p) => p.type === 'machine' && p.kind === 'pulldown');
      const cable = m.props.find((p) => p.type === 'cable');
      expect(cable.anchor).toEqual(spec.pulley);
      const pul = new THREE.Vector3(...spec.pulley);
      const F0 = fk(m.keys[0]);
      // The pulley is above the head and slightly in front.
      expect(pul.y).toBeGreaterThan(F0.pos.head.y + 0.6);
      expect(pul.z - F0.pos.head.z).toBeGreaterThan(0);
      expect(pul.z - F0.pos.head.z).toBeLessThan(0.35);
      const pad = new THREE.Vector3(...spec.thighPad);
      for (const [f, F] of frames(m).entries()) {
        const g = grips(F), mid = g.L.clone().add(g.R).multiplyScalar(0.5);
        expect(Math.hypot(mid.x - pul.x, mid.z - pul.z), `f${f} cable vertical (bar under the pulley)`).toBeLessThan(0.015);
        const skull = F.pos.head.clone().add(new THREE.Vector3(0, 0.06, 0.03).applyQuaternion(F.quat.head));
        expect(Math.hypot(mid.y - skull.y, mid.z - skull.z), `f${f} bar vs skull`).toBeGreaterThan(0.11);
        for (const s of ['L', 'R']) {
          const a = F.pos[`thigh_${s}`], b = F.pos[`shin_${s}`], ab = b.clone().sub(a);
          const t = THREE.MathUtils.clamp(pad.clone().sub(a).dot(ab) / ab.lengthSq(), 0, 1);
          const d = a.clone().addScaledVector(ab, t).distanceTo(pad.clone().setX(a.clone().addScaledVector(ab, t).x));
          expect(d, `${s} thigh pad above the thigh, not inside`).toBeGreaterThan(0.11);
          expect(d).toBeLessThan(0.15);
        }
      }
    });
  }
});
