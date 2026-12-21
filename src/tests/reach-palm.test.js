// Kural: kalıpların kol ters kinematiği reach(palm, pole) avucu istenen noktaya koyar. Eskiden kapalı formdu ve kemikleri düz sayıyordu;
// modelin kol kemikleri bağlama duruşunda eğik (omuz→dirsek 9°, dirsek→bilek 12° dışa), bu yüzden avuç hedefin 10–15 cm uzağına
// düşüyordu (katalogun 83 hareketinde: bench'te bar köprücükte, sırtta barın altında eller, kablo saplarında el yanlış yerde).
// Avuç: bilekten ön kol doğrultusunda 7,5 cm (kit.js FOREARM = 0,253 + 0,075; aletler avuca takılır). Ölçüler göğüs çerçevesinde.
import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';

/** Katalog kurulurken yapılan her reach çağrısı: { id, palm, pole, arm }. */
const calls = [];
let current = null;
vi.mock('../motion/kit.js', async (importOriginal) => {
  const kit = await importOriginal();
  return { ...kit, reach: (palm, pole) => { const arm = kit.reach(palm, pole); calls.push({ id: current, palm, pole, arm }); return arm; } };
});

/** Kaydedilmeyen asıl modül (çalışma alanı testleri katalog kaydına karışmasın). */
const kit = await vi.importActual('../motion/kit.js');
const { buildPose } = await import('../motion/pose.js');
const { fk } = await import('../motion/fk.js');
const { PATTERNS } = await import('../motion/patterns.js');
const catalog = (await import('../data/exercises.json')).default;

/** Sol kolun avucu ve omuz eklemi, göğüs çerçevesinde (kit.js ile aynı tanım, ama gerçek modelin ileri kinematiğinden). */
function armOf(arm) {
  const F = fk(buildPose({ arms: { L: arm } }));
  const chest = (v) => v.sub(F.pos.chest).applyQuaternion(F.quat.chest.clone().invert());
  const f = F.pos.hand_L.clone().sub(F.pos.forearm_L).normalize();
  return { palm: chest(F.pos.hand_L.clone().addScaledVector(f, 0.075)), shoulder: chest(F.pos.upperarm_L.clone()) };
}
const palmOf = (arm) => armOf(arm).palm;
const S = new THREE.Vector3(...kit.SHOULDER_L);
/** Kol düzken avucun omuzdan uzaklığı (~0,625 m): bundan uzak hedefe varılamaz, kol hedefe doğru uzanır. */
const REACH_MAX = (({ palm, shoulder }) => palm.distanceTo(shoulder))(armOf({ upper: [0, -1, 0], fore: [0, -1, 0], hint: [0, 0, 1] }));
/** Iskalama payı: bench'te ≤ 1 mm; varılamayan hedefte dirseğin tam kilitlenmemesi (4 mm) ve yuvarlama için 5 mm. */
const TOL = 0.005;
/**
 * Avucun hedefe uzaklığı, varılamayan kısım düşülerek. Omuz eklemi kolla birlikte kalkar (köprücük, omuz ritmi): erim o anki omuzdan.
 */
const miss = (c) => {
  const t = new THREE.Vector3(...c.palm), { palm, shoulder } = armOf(c.arm);
  return palm.distanceTo(t) - Math.max(0, t.distanceTo(shoulder) - REACH_MAX);
};

describe('reach(): the palm lands on its target anywhere in the arm\'s workspace', () => {
  const poles = [[1, -1, 0], [1, 0, -0.5], [0.3, -1, -0.3], [0, 0, -1], [0, -1, 0.3]];
  const targets = [];
  for (const x of [0.05, 0.2, 0.4]) for (const y of [-0.3, 0, 0.25, 0.55, 0.85]) for (const z of [-0.05, 0.15, 0.4]) {
    const d = new THREE.Vector3(x, y, z).distanceTo(S);
    if (d > 0.2 && d < REACH_MAX - 0.02) targets.push([x, y, z]);
  }
  it(`covers the workspace (${targets.length} targets × ${poles.length} elbow poles)`, () => expect(targets.length).toBeGreaterThan(20));
  // Kutup hedef doğrultusuna paralelse (|cos| > 0,9) dirsek düzlemi tanımsız: o eşleşmeler sınanmaz (katalogda yok, aşağıdaki test bakar).
  const posed = (t, pole) => Math.abs(new THREE.Vector3(...t).sub(S).normalize().dot(new THREE.Vector3(...pole).normalize())) < 0.9;
  for (const pole of poles) it(`elbow pole ${pole}`, () => {
    const worst = Math.max(...targets.filter((t) => posed(t, pole)).map((t) => palmOf(kit.reach(t, pole)).distanceTo(new THREE.Vector3(...t))));
    expect(worst, 'largest palm miss (m)').toBeLessThan(TOL);
  });
  it('an out-of-reach target: the straight arm points at it', () => {
    const t = new THREE.Vector3(0.9, 0.3, 0.4);
    const { palm: p, shoulder: sh } = armOf(kit.reach(t.toArray(), [0, -1, 0]));
    expect(p.clone().sub(sh).normalize().angleTo(t.clone().sub(sh).normalize()) * 180 / Math.PI, 'aim error (deg)').toBeLessThan(1);
    expect(p.distanceTo(S), 'arm straight').toBeGreaterThan(REACH_MAX - TOL);
    expect(p.distanceTo(S), 'arm straight').toBeLessThan(REACH_MAX + 1e-4);
  });
});

describe('catalog: every palm target asked of reach() while building a motion is met', () => {
  for (const id of Object.keys(catalog)) { current = id; PATTERNS[catalog[id].pattern](catalog[id].params, id); }
  current = null;
  const ids = [...new Set(calls.map((c) => c.id ?? "(pattern module constants)"))];
  it('the kit is instrumented (most motions place a palm with reach)', () => expect(ids.length).toBeGreaterThan(70));
  for (const id of ids) it(id, () => {
    const own = calls.filter((c) => (c.id ?? "(pattern module constants)") === id);
    const worst = own.reduce((w, c) => { const m = miss(c); return m > w.m ? { m, c } : w; }, { m: -1 });
    expect(worst.m, `palm miss (m) at target ${worst.c.palm.map((v) => v.toFixed(3))} pole ${worst.c.pole}`).toBeLessThan(TOL);
  });
});
