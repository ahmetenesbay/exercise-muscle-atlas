// Makinelerin biçimi gerçek makinelerle kıyaslandı (denetim "Makine kıyası", 2026-12-18; Life Fitness Insignia / Technogym Selection):
//  - Oturak uyluğu dize kadar taşır: ön kenarı dizin 4–12 cm gerisinde. Eskiden ped 0,44 m derin ve kalçanın 8 cm gerisinde ortalıydı,
//    dizden ~30 cm önce bitiyordu (uyluğun üçte ikisi havada).
//  - Kalça abdüksiyon / addüksiyon makinesinde ayaklar önde bir ayak plakasına basar (eskiden ~9 cm havadaydı).
//  - Pec deck / ters pec deck: kolların dikey ekseni başın yukarısında (gerçekte ~50 cm), kollar yandan sarkar; eskiden pivot baş
//    tepesiyle aynı hizadaydı, yatay kol kafanın yanından geçiyordu.
//  - Gövde döndürme makinesinin kolları gövdeye, omza, boyna değmez.
//  - Ağırlık yığınlı oturmalı makineler gerçek boylarına yakın (1,48–2,03 m): en az 1,45 m.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { MACHINE_OF } from '../motion/equipment.js';
import { createProp, placeProp } from '../motion/props.js';
import { eachVertex } from './helpers/body-verts.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const jointsOf = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
const machineOf = (m) => m.props.find((p) => p.type === 'machine');
const N = 16;
const frames = (m) => Array.from({ length: N + 1 }, (_, f) => fk(samplePose(m.keys, f / N)));

/** Oturağı olan makineler (createMachine seat()). */
const SEATED = ['chest_press', 'shoulder_press', 'pec_deck', 'rear_delt', 'hip_ab', 'leg_ext', 'leg_curl_seated', 'calf_seated', 'tib', 'pulldown', 'torso_rot'];

describe('seated machines: the seat carries the thighs to just behind the knees', () => {
  const ids = Object.keys(MACHINE_OF).filter((id) => SEATED.includes(MACHINE_OF[id]));
  it('covers the seated machines', () => expect(ids.length).toBeGreaterThanOrEqual(13));
  for (const id of ids) {
    it(`${id}: the seat front edge is 4–12 cm behind the knee (knee closest to the seat, any phase)`, () => {
      const m = motionOf(id), spec = machineOf(m);
      const obj = createProp(spec);
      const seat = obj.userData.seat;
      expect(seat, 'seat metadata').toBeTruthy();
      const fwd = new THREE.Vector3(...seat.fwd);
      let gap = Infinity;
      for (const F of frames(m)) for (const s of ['L', 'R']) gap = Math.min(gap, F.pos[`shin_${s}`].dot(fwd) - seat.front);
      expect(gap, `${id} knee − seat front edge (m)`).toBeGreaterThanOrEqual(0.04);
      // Oturarak leg curl: tam bükülüşte baldır diz ekseninin 14,5 cm gerisine iner; oturak ondan önce biter (≤ 16 cm; diz arkasından ~10 cm).
      expect(gap, `${id} knee − seat front edge (m)`).toBeLessThanOrEqual(MACHINE_OF[id] === 'leg_curl_seated' ? 0.16 : 0.12);
    });
    it(`${id}: the thighs rest on the seat and nothing sinks more than 2.5 cm into it`, async () => {
      const m = motionOf(id), spec = machineOf(m);
      const obj = createProp(spec);
      const { fwd: f, front, back, top, width } = obj.userData.seat;
      const fwd = new THREE.Vector3(...f), side = new THREE.Vector3(fwd.z, 0, -fwd.x);
      for (const [i, F] of frames(m).entries()) {
        if (i % 4) continue;
        let deepest = Infinity, where = '', frontContact = Infinity;
        const v = new THREE.Vector3();
        await eachVertex(F, (x, y, z, mesh) => {
          v.set(x, y, z);
          const u = v.dot(fwd), w = Math.abs(v.dot(side));
          if (u < back || u > front || w > width / 2 || y < top - 0.08) return;
          if (y - top < deepest) { deepest = y - top; where = mesh.name; }
          // Ön kenar: ped son 12 cm'inde uyluk pede değer (2 cm içinde).
          if (u > front - 0.12) frontContact = Math.min(frontContact, y - top);
        });
        expect(deepest, `${id} phase ${i}/${N}: ${where} sinks into the seat (m)`).toBeGreaterThan(-0.025);
        // Oturarak calf: topuk kalkınca diz (üstündeki pedle) ~8 cm yükselir, uyluk kalça çevresinde döner ve oturağın önünden kalkar
        // (gerçek hareket); uyluk alttaki gergin evrede (0) oturağa yaslanır.
        if (MACHINE_OF[id] !== 'calf_seated' || i === 0) expect(frontContact, `${id} phase ${i}/${N}: thigh above the front of the seat (m)`).toBeLessThan(0.02);
      }
    });
  }
});

describe('hip abduction / adduction machine: the feet rest on a foot plate', () => {
  for (const id of ['hip_abduction_machine', 'hip_adduction_machine']) {
    it(`${id}: each sole touches the plate (≤ 1.5 cm above, ≤ 1.4 cm into it) and stays on it, every phase`, async () => {
      const m = motionOf(id);
      const obj = createProp(machineOf(m));
      const plate = obj.userData.footPlate;
      expect(plate, 'foot plate').toBeTruthy();
      for (const [i, F] of frames(m).entries()) {
        if (i % 2) continue;
        const low = { L: Infinity, R: Infinity }, out = { L: 0, R: 0 };
        await eachVertex(F, (x, y, z, mesh, j) => {
          if (!/^(foot|toes?)_/.test(j)) return;
          const s = x > 0 ? 'L' : 'R';
          low[s] = Math.min(low[s], y);
          if (Math.abs(x) > plate.halfX || z < plate.z0 || z > plate.z1) out[s]++;
        });
        for (const s of ['L', 'R']) {
          expect(low[s] - plate.top, `${id} phase ${i}/${N} ${s} sole above the plate (m)`).toBeLessThanOrEqual(0.015);
          expect(low[s] - plate.top, `${id} phase ${i}/${N} ${s} sole into the plate (m)`).toBeGreaterThanOrEqual(-0.014);
          expect(out[s], `${id} phase ${i}/${N} ${s} foot vertices off the plate`).toBe(0);
        }
      }
    });
  }
});

describe('pec deck / reverse pec deck: the lever axes are well above the head', () => {
  for (const id of ['pec_deck_fly', 'reverse_pec_deck']) {
    it(`${id}: pivots ≥ 30 cm above the top of the head, handles unchanged at shoulder height`, async () => {
      const m = motionOf(id), spec = machineOf(m);
      const F = fk(m.keys[0]);
      let top = -Infinity;
      await eachVertex(F, (x, y) => { top = Math.max(top, y); });
      for (const s of ['L', 'R']) {
        expect(spec.pivots[s][1] - top, `${s} pivot above the head top (m)`).toBeGreaterThanOrEqual(0.3);
        // Kol ekseni omzun üstünde (gerçek makinede omuz eklemiyle hizalı).
        const sh = F.pos[`upperarm_${s}`];
        expect(Math.hypot(spec.pivots[s][0] - sh.x, spec.pivots[s][2] - sh.z), `${s} pivot over the shoulder (m)`).toBeLessThan(0.05);
      }
    });
  }
});

/** p noktasının a–b doğru parçasına uzaklığı. */
function segDist(p, a, b) {
  const ab = b.clone().sub(a), t = THREE.MathUtils.clamp(p.clone().sub(a).dot(ab) / (ab.lengthSq() || 1), 0, 1);
  return a.clone().addScaledVector(ab, t).distanceTo(p);
}

describe('torso rotation machine: the lever tubes clear the body', () => {
  it('every lever tube stays ≥ 6 cm from the trunk, shoulders, neck and head (hands and forearms hold the handles)', async () => {
    const m = motionOf('machine_torso_rotation');
    const obj = createProp(machineOf(m));
    for (const [i, F] of frames(m).entries()) {
      if (i % 2) continue;
      placeProp(obj, jointsOf(F));
      const segs = [];
      for (const s of ['L', 'R']) for (const t of obj.getObjectByName(`lever_${s}`).userData.tubes) {
        const ax = new THREE.Vector3(0, 1, 0).applyQuaternion(t.quaternion), h = t.scale.y / 2;
        segs.push([t.position.clone().addScaledVector(ax, -h), t.position.clone().addScaledVector(ax, h), t.scale.x]);
      }
      let gap = Infinity, where = '';
      const v = new THREE.Vector3();
      await eachVertex(F, (x, y, z, mesh, j) => {
        if (/^(hand|forearm|finger|thumb)/.test(j)) return;
        v.set(x, y, z);
        for (const [a, b, r] of segs) { const d = segDist(v, a, b) - r; if (d < gap) { gap = d; where = `${mesh.name} (${j})`; } }
      });
      expect(gap, `phase ${i}/${N}: lever tube → ${where} (m)`).toBeGreaterThanOrEqual(0.06);
    }
  });
});

describe('selectorized seated machines are about as tall as the real ones', () => {
  // Gerçek: leg extension 1,48, hip ab/ad 1,48, göğüs / omuz presi 1,69, pec fly 2,03, torso rotation 1,57 m.
  const TALL = ['chest_press', 'shoulder_press', 'pec_deck', 'rear_delt', 'hip_ab', 'leg_ext', 'leg_curl_seated', 'torso_rot'];
  for (const id of Object.keys(MACHINE_OF).filter((k) => TALL.includes(MACHINE_OF[k]))) {
    it(`${id}: the frame is at least 1.45 m tall`, () => {
      const m = motionOf(id);
      const obj = createProp(machineOf(m));
      placeProp(obj, jointsOf(fk(m.keys[0])));
      obj.updateMatrixWorld(true);
      expect(new THREE.Box3().setFromObject(obj).max.y).toBeGreaterThanOrEqual(1.45);
    });
  }
});
