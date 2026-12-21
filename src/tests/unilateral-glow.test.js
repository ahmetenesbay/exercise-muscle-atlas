// Tek taraflı harekette çalışan taraf baskın yanar (2026-12-18 sırt denetimi, single_arm_cable_row #2: iki yan latissimus eşit
// parlaktı; ölçümde çekmeyen taraf %11–15, çeken taraf %73). Eskiden çalışan taraf yalnız geometriden (kas boyu değişimi) bulunuyordu:
// iki bacak da hareket eden step-up / split squat / tek bacak RDL'de ve ana kasın boyu ölçülemeyen (sağ latissimus'un kola bağlı ucu
// deri ağırlığının %8'inin altında) tek kol row'da iki yan eşit yanıyordu. Artık hareket çalışan uzvu söyler (work).
// Gövde sabitleyicileri (oblik, QL, erektörler, karın) iki yanda kalır: katalogda yana özgü değer yapılandırılmış değil.
import { describe, it, expect, beforeAll } from 'vitest';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { activationOf } from '../catalog.js';
import { strainProfile, muscleAnchors } from '../strain-profile.js';
import { fixMuscleWeights } from '../skin-weights.js';
import { baseJoint } from '../twist-bones.js';
import { SPLIT_KEYS } from '../split-abs.js';
import { MUSCLE_JOINTS } from '../muscle-joints.js';
import { loadBody } from './helpers/body-model.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);

/** Hareketlerin çalışan uzvu (kalıp kodundan: yükün tutulduğu el, yere basan / öndeki bacak). */
const WORKING = {
  bayesian_cable_curl: { arms: 'R' }, cable_external_rotation: { arms: 'R' }, cable_internal_rotation: { arms: 'R' },
  cable_lateral_raise: { arms: 'R' }, cable_serratus_punch: { arms: 'R' }, dumbbell_pronation: { arms: 'R' },
  side_lying_external_rotation: { arms: 'R' }, single_arm_cable_row: { arms: 'R' }, single_arm_dumbbell_row: { arms: 'R' },
  concentration_curl: { arms: 'R' }, landmine_press: { arms: 'R' },
  cable_glute_kickback: { legs: 'R' }, cable_knee_drive: { legs: 'R' }, cable_hip_external_rotation: { legs: 'R' },
  banded_ankle_eversion: { legs: 'R' }, banded_ankle_inversion: { legs: 'R' },
  bulgarian_split_squat: { legs: 'L' }, step_up: { legs: 'L' }, single_leg_romanian_deadlift: { legs: 'L', arms: 'R' },
  suitcase_carry: { arms: 'R' },
  // Yan yatarak: üstteki (sol) bacak açılır (denetim side_lying_hip_abduction 2026-12-19: iki glute eşit parlıyordu).
  side_lying_hip_abduction: { legs: 'L' },
  // Yan yatarak iç rotasyon: alttaki (sol) kol (side-lying-ir.test.js).
  side_lying_internal_rotation: { arms: 'L' },
};

/** Kasın uzvu: kol (omuz kuşağı dahil), bacak ya da gövde (kafatasına uzanan boyun kasları da gövde sayılır). */
function limbOf(key) {
  const j = MUSCLE_JOINTS[key] ?? [];
  if (j.includes('head')) return null;
  if (j.some((x) => /^(clavicle|upperarm|forearm|hand|fingers)_S$/.test(x))) return 'arms';
  if (j.some((x) => /^(thigh|shin|foot)_S$/.test(x))) return 'legs';
  return null;
}

let anchors;
beforeAll(async () => {
  const body = await loadBody();
  anchors = new Map();
  for (const m of body.meshes.filter((x) => x.kind === 'muscle')) {
    const si = m.skinIndex.slice(), sw = m.skinWeight.slice();
    fixMuscleWeights(m.name, m.positions, si, sw, body.jointOf);
    const a = muscleAnchors(m.positions, si, sw, body.jointOf.map(baseJoint));
    for (const key of SPLIT_KEYS[m.key] ?? [m.key]) anchors.set(`${key}__${m.side}`, { key, anchors: a });
  }
}, 120000);

describe('one-sided exercises: the working side glows, the other does not', () => {
  it('every unilateral exercise names its working limb, and it is the loaded one', () => {
    const bad = [];
    for (const [id, ex] of Object.entries(catalog)) {
      if (!ex.params?.unilateral || !PATTERNS[ex.pattern]) continue;
      const w = motionOf(id).work ?? {};
      if (!w.arms && !w.legs) bad.push(`${id}: çalışan uzuv yok`);
      else if (WORKING[id] && (WORKING[id].arms !== w.arms || WORKING[id].legs !== w.legs)) bad.push(`${id}: ${JSON.stringify(w)} ≠ ${JSON.stringify(WORKING[id])}`);
    }
    expect(bad).toEqual([]);
  });

  it('every measured limb muscle of a one-sided exercise: the working side peaks ≥ 2× the other side', () => {
    const bad = [];
    for (const [id, work] of Object.entries(WORKING)) {
      const ex = catalog[id];
      if (!ex.emg) continue;
      const m = motionOf(id), act = activationOf(ex);
      const prof = strainProfile(act, anchors, m.keys, m.effort, m.work);
      const peak = (mid) => Math.max(0, ...(prof.get(mid)?.load ?? []));
      for (const key of Object.keys(ex.emg)) {
        const limb = limbOf(key);
        if (!limb || !work[limb] || !anchors.has(`${key}__L`)) continue;
        const on = work[limb], off = on === 'L' ? 'R' : 'L';
        const a = peak(`${key}__${on}`), b = peak(`${key}__${off}`);
        if (!(a >= 0.3 * act[key] && a >= 2 * b)) bad.push(`${id} ${key}: çalışan ${on} ${a.toFixed(2)}, karşı ${b.toFixed(2)}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('bird dog: the lifted leg and the reaching arm glow in their own half of the cycle, the support side stays dark', () => {
    // Denetim bird_dog 2026-12-19: iki glute her anda eşit parlıyordu. Evre 0,25'te sol bacak + sağ kol, 0,75'te sağ bacak + sol kol kalkar.
    const m = motionOf('bird_dog'), act = activationOf(catalog.bird_dog);
    const prof = strainProfile(act, anchors, m.keys, m.effort, m.work);
    const at = (mid, t) => prof.get(mid).load[Math.round(t * prof.get(mid).load.length) % prof.get(mid).load.length];
    for (const key of ['gluteus_maximus', 'gluteus_medius']) {
      expect(at(`${key}__L`, 0.25), `${key} L @0.25`).toBeGreaterThan(0.3 * act[key]);
      expect(at(`${key}__R`, 0.25), `${key} R @0.25`).toBeLessThan(0.5 * at(`${key}__L`, 0.25));
      expect(at(`${key}__R`, 0.75), `${key} R @0.75`).toBeGreaterThan(0.3 * act[key]);
      expect(at(`${key}__L`, 0.75), `${key} L @0.75`).toBeLessThan(0.5 * at(`${key}__R`, 0.75));
    }
    // Gövde kasları (erektörler, multifidus) iki yanda yanar.
    for (const s of ['L', 'R']) expect(at(`longissimus__${s}`, 0.25), `longissimus ${s}`).toBeGreaterThan(0);
  });

  it('trunk stabilisers stay lit on both sides (no side-specific value in the catalogue): suitcase carry obliques and erectors', () => {
    const m = motionOf('suitcase_carry'), act = activationOf(catalog.suitcase_carry);
    const prof = strainProfile(act, anchors, m.keys, m.effort, m.work);
    for (const key of ['internal_oblique', 'external_oblique', 'iliocostalis', 'longissimus']) {
      for (const s of ['L', 'R']) expect(Math.max(...prof.get(`${key}__${s}`).load), `${key} ${s}`).toBeGreaterThan(0);
    }
  });
});
