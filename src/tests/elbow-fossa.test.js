// Dirsek çukuru (2026-12-19, kullanıcı: side_lying_external_rotation, dirsek ~90°: "dirseğin iç kısmında aşırı boşluk var").
// Dirsek bükülünce bükülmenin iç (ön) yüzünde kaslar arasında yarık açılıyor, humerusun ön yüzü (epikondiller, trochlea) görünüyordu.
// Ölçü: bükülmenin içinden dirsek eksenine yönelen ışın yelpazesi (eksen boyunca dış yandan iç yana birkaç kesit). Her ışında ilk görünen
// yüzey ve onun dirsek eksenine uzaklığı. Sahnedeki ağırlıklar (fixMuscleWeights) ve sahnedeki doğrusal deri (body-model.js skin).
import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { fixMuscleWeights } from '../skin-weights.js';
import { elbowWeights, ELBOW } from '../muscle-weights.js';
import { BIND_POS } from '../motion/fk.js';
import { MUSCLE_JOINTS } from '../muscle-joints.js';
import { loadBody, skinMatrices, skin } from './helpers/body-model.js';
import { hits, inside } from './helpers/rays.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
/** Kol kasları (gövdeye yapışanlar hariç): dirsek çevresini bunlar örter. */
const armKey = (k) => { const j = MUSCLE_JOINTS[k]; return !!j && (j.includes('forearm_S') || j.includes('upperarm_S')) && !j.includes('chest'); };
const stand = (fl) => ({ root: { pos: [0, 0, 0], rot: [0, 0, 0] }, joints: fl ? { forearm_L: [-fl, 0, 0], forearm_R: [-fl, 0, 0] } : {}, plant: 'feet' });
/**
 * Kesitler: dirsek merkezinden dış yana (−) ve iç yana (+) uzaklık (m). Çukur iki epikondil arasındadır; +2 cm'deki iç epikondil
 * dinlenme duruşunda da yandan çıplak görünür (gerçekte de deri altında elle tutulur), sayılmaz.
 */
const OFFSETS = [-0.02, -0.01, 0, 0.01];

/**
 * Bükülmenin içinden bakış: her kesitte (OFFSETS) dirsek eksenine yönelen 17 ışın (iç açının %80'i, dinlenmede önden ±45°).
 * Sonuç kesit başına: kemiğe ilk çarpan ışın sayısı ve ilk görünen yüzeyin eksene en küçük uzaklığı.
 */
function innerView(F, s, muscles, bone) {
  const E = F.pos[`forearm_${s}`], u = F.pos[`upperarm_${s}`].clone().sub(E).normalize(), f = F.pos[`hand_${s}`].clone().sub(E).normalize();
  const flex = 180 - (u.angleTo(f) * 180) / Math.PI;
  const q = F.quat[`upperarm_${s}`];
  const n = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  const med = n.clone().multiplyScalar(s === 'R' ? 1 : -1); // iç yan (gövdeye doğru)
  const c = flex > 40 ? u.clone().add(f) : new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  c.addScaledVector(n, -c.dot(n)).normalize();
  const half = Math.min(45, (0.8 * (180 - flex)) / 2);
  const near = (P, I, R) => { const t = []; for (let k = 0; k < I.length; k += 3) { const a = I[k] * 3; if (Math.hypot(P[a] - E.x, P[a + 1] - E.y, P[a + 2] - E.z) < R) t.push(k); } return t; };
  const ms = muscles.map((m) => ({ P: m.P, I: m.index, tris: near(m.P, m.index, 0.14) }));
  const bt = near(bone.P, bone.index, 0.08);
  return OFFSETS.map((off) => {
    let rmin = Infinity, bones = 0;
    for (let al = -half; al <= half + 1e-6; al += half / 8) {
      const d = c.clone().applyAxisAngle(n, (al * Math.PI) / 180).negate();
      const o = E.clone().addScaledVector(med, off).addScaledVector(d, -0.3);
      const H = [], B = [];
      for (const m of ms) hits(o, d, m.P, m.I, m.tris, H);
      hits(o, d, bone.P, bone.index, bt, B);
      const ta = Math.min(Infinity, ...H), tb = Math.min(Infinity, ...B);
      if (tb < ta) bones++;
      const t = Math.min(ta, tb);
      if (!isFinite(t)) continue;
      const p = o.clone().addScaledVector(d, t).sub(E);
      rmin = Math.min(rmin, p.addScaledVector(n, -p.dot(n)).length());
    }
    return { off, rmin, bones, flex };
  });
}

let body, muscles, bone;
const view = (pose, s) => {
  const F = fk(pose), mats = skinMatrices(F, body.jointOf);
  return innerView(F, s, muscles.filter((m) => m.side === s).map((m) => ({ ...m, P: skin(m, mats) })), { ...bone, P: skin(bone, mats) });
};
beforeAll(async () => {
  body = await loadBody();
  muscles = body.meshes.filter((m) => m.kind === 'muscle' && (m.side === 'L' || m.side === 'R') && armKey(m.key)).map((m) => {
    const c = { ...m, skinIndex: m.skinIndex.slice(), skinWeight: m.skinWeight.slice() };
    fixMuscleWeights(c.name, c.positions, c.skinIndex, c.skinWeight, body.jointOf);
    return c;
  });
  bone = body.meshes.find((m) => m.kind === 'bone');
}, 120000);

const cm = (x) => Math.round(x * 1000) / 10;

/** Kol kaslarının (biceps, brachialis) dirsek çevresindeki (6 cm) köşelerinin ön kol kaslarının içine en derin girişi (m). */
const UPPER = ['biceps_brachii_long', 'biceps_brachii_short', 'brachialis'];
const FORE = ['brachioradialis', 'pronator_teres', 'extensor_carpi_radialis_longus', 'flexor_carpi_radialis', 'palmaris_longus', 'flexor_digitorum_superficialis', 'flexor_carpi_ulnaris'];
function penetration(pose, s) {
  const F = fk(pose), mats = skinMatrices(F, body.jointOf), E = F.pos[`forearm_${s}`];
  const P = new Map(muscles.filter((m) => m.side === s && (UPPER.includes(m.key) || FORE.includes(m.key))).map((m) => [m.key, { m, P: skin(m, mats) }]));
  let worst = 0, who = '';
  for (const ka of UPPER) for (const kb of FORE) {
    const A = P.get(ka).P, B = P.get(kb);
    for (let i = 0; i < A.length; i += 6) {
      const x = A[i], y = A[i + 1], z = A[i + 2];
      if (Math.hypot(x - E.x, y - E.y, z - E.z) > 0.06 || !inside(x, y, z, B.P, B.m.index)) continue;
      let d = Infinity;
      for (let j = 0; j < B.P.length; j += 3) d = Math.min(d, (B.P[j] - x) ** 2 + (B.P[j + 1] - y) ** 2 + (B.P[j + 2] - z) ** 2);
      if (Math.sqrt(d) > worst) { worst = Math.sqrt(d); who = `${ka} in ${kb}`; }
    }
  }
  return { worst, who };
}

describe('elbow fossa: no gap opens on the inside of the bent elbow', () => {
  const cases = [
    ['elbow 90°', stand(90)], ['elbow 130°', stand(130)],
    ['side_lying_external_rotation', samplePose(motionOf('side_lying_external_rotation').keys, 0)],
  ];
  it('looking into the bend, no ray reaches the bone between the muscles (the humerus used to show through the fossa)', () => {
    // 90°'de ölçülür: 130°'nin üstünde iç epikondil kıvrımın içinde kalır ve yalnız bu açıdan görünür (dinlenmede yandan da çıplak).
    for (const [label, pose] of cases.filter(([l]) => l !== 'elbow 130°')) for (const s of ['L', 'R']) {
      const flexed = view(pose, s);
      if (flexed[0].flex < 60) continue; // tek kollu harekette dinlenen kol
      for (const r of flexed) expect(r.bones, `${label} ${s} ${cm(r.off)} cm: rays that hit the bone first`).toBe(0);
    }
  });
  it('the first visible surface does not sink more than 1 cm below the muscle cover of the straight elbow (gap depth ≤ 1 cm)', () => {
    for (const s of ['L', 'R']) {
      const rest = view(stand(0), s);
      for (const [label, pose] of cases) {
        const flexed = view(pose, s);
        if (flexed[0].flex < 60) continue;
        flexed.forEach((r, i) => expect(cm(rest[i].rmin - r.rmin), `${label} ${s} ${cm(r.off)} cm: gap depth (cm)`).toBeLessThanOrEqual(1));
      }
    }
  });
  it('closing the gap does not push the upper-arm muscles more than 1 cm into the forearm muscles', () => {
    // Ölçüm (sağ kol): önce 90° 0,2, 130° 0,5, dumbbell curl tepesi (146°) 0,7 cm; sonra 0,4 / 0,8 / 0,8 cm.
    for (const [label, pose] of [...cases, ['dumbbell_curl top', samplePose(motionOf('dumbbell_curl').keys, 0.5)]]) for (const s of ['L', 'R']) {
      const { worst, who } = penetration(pose, s);
      expect(cm(worst), `${label} ${s}: ${who} (cm)`).toBeLessThanOrEqual(1);
    }
  });
  it('left and right elbows look the same', () => {
    for (const fl of [90, 130]) {
      const L = view(stand(fl), 'L'), R = view(stand(fl), 'R');
      L.forEach((l, i) => {
        // Kemik ışını sayısı yalnız 90°'de (kemik ölçütünün açısı): 130°'de iç epikondil kıvrımın içinde, tek ışınla sol/sağ
        // mesh farkı (1–2) değişiyor; düzeltmeden önce de böyleydi.
        if (fl === 90) expect(l.bones, `${fl}° ${cm(l.off)} cm bone rays`).toBe(R[i].bones);
        expect(Math.abs(l.rmin - R[i].rmin), `${fl}° ${cm(l.off)} cm cover L–R (m)`).toBeLessThan(0.005);
      });
    }
  });
});

describe('elbowWeights (rule)', () => {
  const jointOf = ['upperarm_R', 'forearm_R', 'hand_R'];
  const E = BIND_POS.forearm_R;
  const one = (dx, dy, dz, g) => ({ p: [E[0] + dx, E[1] + dy, E[2] + dz], idx: Uint16Array.from([0, 1, 0, 0]), w: Float32Array.from([1 - g, g, 0, 0]) });
  const run = (v) => { elbowWeights(v.p, v.idx, v.w, jointOf, 'R', BIND_POS); return { g: v.w[1], sum: v.w[0] + v.w[1] }; };
  it('on the front of the elbow, tissue mostly on one bone goes fully to that bone; the middle of the old band stays a blend', () => {
    // Önde 3 cm, iç yana kaymadan: eski geçişin ortası (0,5 ± k) yeni geçiş.
    expect(run(one(0, 0.02, 0.03, 0.5 - ELBOW.k)).g).toBeCloseTo(0, 6);
    expect(run(one(0, -0.02, 0.03, 0.5 + ELBOW.k)).g).toBeCloseTo(1, 6);
    expect(run(one(0, 0, 0.03, 0.5)).g).toBeCloseTo(0.5, 6);
  });
  it('leaves the back of the elbow (triceps over the olecranon) and the medial epicondyle with the wide blend', () => {
    expect(run(one(0, 0.01, -0.03, 0.3)).g).toBeCloseTo(0.3, 6);
    expect(run(one(0.035, 0.01, 0.02, 0.3)).g).toBeCloseTo(0.3, 6);
  });
  it('keeps the weight sum', () => {
    for (const g of [0.1, 0.35, 0.6, 0.9]) expect(run(one(-0.01, 0, 0.02, g)).sum).toBeCloseTo(1, 6);
  });
});
