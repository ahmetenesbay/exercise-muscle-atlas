// Anatomik tutarlılık denetimi: katalogdaki her hareket için tüm döngü (24 evre) fk'dan geçirilir ve
//  - eklem hareket genişliği (AAOS / AMA klinik sınırları, anatomy.js ROM tablosu),
//  - ani sıçrama yok (komşu örneklerde eklem hızı ≤ 720°/s, leğen ≤ 2,5 m/s),
//  - iki taraflı harekette sağ-sol simetri (≤ 10°),
//  - eklem zeminin altına inmez, yerdeki ayak 6 cm'den fazla kaymaz,
//  - sert bar iki elde sabit genişlikte ve yatay, sırttaki bara eller değer, makine kolu sert
// denetlenir. Eşikler ve gerekçeleri anatomy.js'te. İhlal bir hatadır; eşik gevşetmek yerine poz düzeltilir.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { BIND, buildPose, samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { createProp, placeProp } from '../motion/props.js';
import { measure, violations, ROM, checkMotion, twistDeg } from '../motion/anatomy.js';

/**
 * Bilinen, düzeltilemeyen sapma (hareket → izin verilen ROM satırları).
 * bird_dog: kol yerde düz el pozundan öne uzanan serbest el pozuna geçerken (anahtarlar arası) bilek 45° radyal sapıyor;
 * iki el duruşu (yere düz basan / havada) arasında ara anahtar yok ve serbest elin bilek eksenini elle ayarlamak ön kol dönmesini bozuyor.
 */
const WAIVED = {
  bird_dog: ['wrist_dev'],
};

const ids = Object.keys(catalog);

describe('catalogue', () => {
  it('covers every exercise', () => expect(ids.length).toBe(141));
  it('waivers name real exercises and real ROM rows', () => {
    for (const [id, rows] of Object.entries(WAIVED)) {
      expect(catalog[id], id).toBeTruthy();
      for (const r of rows) expect(ROM[r], r).toBeTruthy();
    }
  });
});

describe('anatomical measurement', () => {
  it('bind pose is neutral: all clinical angles ≈ 0 except the built-in wrist/ankle offsets', () => {
    const m = measure(BIND);
    for (const k of ['hip_flex_L', 'knee_flex_L', 'elbow_flex_L', 'sh_elev_L', 'trunk_flex', 'neck_flex', 'trunk_lat', 'trunk_rot']) expect(Math.abs(m[k]), k).toBeLessThan(1);
  });
  it('knee flexion is positive when the shin goes backward, hip flexion when the thigh goes forward, elbow flexion when the forearm goes forward', () => {
    const p = buildPose({ legs: { L: { thigh: [0, -0.7, 0.7], shin: [0, -0.2, -0.98] } }, arms: { L: { upper: [0, -1, 0], fore: [0, -0.2, 0.98], hint: [0, 0, 1] } } });
    const m = measure(p);
    expect(m.hip_flex_L).toBeGreaterThan(40);
    expect(m.knee_flex_L).toBeGreaterThan(60);
    expect(m.elbow_flex_L).toBeGreaterThan(60);
  });
  it('left and right sides measure symmetrically for a mirrored pose', () => {
    const p = buildPose({ legs: { L: { thigh: [0.2, -0.8, 0.5], shin: [0.1, -0.7, -0.4] }, R: { thigh: [-0.2, -0.8, 0.5], shin: [-0.1, -0.7, -0.4] } } });
    const m = measure(p);
    for (const k of ['hip_flex', 'hip_abd', 'knee_flex', 'ankle_dorsi']) expect(m[`${k}_L`], k).toBeCloseTo(m[`${k}_R`], 0);
  });
  it('swing-twist reads a rotation about the bone axis', () => {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(40));
    expect(twistDeg(q)).toBeCloseTo(40, 3);
  });
  it('flags a hyperextended knee and an impossible elbow', () => {
    const bad = { ...BIND, joints: { shin_L: [-30, 0, 0], forearm_R: [-170, 0, 0] } };
    expect(violations(bad).map((v) => v.key)).toEqual(expect.arrayContaining(['knee_flex_L', 'elbow_flex_R']));
  });
});

describe('every exercise is anatomically sane over its whole loop', () => {
  for (const id of ids) {
    it(id, () => {
      const entry = catalog[id];
      const motion = PATTERNS[entry.pattern](entry.params, id);
      const waived = WAIVED[id] ?? [];
      const issues = checkMotion(id, entry, motion).filter((i) => !waived.some((w) => i.startsWith(`ROM: ${w}`)));
      expect(issues, `${id}\n${issues.join('\n')}`).toEqual([]);
    });
  }
});

describe('cable handles hang across the cable, the cable stops at the handle', () => {
  const cable = ids.filter((id) => PATTERNS[catalog[id].pattern](catalog[id].params, id).props.some((p) => p.type === 'cable' && p.anchor && p.grips !== false && !p.toBar && /^hand_[LR]$/.test(p.attach)));
  it('finds the handle-held cable exercises', () => expect(cable.length).toBeGreaterThan(5));
  for (const id of cable) {
    it(id, () => {
      const m = PATTERNS[catalog[id].pattern](catalog[id].params, id);
      for (const spec of m.props.filter((p) => p.type === 'cable' && p.anchor && p.grips !== false && !p.toBar && /^hand_[LR]$/.test(p.attach))) {
        const obj = createProp(spec);
        for (let i = 0; i < 24; i++) {
          const F = fk(samplePose(m.keys, i / 24));
          placeProp(obj, { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
          const ln = obj.getObjectByName('line');
          const d = new THREE.Vector3(0, 1, 0).applyQuaternion(ln.quaternion);
          for (const s of ['L', 'R']) {
            const h = obj.getObjectByName(`handle_${s}`);
            if (!h?.visible) continue;
            const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(h.quaternion);
            expect(Math.abs(ax.dot(d)), `${id} ${s} phase ${i}: handle along the cable`).toBeLessThan(0.45);
          }
          // Çizgi bir ucunda bağlantı noktasında biter.
          const a = ln.position.clone().addScaledVector(d, -ln.scale.y / 2), b = ln.position.clone().addScaledVector(d, ln.scale.y / 2);
          const anchor = new THREE.Vector3(...spec.anchor);
          expect(Math.min(a.distanceTo(anchor), b.distanceTo(anchor)), `${id} cable end at the pulley`).toBeLessThan(0.01);
        }
      }
    });
  }
});

describe('props only use boolean visibility', () => {
  // three.js çizimi `visible === false` ile atlar; 0 / undefined gizlemez (lastik hareketlerinde sap orijinde çiziliyordu).
  for (const id of ids) {
    it(id, () => {
      const m = PATTERNS[catalog[id].pattern](catalog[id].params, id);
      const F = fk(samplePose(m.keys, 0));
      for (const spec of m.props) {
        const obj = createProp(spec);
        placeProp(obj, { pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
        obj.traverse((o) => expect(typeof o.visible, `${id} ${spec.type} ${o.name}`).toBe('boolean'));
      }
    });
  }
});
