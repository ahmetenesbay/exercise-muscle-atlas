// İki elle tutulan tek alet sert cisimdir; dikey preslerin tepesinde kollar dikeye yakın; oturarak dambıl preslerinde sırt
// destekli sehpa (2026-12-18 denetimi: wide_grip_seated_cable_row Ö1, arnold_press / seated_dumbbell_shoulder_press /
// barbell_overhead_press D3–D4).
//  - Geniş tutuşlu kablo row'da iki el kabloya iki ayrı çubukla ("Y/V") bağlıydı ve biçimi evreye göre değişiyordu; el aralığı
//    tekrar boyunca 12 cm oynuyordu. Aynı kök: kablonun iki elli sapı (ve iki elle tutulan dambıl / kettlebell) rigid.js'te sert
//    alet sayılmıyordu, el aralığı serbestti.
//  - Dambıl preslerinin tepesinde bilekler omuz ekleminin ~1,9 katı açıktaydı, omuz→avuç doğrusu dikeyden 15° dışa ("V").
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { gripPoint } from '../motion/hands.js';
import { createProp, placeProp } from '../motion/props.js';

const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);
const N = 24;
const D = 180 / Math.PI;
const V = () => new THREE.Vector3();
const J = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
const gripW = (F) => gripPoint(F, 'L', V()).distanceTo(gripPoint(F, 'R', V()));

/** İki elde tutulan tek sert alet (halat, ip ve lastik esnek: sayılmaz). */
const RIGID = new Set(['barbell', 'ez_bar', 'pullup_bar', 'handle_bar', 'roller', 'dumbbell', 'kettlebell', 'plate', 'cable']);
const held = Object.keys(catalog).flatMap((id) => {
  const m = motionOf(id);
  const p = m.props.find((q) => q.attach === 'hands' && RIGID.has(q.type) && !q.toBar && q.grip !== 'rope');
  return p ? [[id, m, p]] : [];
});
/** Kısa aletlerde eller aletin üstünde: iki avuç yan yana (kettlebell kulpu, tek kablo sapı) ya da dambılın plakasını kavrar. */
// Plaka iki yan kenarından tutulur (hands.js RIM_PLATE, Ø 32 cm): tutma noktaları çap kadar ayrı (plate-rim.test.js).
const SHORT = { dumbbell: 0.12, kettlebell: 0.12, plate: 0.33 };

describe('an object held in both hands is rigid: the hands keep their spacing every phase', () => {
  it('finds the two-handed holds', () => expect(held.length).toBeGreaterThan(35));
  for (const [id, m, p] of held) {
    it(`${id} (${p.type}${p.grip ? `:${p.grip}` : ''})`, () => {
      const w = Array.from({ length: N }, (_, i) => gripW(fk(samplePose(m.keys, i / N))));
      expect(Math.max(...w) - Math.min(...w), 'grip spacing change over the rep (m)').toBeLessThan(0.01);
      if (SHORT[p.type]) expect(Math.max(...w), 'both hands on the object (m)').toBeLessThan(SHORT[p.type]);
    });
  }
});

describe('a cable held in both hands ends in one rigid handle', () => {
  const cables = Object.keys(catalog).flatMap((id) => {
    const m = motionOf(id);
    const c = m.props.find((p) => p.type === 'cable' && p.attach === 'hands' && p.grip !== 'rope');
    return c ? [[id, m, c]] : [];
  });
  it('finds the two-handed cable exercises', () => expect(cables.length).toBeGreaterThan(8));
  for (const [id, m, spec] of cables) {
    it(`${id}: a wide grip holds a straight bar; a close V handle keeps its shape`, () => {
      const obj = createProp(spec);
      const struts = [];
      for (let i = 0; i < N; i++) {
        const F = fk(samplePose(m.keys, i / N));
        placeProp(obj, J(F));
        // Eller 25 cm'den açıksa tek düz çubuk tutulur (kablo barın ortasına bağlı): iki ayrı sap ve halat yok.
        if (gripW(F) > 0.25) expect(spec.toBar, `f${i} wide grip on a straight bar`).toBe(true);
        const r = ['rope_L', 'rope_R'].map((n) => obj.getObjectByName(n)).filter((o) => o?.visible);
        if (r.length === 2) struts.push(r.map((o) => o.scale.y));
      }
      if (struts.length) {
        // V sapı: iki kısa kolu sapların ortasından bağlantı halkasına; boyları tekrar boyunca sabit.
        const flat = struts.flat();
        expect(Math.max(...flat) - Math.min(...flat), 'V handle arm length change (m)').toBeLessThan(0.01);
      }
    });
  }
  it('wide_grip_seated_cable_row: a straight bar handle, the cable clipped to its middle', () => {
    const m = motionOf('wide_grip_seated_cable_row');
    expect(m.props.some((p) => p.type === 'handle_bar' && p.attach === 'hands')).toBe(true);
    expect(m.props.find((p) => p.type === 'cable').toBar).toBe(true);
  });
});

describe('vertical presses: at lockout the forearms and arms are near vertical, hands over the shoulders', () => {
  const presses = Object.keys(catalog).filter((id) => catalog[id].pattern === 'overhead_press' && !catalog[id].params.unilateral && catalog[id].params.load !== 'machine');
  it('finds the free-weight overhead presses', () => expect(presses.length).toBeGreaterThanOrEqual(3));
  for (const id of presses) {
    it(`${id}: lockout (phase 0.5)`, () => {
      const F = fk(samplePose(motionOf(id).keys, 0.5));
      const inv = F.quat.chest.clone().invert();
      const c = (v) => v.clone().sub(F.pos.chest).applyQuaternion(inv);
      for (const s of ['L', 'R']) {
        const sh = c(F.pos[`upperarm_${s}`]), el = c(F.pos[`forearm_${s}`]), wr = c(F.pos[`hand_${s}`]), g = c(gripPoint(F, s, V()));
        expect(wr.clone().sub(el).angleTo(new THREE.Vector3(0, 1, 0)) * D, `${s} forearm from vertical (deg)`).toBeLessThan(10);
        const arm = g.clone().sub(sh);
        expect(Math.atan2(Math.abs(arm.x), arm.y) * D, `${s} shoulder→palm from vertical, front view (deg)`).toBeLessThan(10);
      }
      // Omuz genişliği: iki omuz ekleminin arası (~0,32 m; deltoidlerin dış yüzü ~0,47 m). Dambıllar omuzların üstünde: ≤ 1,4 kat.
      // Barlı preste tutuş alt pozdan gelir (bar köprücükte, ön kol dikey, eller omuzların hemen dışında: ~0,50 m = deltoid
      // dışının 1,07 katı); kilitte kollar en çok ~9° açılır. Sınır 1,6 kat.
      const k = catalog[id].params.load === 'barbell' ? 1.6 : 1.4;
      const shoulders = F.pos.upperarm_L.distanceTo(F.pos.upperarm_R);
      expect(gripW(F) / shoulders, 'hand spacing / shoulder-joint spacing').toBeLessThan(k);
    });
  }
});

describe('seated dumbbell shoulder presses sit on a back-supported (upright adjustable) bench', () => {
  for (const id of ['arnold_press', 'seated_dumbbell_shoulder_press']) {
    it(id, () => {
      const m = motionOf(id);
      expect(m.props.some((p) => p.type === 'bench' && p.attach === 'seat'), 'no backless stool').toBe(false);
      const spec = m.props.find((p) => p.type === 'pad' && p.attach === 'under' && p.side === 'back');
      expect(spec, 'back pad').toBeTruthy();
      const obj = createProp(spec);
      for (let i = 0; i < N; i += 4) {
        const F = fk(samplePose(m.keys, i / N));
        placeProp(obj, J(F));
        const pad = obj.getObjectByName('pad');
        const along = new THREE.Vector3(0, 0, 1).applyQuaternion(pad.quaternion);
        expect(Math.abs(along.y), `f${i} back pad upright (sin of slope)`).toBeGreaterThan(Math.sin(70 / D));
        // Minder sırtın arkasında, oturak uylukların altında.
        const back = new THREE.Vector3(0, 0, -1).applyQuaternion(F.quat.chest);
        expect(pad.position.clone().sub(F.pos.chest).dot(back), `f${i} pad behind the back (m)`).toBeGreaterThan(0.08);
        expect(obj.getObjectByName('hipSeat').visible, `f${i} seat under the thighs`).toBe(true);
      }
    });
  }
});
