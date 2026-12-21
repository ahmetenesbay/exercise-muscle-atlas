// Kol ve elde tutulan yük vücudun içinden geçmez. Kalıplar kolları avuç hedefleri ve kutuplarla kurar, eldeki yükün (dambıl,
// kettlebell, plaka) kalınlığını bilmez: sarkan dambıl leğenin / uyluğun 8–12 cm (sumo squat, front raise, tek kol row), yan eğilmede
// ön kol göğsün 6,6 cm, yana kaldırışın başında parmaklar uyluğun 3,9 cm içindeydi (çarpışma taraması 2026-12-18,
// raporlar/carpisma.md). Burada her anahtarda ve sık örnekte, gömülen kol omuzdan, vücudun yüzeyinden dışarı doğru en
// küçük açıyla döndürülür (dirsek ve bilek açıları değişmez); el, ön kol ve yük gövde / uyluk zarfına (zarf.js) yalnız değer.
// Kural testi: body-clearance.test.js.
import * as THREE from 'three';
import { fk } from './fk.js';
import { samplePose, euler } from './pose.js';
import { handPoints } from './hulls.js';
import { zarfWorst } from './zarf.js';
import { gripPoint, thumbAxis, dumbbellRadius, pinchedPlate, PINCH_PLATE } from './hands.js';
import { IDLE_HANDS } from './equipment.js';

/** Kabul edilen gömülme (m): zarf en dış köşeyi aldığı için ~0,5 cm fazla ölçer; deri teması ~1 cm. Tarayıcının eşiği 2 cm. */
export const BODY_SINK = 0.012;
/** Düzeltilen kol bu kadar (m) daha az gömülür (sınırda titremesin). */
const MARGIN = 0.003;
const OBSTACLES = ['pelvis', 'spine', 'chest', 'thigh_L', 'thigh_R'];
/** Elde tutulup kolla birlikte dönen yükler (sert barlar, kablolar ve makineler kendi kurallarıyla yerleşir). */
const LOADS = new Set(['dumbbell', 'kettlebell', 'plate']);
/** Ön kolun ekseni çevresindeki kalınlığı (m; bilekte ~2,5, dirsekte ~4 cm). */
const FOREARM_R = [0.04, 0.025];
const DENSE = 24;
/** El kabuğunun noktalarına eklenen pay (m): el teması 0,8 cm daha sığ. Tarayıcı ters yönü de ölçer (uyluk derisi parmak zarfında):
 *  1,2 cm'lik el temasında dizdeki avuçta uyluk parmak zarfının 3,3 cm içindeydi (oturarak calf, 2026-12-19); 0,6 cm'de 2,0. */
const HAND_PAD = 0.008;
const Y = new THREE.Vector3(0, 1, 0);

/** Dambıl başlarının dış yüzeyi (sap ekseni çevresinde halka; sap avuçta). */
function dumbbellPts(c, ax, R, out) {
  const u = new THREE.Vector3(1, 0, 0);
  if (Math.abs(u.dot(ax)) > 0.9) u.set(0, 0, 1);
  u.addScaledVector(ax, -u.dot(ax)).normalize();
  const v = new THREE.Vector3().crossVectors(ax, u);
  for (const a of [-0.15, -0.115, -0.08, 0.08, 0.115, 0.15]) {
    for (let k = 0; k < 12; k++) {
      const t = (k / 12) * Math.PI * 2;
      out.push({ p: c.clone().addScaledVector(ax, a).addScaledVector(u, R * Math.cos(t)).addScaledVector(v, R * Math.sin(t)) });
    }
  }
}
/** Eldeki yükün yüzey noktaları (props.js yerleştirmesiyle aynı yerde). */
function loadPts(F, spec, out) {
  const g = (s) => gripPoint(F, s, new THREE.Vector3());
  if (spec.type === 'dumbbell') {
    const R = dumbbellRadius(spec.kg);
    if (spec.attach === 'hands') dumbbellPts(g('L').add(g('R')).multiplyScalar(0.5), Y.clone(), R, out); // iki elle dik
    else { const s = spec.attach.slice(-1); dumbbellPts(g(s), thumbAxis(F, s, new THREE.Vector3()).normalize(), R, out); }
  } else if (spec.type === 'kettlebell' && spec.attach !== 'hands') {
    // Çan: kulpun 19 cm altında, 10 cm yarıçaplı küre (props.js kettlebell); kulp avuçta, çan aşağı sarkar.
    const s = spec.attach.slice(-1), x = thumbAxis(F, s, new THREE.Vector3()).normalize();
    const up = Y.clone().addScaledVector(x, -x.y).normalize(), c = g(s).addScaledVector(up, -0.19);
    for (let i = 0; i < 26; i++) {
      const z = 1 - (2 * i + 1) / 26, r = Math.sqrt(1 - z * z), t = i * 2.39996;
      out.push({ p: c.clone().add(new THREE.Vector3(r * Math.cos(t), z, r * Math.sin(t)).multiplyScalar(0.1)) });
    }
  } else if (spec.type === 'plate' && spec.attach !== 'hands') {
    const s = spec.attach.slice(-1), c = new THREE.Vector3(), q = new THREE.Quaternion();
    pinchedPlate(F.pos[`hand_${s}`], F.quat[`hand_${s}`], c, q);
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(q), u = new THREE.Vector3(1, 0, 0).applyQuaternion(q), v = new THREE.Vector3().crossVectors(n, u);
    for (let k = 0; k < 16; k++) {
      const t = (k / 16) * Math.PI * 2;
      for (const h of [-0.5, 0.5]) out.push({ p: c.clone().addScaledVector(u, PINCH_PLATE.r * Math.cos(t)).addScaledVector(v, PINCH_PLATE.r * Math.sin(t)).addScaledVector(n, h * PINCH_PLATE.t) });
    }
  }
  return out;
}
/** Kolun (el kabuğu + ön kol ekseni) ve yükün noktaları. */
function armPts(F, sides, loads, pad = HAND_PAD) {
  const out = [];
  for (const s of sides) {
    for (const p of handPoints(F, s)) out.push({ p, r: pad });
    const el = F.pos[`forearm_${s}`], wr = F.pos[`hand_${s}`];
    for (let k = 1; k <= 9; k++) { const t = k / 10; out.push({ p: el.clone().lerp(wr, t), r: FOREARM_R[0] + (FOREARM_R[1] - FOREARM_R[0]) * t }); }
  }
  for (const spec of loads) loadPts(F, spec, out);
  return out;
}
/** Kolu omuzda, dünya ekseni `axis` çevresinde θ (radyan) döndürür; dirsek ve el açıları değişmez. */
function turnArm(pose, F, s, axis, th) {
  const up = new THREE.Quaternion().setFromAxisAngle(axis, th).multiply(F.quat[`upperarm_${s}`]);
  return { ...pose, joints: { ...pose.joints, [`upperarm_${s}`]: euler(F.quat[`clavicle_${s}`].clone().invert().multiply(up)) } };
}
/**
 * Kolu dışarı götüren dönme ekseni (dünya), göğüs çerçevesinde: 'flex' el öne (omuz fleksiyonu), 'abd' el yana (abdüksiyon). Eksen
 * hareket boyunca aynı türden seçilir: örnekten örneğe farklı eksende dönen kol, ara pozlarda (eklem açılarının ara değeri) sıçrıyordu.
 */
function axisOf(F, s, kind) {
  const sg = s === 'L' ? 1 : -1;
  return kind === 'flex' ? new THREE.Vector3(-1, 0, 0).applyQuaternion(F.quat.chest) : new THREE.Vector3(0, 0, sg).applyQuaternion(F.quat.chest);
}
const D2R = Math.PI / 180, MAX_TURN = 45;
const ARM_JOINTS = ['clavicle', 'upperarm', 'forearm', 'hand'];
const sameAngles = (a = [0, 0, 0], b = [0, 0, 0]) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
const depthOf = (p, sides, loads, pad) => { const F = fk(p); return zarfWorst(F, armPts(F, sides, loads, pad), OBSTACLES).d; };
/** Gruptaki kolları aynı türden eksende θ (derece) döndürür. */
function turned(pose, sides, kind, th) {
  const F = fk(pose);
  let p = pose;
  for (const s of sides) p = turnArm(p, F, s, axisOf(F, s, kind), th * D2R);
  return p;
}
/** Gömülmeyi BODY_SINK − MARGIN'e indiren en küçük açı (derece); yoksa null. */
function needed(pose, sides, loads, kind, pad) {
  const goal = BODY_SINK - MARGIN;
  if (depthOf(pose, sides, loads, pad) <= goal) return 0;
  let lo = 0, hi = null;
  for (let a = 3; a <= MAX_TURN; a += 3) { if (depthOf(turned(pose, sides, kind, a), sides, loads, pad) <= goal) { hi = a; break; } lo = a; }
  if (hi === null) return null;
  for (let i = 0; i < 10; i++) { const m = (lo + hi) / 2; if (depthOf(turned(pose, sides, kind, m), sides, loads, pad) <= goal) hi = m; else lo = m; }
  return hi;
}

/**
 * Kuralın uygulanacağı kollar: boş ya da elinde dambıl / kettlebell / plaka olan. Bar, kablo, lastik, makine tutan kol aletle yerleşir;
 * yere basan el (şınav, plank, dört ayak) yerinde kalır.
 */
function freeArms(motion) {
  const free = { L: true, R: true };
  if (motion.plantHands) return { L: false, R: false };
  // motion.braced: uyluğa dayalı dirsek / ön kol (concentration curl): temas kalıbın parçası.
  for (const s of motion.braced ?? []) free[s] = false;
  for (const p of motion.props ?? []) {
    // Kule / lastik direği (station) kolu bağlamaz: kabloyu tutan kol kablo ile işaretlidir (attach). Eskiden kule bütün kolları kuraldan
    // çıkarıyordu: oturarak lastikli hareketlerde uyluğa dayanan eller uyluğun 2–3, landmine'da boştaki el kalçanın 4 cm içindeydi.
    // Elleri boşta olan bacak makinesinde (oturarak calf, tibialis; yan tutamak yoksa) avuçlar dizlerde durur: kol kurala girer
    // (eskiden bütün makineler kural dışıydı; diz kalkınca parmaklar uyluğun 6,6 cm içindeydi, çarpışma taraması 2026-12-19).
    // GHD'de eller aleti tutmaz (kollar göğüste çapraz).
    if (p.type === 'machine' && (IDLE_HANDS.has(p.kind) || p.kind === 'ghd') && !p.sideHandles) continue;
    if (p.type === 'machine' || p.type === 'rig') return { L: false, R: false };
    if (p.type === 'station') continue;
    if (LOADS.has(p.type)) continue;
    if (p.attach === 'hands') free.L = free.R = false;
    else if (p.attach === 'hand_L' || p.attach === 'hand_R') free[p.attach.slice(-1)] = false;
  }
  for (const k of motion.keys) { const F = fk(k); for (const s of ['L', 'R']) if (F.pos[`hand_${s}`].y < 0.15) free[s] = false; }
  return free;
}

/** @param {import('./patterns.js').Motion} motion */
export function clearBody(motion) {
  const free = freeArms(motion);
  // Göğüste çapraz kollarda el payı yok: eller göğse yaslı, pay ön kolları birbirinin içine itiyordu (body-clearance.test.js).
  const pad = motion.crossedArms ? 0 : HAND_PAD;
  const loads = (motion.props ?? []).filter((p) => LOADS.has(p.type));
  const groups = [];
  const both = loads.filter((p) => p.attach === 'hands');
  if (both.length) { if (free.L && free.R) groups.push({ sides: ['L', 'R'], loads: both }); }
  else for (const s of ['L', 'R']) if (free[s]) groups.push({ sides: [s], loads: loads.filter((p) => p.attach === `hand_${s}`) });
  if (!groups.length) return motion;
  const samples = motion.keys.dense ?? Array.from({ length: DENSE }, (_, i) => samplePose(motion.keys, i / DENSE));
  const bad = (p) => groups.some(({ sides, loads: l }) => { const F = fk(p); return zarfWorst(F, armPts(F, sides, l, pad), OBSTACLES).d > BODY_SINK; });
  if (!motion.keys.some(bad) && !samples.some(bad)) return motion;
  let keys = motion.keys.slice(), dense = samples.slice();
  for (const { sides, loads: l } of groups) {
    // Eksen türü: bütün gömülen örnekleri en küçük açıyla çıkaran (iki elli yükte yalnız öne: yana açmak eli yükten ayırır).
    const all = [...keys, ...dense];
    let best = null;
    for (const kind of sides.length > 1 ? ['flex'] : ['abd', 'flex']) {
      const need = all.map((p) => needed(p, sides, l, kind, pad));
      const fails = need.filter((x) => x === null).length, worst = Math.max(...need.map((x) => x ?? MAX_TURN));
      if (!best || fails < best.fails || (fails === best.fails && worst < best.worst)) best = { kind, fails, worst, need };
    }
    // Dinlenen kol (bütün anahtarlarda aynı eklem açıları) hareket boyunca kımıldamaz: en çok gereken açıyla bir kez döner, o açılar her
    // poza yazılır (örnek başına döndürmek gövde dönerken kolu oynatıyordu: tek kollu kablo row'da boştaki kol).
    // Dizdeki el uyluk kalkıp indikçe onunla gider: kol uyluğa gömülüyorsa dinlenmiyor sayılır (örnek başına döner; oturarak calf).
    const onThigh = all.some((p) => { const F = fk(p); return /^thigh_/.test(zarfWorst(F, armPts(F, sides, l, pad), OBSTACLES).bone ?? ''); });
    // Tek kollu harekette (motion.work.arms) boştaki kol her durumda kımıldamaz (motion.test.js).
    const still = (motion.work?.arms || !onThigh) && sides.length === 1 && !l.length && ARM_JOINTS.every((j) => keys.every((k) => sameAngles(k.joints[`${j}_${sides[0]}`], keys[0].joints[`${j}_${sides[0]}`])));
    if (still) {
      const th = Math.max(...best.need.map((x) => x ?? MAX_TURN));
      const j = `upperarm_${sides[0]}`, a = turned(keys[0], sides, best.kind, th).joints[j];
      const set = (p) => ({ ...p, joints: { ...p.joints, [j]: a } });
      keys = keys.map(set);
      dense = dense.map(set);
      continue;
    }
    const fix = (p, k) => { const th = best.need[k] ?? MAX_TURN; return th ? turned(p, sides, best.kind, th) : p; };
    keys = keys.map((p, k) => fix(p, k));
    dense = dense.map((p, k) => fix(p, keys.length + k));
  }
  keys.dense = dense;
  return { ...motion, keys };
}
