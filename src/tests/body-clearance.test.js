// Vücut zarfı kuralı (src/motion/zarf.js): poz kodunun yerleştirdiği el, sap ve yük vücudun içine girmez. Eskiden her kural kendi
// elipsini / kapsülünü kullanıyordu ya da hiç bakmıyordu: kalçadaki eller leğenin 7–11 cm içindeydi (yan plank, lateral hip lift,
// copenhagen, lastikle yan yürüyüş), gövdeye çekilen sap karnın 8 cm içindeydi (pallof press), sarkan dambıl leğenin / uyluğun
// 8–12 cm içindeydi (sumo squat, front raise, tek kol row) (2026-12-18 çarpışma taraması, raporlar/carpisma.md).
// Ölçü: tarayıcının zarfı (tools/carpisma.mjs, src/motion/zarf-data.js); ilk blok tablonun modelle aynı olduğunu sınar.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { handPoints } from '../motion/hulls.js';
import { ZARF_BONES, zarfDeepest, zarfDepth } from '../motion/zarf.js';
import { ZARF_DATA } from '../motion/zarf-data.js';
import { prepareBody } from '../../tools/carpisma.mjs';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const PHASES = 16;
const framesOf = (m) => Array.from({ length: PHASES }, (_, i) => fk(samplePose(m.keys, i / PHASES)));
/** Kabul edilen gömülme (m): zarf en dış köşeyi aldığından ~0,5 cm fazla ölçer; deri teması ~1 cm. Tarayıcının eşiği 2 cm. */
const SINK = 0.012;

describe('the body envelope table matches the model (node tools/zarf-table.mjs)', async () => {
  const { vols } = await prepareBody();
  for (const b of ZARF_BONES) {
    it(b, () => {
      const V = vols.find((x) => x.bone === b), d = ZARF_DATA[b];
      expect(d, `${b} missing: run node tools/zarf-table.mjs`).toBeTruthy();
      expect(d.nT).toBe(V.nT);
      expect(d.t0).toBeCloseTo(V.t0, 4);
      const r = new Uint16Array(Uint8Array.from(atob(d.r), (c) => c.charCodeAt(0)).buffer);
      let worst = 0;
      for (let i = 0; i < V.r.length; i++) worst = Math.max(worst, Math.abs(r[i] / 1000 - V.r[i]));
      expect(worst).toBeLessThan(0.0006);
    });
  }
});

describe('hands on the hips rest on the body, not inside it', () => {
  const ids = Object.keys(catalog).filter((id) => {
    const h = motionOf(id).hands;
    return h && (h.shape === 'on_hips' || h.L?.shape === 'on_hips' || h.R?.shape === 'on_hips');
  });
  it('the catalogue has hands-on-hips exercises', () => expect(ids.length).toBeGreaterThan(2));
  for (const id of ids) {
    it(id, () => {
      const m = motionOf(id), h = m.hands;
      const sides = ['L', 'R'].filter((s) => (h.L || h.R ? h[s]?.shape : h.shape) === 'on_hips');
      framesOf(m).forEach((F, i) => {
        for (const s of sides) {
          const d = zarfDeepest(F, handPoints(F, s), ['pelvis', 'spine', 'chest']);
          expect(d, `${id} phase ${i}/${PHASES} hand_${s} inside the waist (m)`).toBeLessThanOrEqual(SINK);
          expect(d, `${id} phase ${i}/${PHASES} hand_${s} touches the waist (m)`).toBeGreaterThan(-0.03);
        }
      });
    });
  }
});

describe('a free arm and the load in its hand stay outside the trunk and thighs', () => {
  // Kural clear-body.js: boş ya da dambıl / kettlebell / plaka tutan kol (bar, kablo, makine ve yere basan el hariç).
  const SKIP = new Set(['machine', 'station', 'rig']);
  const LOADS = new Set(['dumbbell', 'kettlebell', 'plate']);
  for (const id of ['dumbbell_sumo_squat', 'dumbbell_front_raise', 'single_arm_dumbbell_row', 'dumbbell_side_bend', 'dumbbell_lateral_raise', 'full_can_raise', 'kettlebell_swing', 'farmers_walk', 'suitcase_carry', 'goblet_squat']) {
    if (!catalog[id]) continue;
    it(id, () => {
      const m = motionOf(id);
      expect(m.props.some((p) => SKIP.has(p.type))).toBe(false);
      const held = m.props.filter((p) => LOADS.has(p.type));
      framesOf(m).forEach((F, i) => {
        for (const s of ['L', 'R']) {
          const pts = handPoints(F, s);
          const el = F.pos[`forearm_${s}`], wr = F.pos[`hand_${s}`];
          for (let k = 2; k <= 9; k++) pts.push(el.clone().lerp(wr, k / 10));
          const d = zarfDeepest(F, pts, ['pelvis', 'spine', 'chest', 'thigh_L', 'thigh_R']);
          expect(d, `${id} phase ${i}/${PHASES} arm_${s} inside the body (m)`).toBeLessThanOrEqual(SINK);
        }
        // Yük: dambıl başlarının ekseni (avuçtaki sapın iki ucu) gövde / uyluk zarfında değil (yarıçap kadar dışarıda).
        for (const p of held) {
          if (p.type !== 'dumbbell') continue;
          const g = (s) => new THREE.Vector3(0.002 * (s === 'L' ? 1 : -1), -0.04, 0.054).applyQuaternion(F.quat[`hand_${s}`]).add(F.pos[`hand_${s}`]);
          const c = p.attach === 'hands' ? g('L').add(g('R')).multiplyScalar(0.5) : g(p.attach.slice(-1));
          const ax = p.attach === 'hands' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat[p.attach]);
          const ends = [-0.115, 0.115].map((a) => c.clone().addScaledVector(ax, a));
          expect(zarfDeepest(F, ends, ['pelvis', 'spine', 'chest', 'thigh_L', 'thigh_R']), `${id} phase ${i}/${PHASES} dumbbell head axis inside the body`).toBeLessThan(-0.02);
        }
      });
    });
  }
});

describe('handles pulled to the body stay outside it (every cable handle, not only straight bars: collision.test.js)', () => {
  // Kablonun kendi sapı (D / tek sap; halat ve bar hariç): avuçtaki cebin çevresinde 2 cm kalınlık.
  const MACHINES = new Set(['seated_cable_row', 'wide_grip_seated_cable_row', 'lat_pulldown', 'reverse_grip_lat_pulldown']);
  const ids = Object.keys(catalog).filter((id) => !MACHINES.has(id) && motionOf(id).props.some((p) => p.type === 'cable' && p.attach?.startsWith('hand') && !p.toBar && p.grip !== 'rope'));
  it('the catalogue has handle exercises', () => expect(ids.length).toBeGreaterThan(5));
  for (const id of ids) {
    it(id, () => {
      const m = motionOf(id);
      const sides = m.props.filter((p) => p.type === 'cable' && p.attach?.startsWith('hand')).flatMap((p) => (p.attach === 'hands' ? ['L', 'R'] : [p.attach.slice(-1)]));
      framesOf(m).forEach((F, i) => {
        for (const s of sides) {
          const g = new THREE.Vector3(0.002 * (s === 'L' ? 1 : -1), -0.04, 0.054).applyQuaternion(F.quat[`hand_${s}`]).add(F.pos[`hand_${s}`]);
          expect(zarfDeepest(F, [g], ['pelvis', 'spine', 'chest', 'thigh_L', 'thigh_R']) + 0.02, `${id} phase ${i}/${PHASES} handle_${s} inside the body (m)`).toBeLessThanOrEqual(SINK);
        }
      });
    });
  }
});

// Göğüste çapraz kollar: üstteki ön kol alttakinin üstüne yaslanır, içinden geçmez. Eskiden iki kol birbirinin aynasıydı: iki ön kol
// aynı derinlikte kesişiyordu (mekik, yan mekik, GHR: ön kol ön kolun 2,6 cm içinde; çarpışma taraması 2026-12-18).
describe('crossed forearms lie on each other, not through each other', () => {
  const zarfOf = (F, bone, p) => zarfDepth(F, bone, p) ?? -1;
  for (const id of ['sit_up', 'side_lying_lateral_crunch', 'glute_ham_raise']) {
    it(id, () => {
      framesOf(motionOf(id)).forEach((F, i) => {
        let worst = -1;
        for (const [a, b] of [['L', 'R'], ['R', 'L']]) {
          const el = F.pos[`forearm_${a}`], wr = F.pos[`hand_${a}`];
          // Ön kol ekseni ve kalınlığı (dirsekte 4, bilekte 2,5 cm) öbür ön kolun / elin zarfında.
          for (let k = 0; k <= 10; k++) for (const bone of [`forearm_${b}`, `hand_${b}`]) worst = Math.max(worst, zarfOf(F, bone, el.clone().lerp(wr, k / 10)) + 0.04 - 0.015 * (k / 10));
        }
        expect(worst, `${id} phase ${i}/${PHASES}: forearm inside the other forearm (m)`).toBeLessThanOrEqual(0.01);
      });
    });
  }
});

// Kablo kulesi / lastik direği olan harekette kabloyu tutmayan kol da serbesttir: eskiden kule (station) bütün kolları kuraldan
// çıkarıyordu; oturarak lastikli ayak bileği ve boyun hareketlerinde uyluğa dayanan eller uyluğun 2–3 cm içindeydi (çarpışma taraması).
describe('an arm that does not hold the cable or band of a station stays outside the trunk and thighs', () => {
  const MACHINE = new Set(['machine', 'rig']);
  const ids = Object.keys(catalog).filter((id) => { const p = motionOf(id).props; return p.some((x) => x.type === 'station') && !p.some((x) => MACHINE.has(x.type)) && !motionOf(id).plantHands; });
  it('finds station exercises', () => expect(ids.length).toBeGreaterThan(10));
  for (const id of ids) {
    it(id, () => {
      const m = motionOf(id);
      const held = new Set(m.props.flatMap((p) => (p.attach === 'hands' ? ['L', 'R'] : p.attach === 'hand_L' || p.attach === 'hand_R' ? [p.attach.slice(-1)] : [])));
      const free = ['L', 'R'].filter((s) => !held.has(s) && !(m.braced ?? []).includes(s));
      framesOf(m).forEach((F, i) => {
        for (const s of free) {
          if (F.pos[`hand_${s}`].y < 0.15) continue;
          const pts = handPoints(F, s);
          const el = F.pos[`forearm_${s}`], wr = F.pos[`hand_${s}`];
          for (let k = 2; k <= 9; k++) pts.push(el.clone().lerp(wr, k / 10));
          expect(zarfDeepest(F, pts, ['pelvis', 'spine', 'chest', 'thigh_L', 'thigh_R']), `${id} phase ${i}/${PHASES} arm_${s} inside the body (m)`).toBeLessThanOrEqual(SINK);
        }
      });
    });
  }
});
