// Çakışma: vücut kemik başına kapsüllerle temsil edilir. Her hareketin 24 evresinde
//  - bar (iki elle tutulan düz alet) bacak ve gövde kapsüllerine girmez,
//  - ön kol / el gövdenin içine girmez (yüzeye değebilir).
// Yarıçaplar modelin kas yüzeyinden ölçülen en küçük kalınlıklardır (gerçekte yumuşak doku biraz ezilir).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk, BIND_POS } from '../motion/fk.js';
import { loadBody } from './helpers/body-model.js';
import { gripPoint } from '../motion/hands.js';

const ids = Object.keys(catalog);
const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);

/** İki doğru parçası arasındaki en kısa uzaklık. */
export function segSeg(p1, q1, p2, q2) {
  const d1 = q1.clone().sub(p1), d2 = q2.clone().sub(p2), r = p1.clone().sub(p2);
  const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r);
  let s, t;
  if (a < 1e-12 && e < 1e-12) return p1.distanceTo(p2);
  if (a < 1e-12) { s = 0; t = THREE.MathUtils.clamp(f / e, 0, 1); }
  else {
    const c = d1.dot(r);
    if (e < 1e-12) { t = 0; s = THREE.MathUtils.clamp(-c / a, 0, 1); }
    else {
      const b = d1.dot(d2), den = a * e - b * b;
      s = den > 1e-12 ? THREE.MathUtils.clamp((b * f - c * e) / den, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = THREE.MathUtils.clamp(-c / a, 0, 1); }
      else if (t > 1) { t = 1; s = THREE.MathUtils.clamp((b - c) / a, 0, 1); }
    }
  }
  return p1.clone().addScaledVector(d1, s).distanceTo(p2.clone().addScaledVector(d2, t));
}

const LEG = { thigh: 0.072, shin: 0.045 };
const TORSO = 0.08;
const BAR_R = 0.014;
const capsules = (F) => {
  const out = [];
  for (const s of ['L', 'R']) {
    out.push([`thigh_${s}`, F.pos[`thigh_${s}`], F.pos[`shin_${s}`], LEG.thigh]);
    out.push([`shin_${s}`, F.pos[`shin_${s}`], F.pos[`foot_${s}`], LEG.shin]);
  }
  out.push(['torso', F.pos.spine, F.pos.neck, TORSO]);
  out.push(['belly', F.pos.pelvis, F.pos.spine, TORSO]);
  return out;
};
/** İki elle tutulan düz, sert çubuklar: halter, EZ bar, kablo barı, barfiks barı. */
const BARS = ['barbell', 'ez_bar', 'handle_bar', 'pullup_bar'];

describe('a held bar never passes through the legs or the trunk', () => {
  // Kablo barı da (wide_grip_seated_cable_row'da çekiş sonunda bar karnın içinden geçiyordu) ve bel (leğen → bel omuru) de sayılır.
  const barred = ids.filter((id) => motionOf(id).props.some((p) => p.attach === 'hands' && BARS.includes(p.type)));
  it('finds the bar exercises', () => expect(barred.length).toBeGreaterThan(25));
  for (const id of barred) {
    it(id, () => {
      const m = motionOf(id);
      for (let i = 0; i < 24; i++) {
        const F = fk(samplePose(m.keys, i / 24));
        const a = gripPoint(F, 'L', new THREE.Vector3()), b = gripPoint(F, 'R', new THREE.Vector3());
        // Bar avuçlar arasında (dışarıdaki kısım plakaya kadar vücuttan uzakta).
        for (const [name, p, q, r] of capsules(F)) {
          expect(segSeg(a, b, p, q), `${id} phase ${i}: bar inside ${name}`).toBeGreaterThan(r + BAR_R - 0.005);
        }
      }
    });
  }
});

// Gövdenin ön yüzü kapsülden derindedir (karın omurganın ~14 cm önünde): bar eksene göre dışarıda görünüp karnın içinde kalabilir.
// Ön yüz modelden okunur (bağlama duruşu, orta hattın ±8 cm'si, 2 cm'lik yükseklik dilimlerinde en öndeki kas köşesi). Barın ortası
// en yakın gövde kemiğinin (leğen/bel/göğüs) çerçevesinde bağlama duruşuna taşınır ve o yükseklikteki ön yüzle karşılaştırılır.
describe('a bar held in both hands never sinks into the front of the trunk', async () => {
  const { meshes } = await loadBody();
  const front = new Map();
  for (const m of meshes) {
    if (m.kind !== 'muscle') continue;
    const p = m.positions;
    for (let i = 0; i < p.length; i += 3) {
      if (Math.abs(p[i]) > 0.08) continue;
      const b = Math.round(p[i + 1] / 0.02);
      if (p[i + 2] > (front.get(b) ?? -1)) front.set(b, p[i + 2]);
    }
  }
  /** Barın ortasının gövde ön yüzünden önde kaldığı mesafe (m; eksi: gövdenin içinde), gövdenin önünde değilse null. */
  const gapOf = (F, M) => {
    let j = 'pelvis';
    for (const k of ['spine', 'chest']) if (M.clone().sub(F.pos[k]).applyQuaternion(F.quat[k].clone().invert()).y >= 0) j = k;
    const B = M.clone().sub(F.pos[j]).applyQuaternion(F.quat[j].clone().invert()).add(new THREE.Vector3(...BIND_POS[j]));
    if (Math.abs(B.x) > 0.08 || B.y < 0.8 || B.y > 1.38 || B.z < -0.04) return null;
    return B.z - front.get(Math.round(B.y / 0.02));
  };
  const barMid = (F) => gripPoint(F, 'L', new THREE.Vector3()).add(gripPoint(F, 'R', new THREE.Vector3())).multiplyScalar(0.5);
  for (const id of ids.filter((x) => motionOf(x).props.some((p) => p.attach === 'hands' && BARS.includes(p.type)))) {
    // Bar göğse/karına değebilir (bench'te göğse iner, inverted row'da göğüs bara gelir): yumuşak doku ≤ 1 cm ezilir.
    it(id, () => {
      const m = motionOf(id);
      for (let i = 0; i < 24; i++) {
        const F = fk(samplePose(m.keys, i / 24));
        const g = gapOf(F, barMid(F));
        if (g !== null) expect(g, `${id} phase ${i}: bar centre in front of the trunk surface (m)`).toBeGreaterThan(-0.01);
      }
    });
  }
  it('wide-grip seated cable row: at the end of the pull the bar is 3–5 cm in front of the belly / lower chest', () => {
    const m = motionOf('wide_grip_seated_cable_row');
    const F = fk(m.keys[1]);
    const g = gapOf(F, barMid(F));
    expect(g, 'end-of-pull bar gap (m)').toBeGreaterThanOrEqual(0.03);
    expect(g, 'end-of-pull bar gap (m)').toBeLessThanOrEqual(0.05);
  });
});

describe('forearms and hands stay out of the trunk', () => {
  for (const id of ids) {
    it(id, () => {
      const m = motionOf(id);
      for (let i = 0; i < 24; i += 2) {
        const F = fk(samplePose(m.keys, i / 24));
        for (const s of ['L', 'R']) {
          const d = segSeg(F.pos[`forearm_${s}`], F.pos[`hand_${s}`], F.pos.pelvis, F.pos.neck);
          expect(d, `${id} phase ${i}: ${s} forearm inside the trunk`).toBeGreaterThan(0.07);
        }
      }
    });
  }
});
