// 45° sehpada sırt uzatma (back_extension). Denetim (back_extension #2, #3): başlangıçta gövde bacak çizgisinden yalnız ~67°
// bükülüydü (referansta gövde aşağı sarkar, kalça ~85–100° bükülü); kollar göğüste çaprazken omuz kasları "burgu gibi" bükülüyordu.
// Çapraz kolun kökü: avucu karşı omuza götürmek üst kolu kendi ekseninde ~90° içe döndürüyor (en iyi dirsek yönüyle bile ≥ 86°).
// Doğrusal deri (dönme kemiği yok) bu dönmeyi deltoidin ucunda topluyor: lifler burgu gibi sarılıyor. Eller başın arkasında
// (Wu ve ark. EMG ölçümünün kol duruşu) üst kol dönmesiz kalkar.
import { describe, it, expect } from 'vitest';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { twistDeg } from '../motion/anatomy.js';

const R2D = 180 / Math.PI;
const m = PATTERNS.back_extension(catalog.back_extension.params, 'back_extension');
/** Gövde (leğen → boyun) ile bacak çizgisi (ayak bilekleri ortası → leğen) arasındaki açı: kalçanın bükülmesi. */
const hipBend = (F) => {
  const trunk = F.pos.neck.clone().sub(F.pos.pelvis);
  const leg = F.pos.pelvis.clone().sub(F.pos.foot_L.clone().add(F.pos.foot_R).multiplyScalar(0.5));
  return trunk.angleTo(leg) * R2D;
};

describe('back extension on the 45° bench', () => {
  it('starts with the trunk hanging down from the pad: hip bent 85–100° from the leg line', () => {
    const a = hipBend(fk(m.keys[0]));
    expect(a, 'start hip bend (°)').toBeGreaterThanOrEqual(85);
    expect(a, 'start hip bend (°)').toBeLessThanOrEqual(100);
  });
  it('ends with the trunk in line with the legs (≤ 10°), not arched back', () => {
    expect(hipBend(fk(m.keys[1])), 'top hip bend (°)').toBeLessThanOrEqual(10);
  });
  it('the arms are held without wringing the shoulder: upper-arm twist ≤ 45° all the way', () => {
    // Deri üst kolu göğse göre döndürür: dönmenin kemik eksenindeki payı (swing-twist), bağlama duruşuna göre. measure().sh_rot
    // kol 130°'den yükseğe kalkınca ölçmüyor; burada doğrudan göğüs → üst kol dönüşünden okunur.
    for (let f = 0; f < 8; f++) {
      const F = fk(samplePose(m.keys, f / 8));
      for (const s of ['L', 'R']) {
        const q = F.quat.chest.clone().invert().multiply(F.quat[`upperarm_${s}`]);
        expect(Math.abs(twistDeg(q)), `f${f} ${s} upper-arm twist (°)`).toBeLessThanOrEqual(45);
      }
    }
  });
});
