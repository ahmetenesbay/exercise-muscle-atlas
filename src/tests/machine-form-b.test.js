// Machine comparison B (2026-12-18; against Life Fitness / Hammer Strength product pages):
//  - The leg press sled is fixed at 45° and perpendicular to the back pad; the feet push along the sled (the sled used to be derived from the foot path: leg press
//    53°, calf raise 40°). The machine has its own seat and back pad: no generic bench pad on top. The foot plate is matte dark.
//  - Hack squat: the sled rises at 45° towards the person's back; the back pad is parallel to the sled, the torso rests on the pad at every phase; feet on the angled
//    platform in front (the sled used to be derived from the hip path of the free squat and rose forwards; the pad was vertical and turned with the torso).
//  - Seated calf raise: the forefoot is on the step, the heel hangs free behind the step (it used to be a flat low plate and the toes
//    went under it).
//  - Lying leg curl: the machine is its real length (≤ 1.8 m; used to be 2.15 m).
//  - The preacher pad carries both elbows (≥ 0.55 m; used to be 0.36 m, elbows outside it).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { createPlayer } from '../motion/player.js';
import { fk } from '../motion/fk.js';
import { createProp, placeProp } from '../motion/props.js';
import { eachVertex } from './helpers/body-verts.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const jointsOf = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
const machineOf = (m) => m.props.find((p) => p.type === 'machine');
const N = 16;
const frames = (m) => Array.from({ length: N + 1 }, (_, f) => fk(samplePose(m.keys, f / N)));
const deg = (a, b) => THREE.MathUtils.radToDeg(a.angleTo(b));
const v3 = (a) => new THREE.Vector3(...a);

// Machine comparison leg_press_calf_raise M2: the same machine was built at different sizes depending on the movement (calf raise 1.72–1.78 m high, leg press
// 1.41–1.49). Root cause: the lower / upper ends of the sled rails were measured from the feet in the first pose; in the calf raise the legs are straight, the feet 40 cm
// higher up the sled. The rails are fixed relative to the seat: the fixed body (sliding sled excluded) is the same size in both movements.
describe('leg press: one machine, the same frame in both exercises', () => {
  const frameBox = (id) => {
    const m = motionOf(id);
    const obj = createProp(machineOf(m));
    placeProp(obj, jointsOf(fk(m.keys[0])));
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3();
    obj.traverse((o) => {
      if (!o.isMesh) return;
      for (let p = o; p; p = p.parent) if (p.name === 'carriage') return;
      box.expandByObject(o);
    });
    // Relative to the seat (pelvis joint): the person is in the same place on the seat in both movements.
    const pel = fk(m.keys[0]).pos.pelvis;
    return { size: box.getSize(new THREE.Vector3()), min: box.min.clone().sub(pel), max: box.max.clone().sub(pel) };
  };
  // Remaining difference: in the calf raise pose the ankles are 16 cm away from the leg press position perpendicular to the sled (the sled line
  // passes through the feet), the rails stay 11 cm higher. Along the sled the rails start and end at the same place relative to the seat.
  it('the frame is about the same size in both and about real height', () => {
    // The rails are drawn at a fixed distance from the pelvis projection (machines.js LEG_PRESS_RAILS); here the length of the drawn body is measured.
    const a = frameBox('leg_press'), b = frameBox('leg_press_calf_raise');
    expect(Math.abs(a.size.y - b.size.y), `height ${a.size.y.toFixed(2)} vs ${b.size.y.toFixed(2)} m`).toBeLessThan(0.13);
    expect(Math.abs(a.size.z - b.size.z), `length ${a.size.z.toFixed(2)} vs ${b.size.z.toFixed(2)} m`).toBeLessThan(0.13);
    for (const box of [a, b]) expect(box.size.y, 'height (real ~1.45 m)').toBeLessThan(1.6);
  });
});

describe('leg press: fixed 45° sled, square to the back pad; the feet push along it', () => {
  for (const id of ['leg_press', 'leg_press_calf_raise']) {
    it(`${id}: the sled rises forward at 45° and is perpendicular to the back pad`, () => {
      const spec = machineOf(motionOf(id));
      const r = v3(spec.rail);
      expect(r.z, 'sled rises forward').toBeGreaterThan(0);
      expect(Math.abs(THREE.MathUtils.radToDeg(Math.asin(r.y)) - 45), 'sled angle off 45° (°)').toBeLessThan(1);
      expect(Math.abs(deg(r, v3(spec.up)) - 90), 'sled vs back pad (° off square)').toBeLessThan(5);
    });
    it(`${id}: the feet travel along the sled (sideways drift off the sled line ≤ 1.5 cm)`, () => {
      const m = motionOf(id), r = v3(machineOf(m).rail);
      const mid = (F) => F.pos.foot_L.clone().add(F.pos.foot_R).multiplyScalar(0.5);
      const f0 = mid(fk(m.keys[0]));
      for (const [i, F] of frames(m).entries()) {
        const d = mid(F).sub(f0);
        expect(d.addScaledVector(r, -d.dot(r)).length(), `phase ${i}/${N} drift (m)`).toBeLessThanOrEqual(0.015);
      }
    });
    it(`${id}: no generic bench pad on top of the machine's own seat and back pad`, () => {
      expect(motionOf(id).props.filter((p) => p.type === 'pad' || (p.type === 'bench' && p.attach === 'seat'))).toEqual([]);
    });
  }
  it('the foot plate is dark matte, not a white-hot steel sheet', () => {
    createProp({ type: 'platform', attach: 'feet' }).traverse((o) => {
      if (!o.isMesh) return;
      const { r, g, b } = o.material.color;
      expect(Math.max(r, g, b), `${o.material.name || 'plate'} too light`).toBeLessThan(0.3);
    });
  });
});

describe('hack squat: sled rising behind the lifter, back pad parallel to it, the back stays on the pad', () => {
  const m = motionOf('hack_squat'), spec = machineOf(m);
  const r = v3(spec.rail);
  // The torso axis (pelvis → neck) is parallel to the sled: the person rests the back on the inclined pad, the torso leans back from vertical (2026-12-18:
  // in the screenshot the torso was upright with the sled at 45° behind it).
  it('the trunk axis stays parallel to the sled in every phase (≤ 5°)', () => {
    for (const [i, F] of frames(m).entries()) {
      const t = F.pos.neck.clone().sub(F.pos.pelvis).normalize();
      expect(deg(t, r), `phase ${i}/${N} trunk vs sled (°)`).toBeLessThanOrEqual(5);
    }
  });
  // Same as what the browser draws: the player (player.js play + seek) builds the pose from the app's movement pattern table.
  it('through the player: trunk (pelvis → shoulder centre) leans back with the sled at phases 0 and 0.5', () => {
    let pose;
    const pl = createPlayer({ applyPose: (p) => { pose = p; }, setEffort: () => {}, setProps: () => {} });
    pl.play({ id: 'hack_squat', ...catalog.hack_squat });
    for (const p of [0, 0.5]) {
      pl.seek(p);
      const F = fk(pose), t = F.pos.upperarm_L.clone().add(F.pos.upperarm_R).multiplyScalar(0.5).sub(F.pos.pelvis).normalize();
      expect(deg(t, r), `phase ${p}: trunk vs sled (°)`).toBeLessThanOrEqual(5);
    }
  });
  it('at the top the trunk leans back ≥ 30° from vertical', () => {
    const F = fk(samplePose(m.keys, 0)), t = F.pos.neck.clone().sub(F.pos.pelvis).normalize();
    expect(t.z, 'leans back').toBeLessThan(0);
    expect(deg(t, new THREE.Vector3(0, 1, 0)), 'trunk from vertical (°)').toBeGreaterThanOrEqual(30);
  });
  it('the sled rises backwards at 45°', () => {
    expect(r.y, 'up').toBeGreaterThan(0);
    expect(r.z, 'towards the back').toBeLessThan(0);
    expect(Math.abs(THREE.MathUtils.radToDeg(Math.asin(r.y)) - 45), 'angle off 45° (°)').toBeLessThan(2);
  });
  it('the pelvis travels along the sled (hips go down the sled, drift ≤ 1.5 cm)', () => {
    const p0 = fk(m.keys[0]).pos.pelvis;
    for (const [i, F] of frames(m).entries()) {
      const d = F.pos.pelvis.clone().sub(p0);
      expect(d.addScaledVector(r, -d.dot(r)).length(), `phase ${i}/${N}`).toBeLessThanOrEqual(0.015);
    }
  });
  it('the back pad is parallel to the sled (≤ 5°) and the back rests on it (≤ 2 cm gap, ≤ 1.5 cm sinking) in every phase', async () => {
    const obj = createProp(spec);
    for (const [i, F] of frames(m).entries()) {
      if (i % 2) continue;
      placeProp(obj, jointsOf(F));
      const bp = obj.getObjectByName('backpad');
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(bp.quaternion), n = new THREE.Vector3(0, 0, 1).applyQuaternion(bp.quaternion);
      const x = new THREE.Vector3(1, 0, 0).applyQuaternion(bp.quaternion);
      expect(deg(up, r), `phase ${i}/${N}: pad vs sled (°)`).toBeLessThanOrEqual(5);
      const front = bp.position.clone().addScaledVector(n, 0.035);
      let gap = Infinity;
      const v = new THREE.Vector3();
      await eachVertex(F, (px, py, pz, mesh, j) => {
        if (!/^(pelvis|spine|chest)$/.test(j)) return;
        v.set(px, py, pz).sub(front);
        if (Math.abs(v.dot(x)) > 0.16 || Math.abs(v.dot(up)) > 0.29) return;
        gap = Math.min(gap, v.dot(n));
      });
      expect(gap, `phase ${i}/${N}: back → pad surface (m)`).toBeLessThanOrEqual(0.02);
      expect(gap, `phase ${i}/${N}: back sinks into the pad (m)`).toBeGreaterThanOrEqual(-0.015);
    }
  });
  it('the feet stand on a forward platform tilted toes-up, soles on it (≤ 1.5 cm) in every phase', async () => {
    const obj = createProp(spec);
    const fp = obj.userData.footPlate;
    expect(fp, 'foot platform').toBeTruthy();
    const n = v3(fp.normal), c = v3(fp.point);
    expect(deg(n, new THREE.Vector3(0, 1, 0)), 'platform tilt (°)').toBeGreaterThanOrEqual(5);
    expect(n.z, 'tilted toes-up (faces the lifter)').toBeLessThan(0);
    for (const [i, F] of frames(m).entries()) {
      if (i % 4) continue;
      const low = { L: Infinity, R: Infinity };
      await eachVertex(F, (x, y, z, mesh, j) => {
        if (!/^foot_/.test(j)) return;
        const s = j.endsWith('_L') ? 'L' : 'R';
        low[s] = Math.min(low[s], new THREE.Vector3(x, y, z).sub(c).dot(n));
      });
      for (const s of ['L', 'R']) {
        expect(low[s], `phase ${i}/${N} ${s} sole above the platform (m)`).toBeLessThanOrEqual(0.015);
        expect(low[s], `phase ${i}/${N} ${s} sole into the platform (m)`).toBeGreaterThanOrEqual(-0.014);
      }
    }
  });
});

describe('seated calf raise: the balls of the feet on the step, the heels hang behind it', () => {
  const m = motionOf('seated_calf_raise');
  it('forefoot on the step every phase; at the stretch the heel drops ≥ 2 cm below the step top', async () => {
    const obj = createProp(machineOf(m));
    const st = obj.userData.footStep;
    expect(st, 'foot step').toBeTruthy();
    for (const [i, F] of frames(m).entries()) {
      if (i % 4) continue;
      const fore = { L: Infinity, R: Infinity }, heel = { L: Infinity, R: Infinity };
      await eachVertex(F, (x, y, z, mesh, j) => {
        if (!/^foot_/.test(j)) return;
        const s = j.endsWith('_L') ? 'L' : 'R';
        if (z >= st.z0) fore[s] = Math.min(fore[s], y - st.top);
        else heel[s] = Math.min(heel[s], y - st.top);
      });
      for (const s of ['L', 'R']) {
        expect(fore[s], `phase ${i}/${N} ${s} forefoot above the step (m)`).toBeLessThanOrEqual(0.015);
        expect(fore[s], `phase ${i}/${N} ${s} forefoot into the step (m)`).toBeGreaterThanOrEqual(-0.014);
        if (i === 0) expect(heel[s], `${s} heel below the step top at the stretch (m)`).toBeLessThanOrEqual(-0.02);
      }
    }
  });
});

describe('lying leg curl: machine about as long as the real one', () => {
  it('the machine is at most 1.8 m long (Life Fitness 1.59 m)', () => {
    const m = motionOf('lying_leg_curl');
    const obj = createProp(machineOf(m));
    placeProp(obj, jointsOf(fk(m.keys[0])));
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    expect(box.max.z - box.min.z).toBeLessThanOrEqual(1.8);
  });
});

describe('preacher curl pad carries both elbows', () => {
  it('the pad is ≥ 0.55 m wide and both elbows are on it', () => {
    const m = motionOf('preacher_curl');
    const pad = createProp(m.props.find((p) => p.type === 'preacher'));
    pad.updateMatrixWorld(true);
    let half = 0;
    pad.traverse((o) => {
      if (!o.isMesh || o.material.roughness !== 0.85) return; // upholstery
      o.geometry.computeBoundingBox();
      half = Math.max(half, Math.abs(o.geometry.boundingBox.min.x), Math.abs(o.geometry.boundingBox.max.x));
    });
    expect(2 * half, 'pad width (m)').toBeGreaterThanOrEqual(0.55);
    for (const F of frames(m)) for (const s of ['L', 'R']) expect(Math.abs(F.pos[`forearm_${s}`].x), `${s} elbow inside the pad`).toBeLessThan(half - 0.04);
  });
});

// Intermediate keys added to follow a straight path on the sled do not stop the motion (pose.js glide): easing each key interval separately
// came to a stop 4–5 times in half a rep (leg press, hack squat, GHR).
describe('path keys: the motion does not stop at the intermediate keys', () => {
  for (const [id, j] of [['leg_press', 'foot_L'], ['hack_squat', 'pelvis'], ['glute_ham_raise', 'neck']]) {
    it(`${id}: ${j} keeps moving through mid-stroke`, () => {
      const m = motionOf(id), M = 96;
      const P = Array.from({ length: M / 2 + 1 }, (_, i) => fk(samplePose(m.keys, i / M)).pos[j].clone());
      const v = P.slice(1).map((p, i) => p.distanceTo(P[i]));
      const mean = v.reduce((a, b) => a + b, 0) / v.length;
      const mid = v.slice(Math.round(M * 0.06), Math.round(M * 0.44));
      expect(Math.min(...mid) / mean, 'slowest mid-stroke step / mean step').toBeGreaterThan(0.4);
    });
  }
});
