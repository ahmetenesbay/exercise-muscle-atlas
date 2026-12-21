// Zemin kuralı: hiçbir hareketin hiçbir evresinde ayak ya da el (avuç + parmaklar) zeminin (mat varsa mat üstünün) 1,5 cm'den
// derinine girmez. Eskiden ayak sabitlemesi ayak bileğini bağlama yüksekliğinde tutuyordu: topuk kalkınca (sissy squat, yürüyen lunge
// arka ayağı, taşımada arka ayak) parmak ucu 3–12 cm zemine giriyordu; plank / dört ayak / diz üstü duruşları ayak bileği ya da diz
// yüksekliğinden çözülüyordu, ayak ucu 4–10 cm matın içindeydi; yere düz basan avucun parmakları (modelde gevşek bükük) 3 cm matın
// içindeydi (2026-12-18 çarpışma taraması, raporlar/carpisma.md).
// Ölçü: kit.js'teki dış kabuk noktaları (modelin ayak / el / parmak köşelerinin dışbükey kabuğu, eklem çerçevesinde); ilk blok kabuğun
// modelle uyuştuğunu sınar.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk, BIND_POS } from '../motion/fk.js';
import { FOOT_HULL, HAND_HULL, FINGER_HULL, hullLow } from '../motion/kit.js';
import { hullPoints } from '../motion/hulls.js';
import { CRATE_RUBBER } from '../motion/props.js';
import { baseJoint } from '../twist-bones.js';
import { zarfLowest } from '../motion/zarf.js';
import { fixMuscleWeights } from '../skin-weights.js';
import { loadBody } from './helpers/body-model.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
/** Makine / istasyon hareketleri başka bir işte (makine geometrisi); bu kural onlara uygulanmaz. */
const MACHINES = new Set(['preacher_curl', 'hack_squat', 'seated_cable_row', 'wide_grip_seated_cable_row', 'leg_press', 'leg_press_calf_raise',
  'lying_leg_curl', 'seated_leg_curl', 'leg_extension', 'hip_abduction_machine', 'hip_adduction_machine', 'pec_deck_fly', 'reverse_pec_deck',
  'machine_chest_press', 'machine_torso_rotation', 'seated_calf_raise', 'lat_pulldown', 'reverse_grip_lat_pulldown', 'back_extension',
  'glute_ham_raise', 'parallel_bar_dip', 'chest_dip', 'seated_tibialis_raise']);
const PHASES = 16;
const SINK = 0.015;
/** Gövde zarfının zemine gömülmesi (m): zarf deriden ~0,4 cm alçak, deri ~0,5 cm ezilir. */
const TRUNK_SINK = 0.008;

describe('the hull points in kit.js enclose the model (foot, hand, fingers)', async () => {
  const body = await loadBody();
  const J = body.jointOf;
  for (const [bone, hull] of [['foot_L', FOOT_HULL], ['hand_L', HAND_HULL], ['fingers_L', FINGER_HULL]]) {
    it(`${bone}: in every direction the hull reaches within 1 cm of the outermost vertex`, () => {
      const a = BIND_POS[bone], pts = [];
      for (const m of body.meshes) {
        const si = m.skinIndex.slice(), sw = m.skinWeight.slice();
        if (m.kind !== 'bone') fixMuscleWeights(m.name, m.positions, si, sw, J);
        for (let i = 0; i < m.positions.length / 3; i++) {
          const w = {};
          for (let c = 0; c < 4; c++) { const b = baseJoint(J[si[i * 4 + c]]); w[b] = (w[b] ?? 0) + sw[i * 4 + c]; }
          if (Object.entries(w).sort((p, q) => q[1] - p[1])[0][0] === bone) pts.push([m.positions[i * 3] - a[0], m.positions[i * 3 + 1] - a[1], m.positions[i * 3 + 2] - a[2]]);
        }
      }
      const dot = (p, d) => p[0] * d.x + p[1] * d.y + p[2] * d.z;
      let worst = 0;
      for (let k = 0; k < 400; k++) {
        const d = new THREE.Vector3(Math.sin(k * 2.39996) * Math.sqrt(1 - ((2 * k + 1) / 400 - 1) ** 2), (2 * k + 1) / 400 - 1, Math.cos(k * 2.39996) * Math.sqrt(1 - ((2 * k + 1) / 400 - 1) ** 2));
        let m = -Infinity, h = -Infinity;
        for (const p of pts) m = Math.max(m, dot(p, d));
        for (const p of hull) h = Math.max(h, dot(p, d));
        worst = Math.max(worst, m - h);
        expect(h - m, `hull outside the model in direction ${d.toArray().map((v) => v.toFixed(2))}`).toBeLessThan(0.002);
      }
      expect(worst).toBeLessThan(0.01);
    }, 60000);
  }
});

describe('no foot or hand sinks into the floor', () => {
  for (const id of Object.keys(catalog)) {
    if (MACHINES.has(id)) continue;
    it(id, () => {
      const m = motionOf(id);
      const floor = m.props.some((p) => p.type === 'mat') ? 0.01 : 0;
      for (let i = 0; i < PHASES; i++) {
        const F = fk(samplePose(m.keys, i / PHASES));
        for (const s of ['L', 'R']) {
          const low = {
            foot: hullLow(F, `foot_${s}`, FOOT_HULL),
            hand: Math.min(hullLow(F, `hand_${s}`, HAND_HULL), hullLow(F, `fingers_${s}`, FINGER_HULL)),
          };
          for (const [limb, y] of Object.entries(low)) expect(floor - y, `${id} phase ${i}/${PHASES}: ${limb}_${s} below the floor (m)`).toBeLessThanOrEqual(SINK);
        }
      }
    });
  }
});

// Yerde yatan / oturan gövde zemine en alçak noktasıyla (zarf.js) oturur: eskiden kalça ve göğüs eklemlerinin yüksekliğiyle konuyordu,
// mekik ve russian twist'te kalça eti matın 1,5–1,9 cm içindeydi (çarpışma taraması 2026-12-18); mekikte gövde kalkarken kalça
// 3,6 cm iniyordu (en alçak eklem göğüsten kalçaya geçince).
describe('a trunk lying or sitting on the floor rests on it, not in it', () => {
  const TRUNK = ['pelvis', 'spine', 'chest', 'head'];
  for (const id of Object.keys(catalog)) {
    if (MACHINES.has(id)) continue;
    it(id, () => {
      const m = motionOf(id);
      const floor = m.props.some((p) => p.type === 'mat') ? 0.01 : 0;
      for (let i = 0; i < PHASES; i++) {
        const F = fk(samplePose(m.keys, i / PHASES));
        expect(floor - zarfLowest(F, TRUNK), `${id} phase ${i}/${PHASES}: trunk below the floor (m)`).toBeLessThanOrEqual(TRUNK_SINK);
      }
    });
  }
});

// Kutuya / basamağa basan ayak kutunun kauçuk üst yüzünde durur, içine girmez. Eskiden step up'ta kutudaki ayak bileği yüksekliğiyle
// konuyordu (taban eğik, kauçuk yüz hesaba katılmamış): ayak kutunun 4 cm içindeydi (çarpışma taraması 2026-12-18).
describe('a foot standing on a box rests on its top', () => {
  const ids = Object.keys(catalog).filter((id) => !MACHINES.has(id) && motionOf(id).props.some((p) => p.type === 'box' && p.attach === 'fixed' && !p.variant));
  it('finds box exercises', () => expect(ids.length).toBeGreaterThan(1));
  for (const id of ids) {
    it(id, () => {
      const m = motionOf(id);
      const boxes = m.props.filter((p) => p.type === 'box' && p.attach === 'fixed' && !p.variant);
      for (let i = 0; i < PHASES; i++) {
        const F = fk(samplePose(m.keys, i / PHASES));
        for (const s of ['L', 'R']) for (const b of boxes) {
          const [w, h, d] = b.size, top = h + CRATE_RUBBER;
          const over = hullPoints(F, `foot_${s}`, FOOT_HULL).filter((p) => Math.abs(p.x - b.pos[0]) < w / 2 - 0.01 && Math.abs(p.z - b.pos[2]) < d / 2 - 0.01 && p.y < top + 0.03);
          for (const p of over) expect(top - p.y, `${id} phase ${i}/${PHASES}: foot_${s} inside the box (m)`).toBeLessThanOrEqual(0.005);
        }
      }
    });
  }
});
