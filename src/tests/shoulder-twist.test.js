// Omuz "düğümü" (denetim: back_extension D #3, kettlebell_swing #2): üst kol kendi ekseninde büyük dönünce deltoid büzülüp düğüm gibi
// görünüyordu. Kök: doğrusal deride (linear blend skinning) deltoid köşeleri omuz kuşağı (dönmez) ile humerus (tam döner) arasında
// karışır; iki dönüş θ kadar farklıysa karışan köşe eksene doğru cos(θ/2) oranında çöker (99°'de %35 içe, şeker ambalajı gibi).
// Ölçü: aynı poz, üst kolun eksen dönmesi çıkarılmış hâliyle ("dönmesiz kol pozu", aynı kol yönü) karşılaştırılır; fark yalnız
// eksen dönmesinin deriye maliyetidir. Ayrışım (swing-twist) burada testin kendi hesabı: üretim kodundan bağımsız.
import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose, quat, euler } from '../motion/pose.js';
import { fk, BIND_POS } from '../motion/fk.js';
import { fixMuscleWeights } from '../skin-weights.js';
import { loadBody, skinMatrices, skin, edges, volume } from './helpers/body-model.js';

const R2D = 180 / Math.PI;
/** Humerusun bağlama duruşundaki ekseni (omuz → dirsek). */
const AXIS = Object.fromEntries(['L', 'R'].map((s) => [s, new THREE.Vector3(...BIND_POS[`forearm_${s}`]).sub(new THREE.Vector3(...BIND_POS[`upperarm_${s}`])).normalize()]));

/** Üst kolun (köprücüğe göre) yerel dönüşü → { swing, twist (°), swingDeg }. */
function split(e, s) {
  const q = quat(e), a = AXIS[s];
  let d = q.x * a.x + q.y * a.y + q.z * a.z, w = q.w;
  if (w < 0) { d = -d; w = -w; }
  const t = new THREE.Quaternion(a.x * d, a.y * d, a.z * d, w);
  if (t.lengthSq() < 1e-12) t.identity(); else t.normalize();
  const swing = q.clone().multiply(t.clone().invert());
  return { swing, twist: 2 * Math.atan2(d, w) * R2D, swingDeg: Math.acos(Math.min(1, a.clone().applyQuaternion(q).dot(a))) * R2D };
}
/** Aynı poz, üst kollar yalnız yön değiştirir (eksen dönmesi sıfır). */
function untwisted(pose) {
  const joints = { ...pose.joints };
  for (const s of ['L', 'R']) joints[`upperarm_${s}`] = euler(split(pose.joints[`upperarm_${s}`], s).swing);
  return { ...pose, joints };
}

/** Eksen dönmesinin deltoide maliyeti için sınırlar (dönmesiz kol pozundaki değerin oranı). */
const LIMIT = {
  /** Kenarların en kısalan %2'si: dönmesiz pozdakinin en az %85'i kadar uzun. */
  compress: 0.85,
  /** Kenarların en uzayan %2'si: dönmesiz pozdakinden en çok %15 uzun. */
  stretch: 1.15,
  /** Hacim: dönmesiz pozdakinin en az %92'si. */
  volume: 0.92,
};
const q = (arr, p) => { const s = Float64Array.from(arr).sort(); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

let jointOf, delts;
beforeAll(async () => {
  const body = await loadBody();
  jointOf = body.jointOf;
  // Sahnenin yaptığı gibi düzeltilmiş ağırlıklar (skin-weights.js); kenarlar ≥ 3 mm (daha kısası ölçü gürültüsü).
  delts = body.meshes.filter((m) => m.kind === 'muscle' && /^deltoid_/.test(m.key)).map((m) => {
    const c = { ...m, skinIndex: m.skinIndex.slice(), skinWeight: m.skinWeight.slice() };
    fixMuscleWeights(c.name, c.positions, c.skinIndex, c.skinWeight, jointOf);
    const E = edges(c.index), keep = [];
    for (let k = 0; k < E.length; k += 2) {
      const a = E[k] * 3, b = E[k + 1] * 3, p = c.positions;
      const l0 = Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);
      if (l0 >= 0.003) keep.push([a, b, l0]);
    }
    return { ...c, E: keep, v0: volume(c.positions, c.index) };
  });
}, 120000);

/** Deltoid parçası için pozun bağlama duruşuna göre kenar kısalması / uzaması (%2 uçlar) ve hacim oranı. */
function shape(m, mats) {
  const p = skin(m, mats), r = m.E.map(([a, b, l0]) => Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]) / l0);
  return { compress: q(r, 0.02), stretch: q(r, 0.98), volume: volume(p, m.index) / m.v0 };
}
/** Pozda eksen dönmesinin maliyeti sınırı aşan deltoid parçaları. */
function knots(pose, sides = ['L', 'R']) {
  const mats = skinMatrices(fk(pose), jointOf), mats0 = skinMatrices(fk(untwisted(pose)), jointOf), bad = [];
  for (const m of delts.filter((d) => sides.includes(d.side))) {
    const a = shape(m, mats), b = shape(m, mats0);
    const why = [];
    if (a.compress < LIMIT.compress * b.compress) why.push(`compress ${a.compress.toFixed(2)} < ${(LIMIT.compress * b.compress).toFixed(2)}`);
    if (a.stretch > LIMIT.stretch * b.stretch) why.push(`stretch ${a.stretch.toFixed(2)} > ${(LIMIT.stretch * b.stretch).toFixed(2)}`);
    if (a.volume < LIMIT.volume * b.volume) why.push(`volume ${a.volume.toFixed(2)} < ${(LIMIT.volume * b.volume).toFixed(2)}`);
    if (why.length) bad.push(`${m.name}: ${why.join(', ')}`);
  }
  return bad;
}
const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);

describe('upper-arm twist does not knot the deltoid (shoulder knot)', () => {
  // Açık kalan hareketler: kollar göğüste çapraz (üst kol ~90° içe dönük) ya da iki elle tek alet sarkıyor (~98°).
  const IDS = ['sit_up', 'glute_ham_raise', 'side_lying_lateral_crunch', 'kettlebell_swing', 'dumbbell_sumo_squat'];
  for (const id of IDS) {
    it(`${id}: in every phase the deltoid deforms no more than in the same pose with the arm untwisted`, () => {
      const m = motionOf(id), bad = [];
      for (let i = 0; i < 8; i++) for (const b of knots(samplePose(m.keys, i / 8))) bad.push(`t=${i / 8} ${b}`);
      expect(bad).toEqual([]);
    });
  }

  it('the twisted poses of these exercises really twist the upper arm ≥ 60° (the test measures what it claims)', () => {
    for (const id of IDS) {
      const t = Math.max(...['L', 'R'].map((s) => Math.abs(split(samplePose(motionOf(id).keys, 0).joints[`upperarm_${s}`], s).twist)));
      expect(t, id).toBeGreaterThanOrEqual(60);
    }
  });

  it('every catalog phase with the upper arm twisted > 60° keeps the deltoid volume (≥ 92% of the untwisted pose)', () => {
    // Kol başın üstüne yaklaştıkça (kol yönü bağlama ekseninden > 130°) eksen dönmesi tanımsızlaşır: saf öne kaldırma bile 160°'de
    // "90° dönme" gibi ölçülür (humerus ekseni 9° eğik). Oraya dönmesiz poz karşılaştırması anlamsız; o pozlar dışarıda.
    const bad = [];
    let n = 0;
    for (const id of Object.keys(catalog)) {
      const m = motionOf(id);
      for (let i = 0; i < 8; i++) {
        const pose = samplePose(m.keys, i / 8);
        const sides = ['L', 'R'].filter((s) => { const r = split(pose.joints[`upperarm_${s}`], s); return Math.abs(r.twist) > 60 && r.swingDeg <= 130; });
        if (!sides.length) continue;
        n++;
        const mats = skinMatrices(fk(pose), jointOf), mats0 = skinMatrices(fk(untwisted(pose)), jointOf);
        for (const d of delts.filter((x) => sides.includes(x.side))) {
          const a = shape(d, mats).volume, b = shape(d, mats0).volume;
          if (a < LIMIT.volume * b) bad.push(`${id} t=${i / 8} ${d.name}: ${a.toFixed(2)} < ${(LIMIT.volume * b).toFixed(2)}`);
        }
      }
    }
    expect(n, 'twisted phases found').toBeGreaterThan(100);
    expect(bad).toEqual([]);
  }, 300000);
});
