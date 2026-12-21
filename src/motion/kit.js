// Hareket kalıplarının ortak araçları: yönler, kol ters kinematiği, hazır vücut duruşları, zorlanma eğrileri.
import * as THREE from 'three';
import { buildPose, quat, euler } from './pose.js';
import { place, fk } from './fk.js';
import { FLAT_HAND_DEPTH, FOOT_HULL as SOLE_HULL, hullLow as soleLow } from './hulls.js';
import { zarfLowest } from './zarf.js';

export { buildPose, place };

/**
 * İki taban aynı düzlemde (ayak plakası: leg press): her ayak, tabanının normali (ayağın yerel +y'si) iki normalin leğen yanına dik
 * ortalamasına çakışacak en küçük açıyla döner. Dizler dışa açık bükülünce kaval yana yatar ve sabit ayak açısıyla iki taban
 * ~22° "V" çiziyordu; plaka tek ayağa göre dönünce öbür tabanın parmakları plakanın içinden çıkıyordu (denetim leg_press #1).
 */
/**
 * Tek ayak düz zeminde / kutuda durur: taban normali (ayağın yerel +y'si) dünya yukarısına en küçük açıyla döner, poz dikeyde ve
 * ileri-geri kayarak tabanın en alçak noktası `y`'ye, ayak bileği `z`'ye gelir (plant null). Eskiden step up'ta kutudaki ayak bilek
 * yüksekliğiyle konuyordu: diz büküldükçe taban eğiliyor, ayak kutunun 4 cm içine giriyordu (çarpışma taraması 2026-12-18).
 */
export function footOn(pose, s, y, z) {
  const F = fk({ ...pose, plant: null });
  const n = new THREE.Vector3(0, 1, 0).applyQuaternion(F.quat[`foot_${s}`]);
  const world = new THREE.Quaternion().setFromUnitVectors(n, new THREE.Vector3(0, 1, 0)).multiply(F.quat[`foot_${s}`]);
  const p = { ...pose, joints: { ...pose.joints, [`foot_${s}`]: euler(F.quat[`shin_${s}`].clone().invert().multiply(world)) }, plant: null };
  const G = fk(p), r = p.root.pos;
  return { ...p, root: { ...p.root, pos: [r[0], r[1] + y - soleLow(G, `foot_${s}`, SOLE_HULL), r[2] + z - G.pos[`foot_${s}`].z] } };
}
export function flatSoles(pose) {
  const F = fk(pose);
  const side = new THREE.Vector3(1, 0, 0).applyQuaternion(F.quat.pelvis);
  const nOf = (s) => new THREE.Vector3(0, 1, 0).applyQuaternion(F.quat[`foot_${s}`]);
  const n = nOf('L').add(nOf('R'));
  n.addScaledVector(side, -n.dot(side)).normalize();
  const joints = { ...pose.joints };
  for (const s of ['L', 'R']) {
    const turn = new THREE.Quaternion().setFromUnitVectors(nOf(s), n);
    const world = turn.multiply(F.quat[`foot_${s}`]);
    joints[`foot_${s}`] = euler(F.quat[`shin_${s}`].clone().invert().multiply(world));
  }
  return { ...pose, joints };
}

const D2R = Math.PI / 180;

/**
 * Aşağıdan başlayıp `fwd` derece öne (+z), `out` derece yana açılan birim yön.
 * side: 'L' → +x, 'R' → -x.
 */
export function dir(fwd, out = 0, side = 'L') {
  const s = side === 'L' ? 1 : -1;
  const f = fwd * D2R, o = out * D2R;
  // Yana açıklık uyluk öne 90°yi geçince ters dönmesin (eskiden cos f ile çarpılıyordu: dizler içe kapanıp çaprazlanıyordu).
  return [s * Math.sin(o) * Math.abs(Math.cos(f)), -Math.cos(f) * Math.cos(o), Math.sin(f) * Math.cos(o)];
}

/**
 * Bacak yönü: öne `fwd` derece, yanal kayma sabit (x = sin(out)). dir()'de yana açıklık açısı sabit tutulunca
 * uyluk yataya yaklaştıkça yanal kayma sıfıra iner: çömelirken ayaklar içe kayar. Burada diz ve ayak
 * yatayda sabit kalır (ayak yerinde durur, diz ayağın üstünde).
 */
export function legDir(fwd, out = 0, side = 'L') {
  const s = side === 'L' ? 1 : -1;
  const f = fwd * D2R, x = Math.sin(out * D2R), k = Math.sqrt(1 - x * x);
  return [s * x, -Math.cos(f) * k, Math.sin(f) * k];
}

/** Sol kol tanımını sağ kola aynalar (x ekseni). */
export const mirror = (v) => (v ? [-v[0], v[1], v[2]] : v);
export const mirrorArm = (a) => ({ ...a, upper: mirror(a.upper), fore: mirror(a.fore), hint: mirror(a.hint) });
export const bothArms = (L) => ({ L, R: mirrorArm(L) });
/** İki kol ayrı: ikisi de sol kol gibi yazılır, sağ aynalanır. */
export const pair = (L, R) => ({ L, R: mirrorArm(R) });
/** Dünya çerçevesinde kol (yönler doğrudan yere göre). */
export const W = (upper, fore = upper, hint) => ({ upper, fore, hint, frame: 'world' });

/** Çan eğrisi: evre p'de, merkez c, genişlik w. */
export const bell = (p, c, w) => Math.exp(-(((p - c) / w) ** 2));

const STANCE_OUT = { narrow: 3, seat: 6, shoulder: 8, wide: 16, sumo: 24 };
const FOOT_YAW = { narrow: 5, seat: 12, shoulder: 15, wide: 25, sumo: 35 };

/** Simetrik bacaklar: uyluk ve kaval yönleri (derece, dünya çerçevesi). */
export function legs(thighFwd, shinFwd, stance = 'shoulder', kneeOut = 0) {
  const out = STANCE_OUT[stance] ?? 8;
  const yaw = FOOT_YAW[stance] ?? 15;
  const leg = (side) => ({ thigh: legDir(thighFwd, out + kneeOut, side), shin: legDir(shinFwd, out * 0.4, side), footYaw: yaw });
  return { L: leg('L'), R: leg('R') };
}
/** Tek bacak (yana açıklık 8°). */
export const leg = (thighFwd, shinFwd, side, extra = {}) => ({ thigh: legDir(thighFwd, 8, side), shin: legDir(shinFwd, 3, side), footYaw: 12, ...extra });
/** Düz bacak, verilen dünya yönünde. */
export const straightLeg = (d, extra = {}) => ({ thigh: d, shin: d, ...extra });

// ---- Kollar: avuç hedefinden iki kemikli ters kinematik ----
// Ölçüler modelden (metre, göğüs ekleminin çerçevesinde; sol taraf).
export const SHOULDER_L = [0.165, 0.275, 0.017];
export const UPPER_ARM = 0.302;
export const FOREARM = 0.253 + 0.075; // dirsekten avuca (aletler avuca takılır)
/** Barın sırttaki yeri (trapez üstü), göğüs çerçevesinde. props.js 'back' ile aynı nokta. */
export const BACK_BAR = [0, 0.293, -0.072];

const sub = (a, b) => a.map((v, i) => v - b[i]);
const add = (a, b) => a.map((v, i) => v + b[i]);
const scale = (a, k) => a.map((v) => v * k);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.sqrt(dot(a, a));
const unit = (a) => scale(a, 1 / len(a));

/**
 * Kapalı formlu iki kemikli çözüm: kemikleri omuz→dirsek→avuç doğrusu sayar. Modelin kemikleri eğik olduğundan avuç hedefin
 * 10–15 cm uzağına düşer; yalnız reach() içinde ilk tahmin olarak kullanılır.
 */
function reachLine(palm, pole) {
  const t = sub(palm, SHOULDER_L);
  const d = Math.min(Math.max(len(t), Math.abs(UPPER_ARM - FOREARM) + 1e-3), UPPER_ARM + FOREARM - 1e-5);
  const tu = unit(t);
  const pp = sub(pole, scale(tu, dot(pole, tu)));
  const n = len(pp) > 1e-6 ? unit(pp) : [0, -1, 0];
  const cosA = (UPPER_ARM ** 2 + d ** 2 - FOREARM ** 2) / (2 * UPPER_ARM * d);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA ** 2));
  const upper = add(scale(tu, cosA), scale(n, sinA));
  const elbow = scale(upper, UPPER_ARM);
  // hint: ön kolun büküldüğü yön (dirsek kutbunun tersi); kol neredeyse düzken düzlemi o belirler.
  return { upper, fore: unit(sub(scale(tu, d), elbow)), hint: scale(n, -1) };
}
/**
 * Sol avucun (bilek + ön kol yönünde 7,5 cm) ve omuz ekleminin göğüs çerçevesindeki gerçek yeri: kol modelin kemikleriyle kurulup
 * ölçülür. Omuz sabit değil: kol kalktıkça köprücük de kalkar (buildPose omuz ritmi), baş üstünde omuz ~1 cm yükselir.
 */
function armOf(arm) {
  const F = fk(buildPose({ arms: { L: arm } }));
  const toChest = (v) => v.sub(F.pos.chest).applyQuaternion(F.quat.chest.clone().invert()).toArray();
  const f = F.pos.hand_L.clone().sub(F.pos.forearm_L).normalize();
  return { palm: toChest(F.pos.hand_L.clone().addScaledVector(f, FOREARM - 0.253)), shoulder: toChest(F.pos.upperarm_L.clone()) };
}
let ARM_REACH = 0;
/** Kol düzken avucun omuzdan uzaklığı (eğik kemiklerle ~0,625 m), 4 mm pay bırakılarak: dirsek ~6° yumuşak bükük kalır (tam kilitte anahtarlar arası ara pozlar dirseği ters büküyordu). */
function armReach() {
  if (!ARM_REACH) {
    const a = armOf({ upper: [0, -1, 0], fore: [0, -1, 0], hint: [0, 0, 1] });
    ARM_REACH = len(sub(a.palm, a.shoulder)) - 0.004;
  }
  return ARM_REACH;
}

/**
 * Sol avucu göğüs çerçevesinde `palm` noktasına götüren kol yönleri; dirsek `pole` yönüne itilir. Avuç hedefe ≤ 1 mm oturur
 * (varılamayan hedefte kol düz, hedefe doğru uzanır).
 * Kapalı form (reachLine) kemikleri omuz→dirsek→avuç doğrusu sayar; modelin kol kemikleri bağlama duruşunda eğik (omuz→dirsek 9°,
 * dirsek→bilek 12° dışa) ve bu eğiklik üst kolun kendi ekseninde dönmesiyle her yöne savrulur: avuç 10–15 cm ıskalıyordu (sehpada bar
 * köprücüğe iniyordu; katalogun 83 hareketinde aynı sapma). Burada kapalı formun hedefi, gerçek kolda ölçülen ıskalamaya göre
 * yinelenerek düzeltilir (göğüs çerçevesinde; kök ve gövde duruşu sonucu değiştirmez). Kural testi: reach-palm.test.js.
 * @returns {{ upper: number[], fore: number[], hint: number[] }} hint: ön kolun büküldüğü yön.
 */
export function reach(palm, pole = [1, -1, 0]) {
  // Yön ve dirsek açısı ayrı düzeltilir. Uzaklık dirsek açısıyla düzeltilir (kiriş yöntemi): gerçek kolda avucun omuza uzaklığı açıyla
  // doğrusal kısalır (ön kol eğik; düzde ~0,7 mm/°), kapalı formdaki uzaklık ise düze yakın neredeyse değişmez; tek vektörle düzeltme
  // kol düze yakınken salınıyordu. Varılamayan hedef kolun erimine çekilir (o anki omuz ekleminden).
  const U = UPPER_ARM, Fo = FOREARM, R = armReach();
  const dOf = (th) => Math.sqrt(U * U + Fo * Fo + 2 * U * Fo * Math.cos(th));
  const d0 = Math.min(len(sub(palm, SHOULDER_L)), R);
  let u = unit(sub(palm, SHOULDER_L)), th = Math.acos(Math.min(1, Math.max(-1, (d0 * d0 - U * U - Fo * Fo) / (2 * U * Fo))));
  let prev = null, best = null;
  for (let i = 0; i < 24; i++) {
    const r = reachLine(add(SHOULDER_L, scale(u, dOf(th))), pole);
    const { palm: p, shoulder: sh } = armOf(r);
    const off = sub(palm, sh), want = Math.min(len(off), R), w = unit(off);
    const q = sub(p, sh), A = len(q);
    const err = len(sub(q, scale(w, want)));
    if (!best || err < best.err) best = { r, err };
    if (err < 5e-4) break;
    // dA/dθ < 0 (bükülen kol kısalır); kiriş ölçülemezse ya da tutarsızsa düzdeki eğim (~ -0,04 m/rad).
    let s = prev && Math.abs(th - prev.th) > 1e-5 ? (A - prev.A) / (th - prev.th) : -U * Fo * Math.sin(th) / dOf(th);
    if (!(s < -0.01)) s = -0.04;
    prev = { th, A };
    th = Math.min(2.6, Math.max(0, th + (want - A) / s));
    u = rotateBy(u, unit(q), w);
  }
  return best.r;
}
/** v'yi a'yı b'ye çeviren dönmeyle döndürür (Rodrigues). */
function rotateBy(v, a, b) {
  const k = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const s = len(k), c = dot(a, b);
  if (s < 1e-9) return v;
  const n = scale(k, 1 / s);
  const nxv = [n[1] * v[2] - n[2] * v[1], n[2] * v[0] - n[0] * v[2], n[0] * v[1] - n[1] * v[0]];
  return unit(add(add(scale(v, c), scale(nxv, s)), scale(n, dot(n, v) * (1 - c))));
}

/**
 * Üst kol `upper` yönünde, ön kol `toward` yönüne `deg` derece bükük kol (göğüs çerçevesi). Dirsek açısı tam `deg` olur (iki anahtar
 * aynı açıyı taşırsa ara pozlarda da sabit kalır: fly, pullover).
 */
export function bentArm(upper, toward, deg) {
  const u = unit(upper);
  const n = unit(sub(toward, scale(u, dot(toward, u))));
  const a = deg * D2R;
  return { upper: u, fore: add(scale(u, Math.cos(a)), scale(n, Math.sin(a))), hint: n };
}

/**
 * Dirseği dayalı kol (dünya çerçevesi): `side` kolunun dirsek eklemi `elbow` noktasına (dünya) oturur, ön kol üst kolla `toward`
 * (dünya yönü) düzleminde bükülür. Döndürülen işlev bükülme açısını (derece) kol tanımına çevirir; bütün açılarda üst kol ve bükülme
 * düzlemi aynıdır, dirsek anahtarlarda da ara pozlarda da yerinde kalır. Üst kol yönü pozda ölçülerek düzeltilir: kemik eğik
 * (omuz→dirsek 9°), yönü verilen kolun dirseği hedeften 4–5 cm sapıyordu. Dirsek omuzdan üst kol boyundan uzaksa hedef doğrultusunda kalır.
 * Concentration curl: dirseğin arka yüzü iç uyluğa dayanır (kural testi braced-elbow.test.js).
 * @param {object} spec buildPose tanımı (bu kol hariç)
 * @param {'L'|'R'} side
 * @param {number[]} elbow dirsek ekleminin dünyadaki yeri
 * @param {number[]} toward ön kolun büküldüğü dünya yönü (üst kolun ön yüzü)
 * @returns {(deg: number) => { upper: number[], fore: number[], hint: number[], frame: 'world' }}
 */
export function bracedArm(spec, side, elbow, toward) {
  const T = new THREE.Vector3(...elbow);
  const armOfU = (u) => (deg) => ({ ...bentArm(u, toward, deg), frame: 'world' });
  const at = (u) => fk(buildPose({ ...spec, arms: { ...spec.arms, [side]: armOfU(u)(20) } }));
  let F = at([0, -1, 0]);
  let u = T.clone().sub(F.pos[`upperarm_${side}`]).normalize().toArray();
  for (let i = 0; i < 16; i++) {
    F = at(u);
    const sh = F.pos[`upperarm_${side}`];
    const got = F.pos[`forearm_${side}`].clone().sub(sh).normalize(), want = T.clone().sub(sh).normalize();
    if (got.angleTo(want) < 1e-4) break;
    u = rotateBy(u, got.toArray(), want.toArray());
  }
  return armOfU(u);
}

/**
 * Ön kolu dayalı kol (dünya çerçevesi): dirsek eklemi `elbow` noktasında, ön kol kemiği (dirsek → bilek eklemi) tam `along`
 * yönünde (bracedArm + bükülme açısı; ön kol yönü pozda ölçülerek düzeltilir). Bilek curl'lerinde ön kol uyluğun üstüne yaslanır,
 * yalnız el hareket eder (kural testi braced-forearm.test.js).
 * @param {object} spec buildPose tanımı (bu kol hariç) @param {'L'|'R'} side
 * @param {number[]} elbow dirsek ekleminin dünyadaki yeri @param {number[]} along ön kolun dünya yönü
 */
export function bracedForearm(spec, side, elbow, along) {
  const want = new THREE.Vector3(...along).normalize();
  let d = want.toArray(), arm = null;
  for (let i = 0; i < 8; i++) {
    const working = bracedArm(spec, side, elbow, d);
    const u = new THREE.Vector3(...working(0).upper);
    arm = working(u.angleTo(new THREE.Vector3(...d)) / D2R);
    const F = fk(buildPose({ ...spec, arms: { ...spec.arms, [side]: arm } }));
    const got = F.pos[`hand_${side}`].clone().sub(F.pos[`forearm_${side}`]).normalize();
    if (got.angleTo(want) < 1e-4) break;
    d = rotateBy(d, got.toArray(), want.toArray());
  }
  return arm;
}

/**
 * Avuç `palm`da, ön kol `up` yönünde (göğüs çerçevesi; varsayılan dikey): dirsek kutbu avucun bir ön kol boyu altındaki nokta. Avuç
 * hedefi tek başına dirseği belirlemez; omuz preslerinin alt pozunda dirsek omuzun arkasına düşüyordu (2026-12-18 omuz denetimi).
 */
export const forearmUp = (palm, up = [0, 1, 0]) => reach(palm, sub(sub(palm, scale(unit(up), FOREARM)), SHOULDER_L));

/** Omuzdan `d` yönünde neredeyse düz kol (dirsek hafif bükük), göğüs çerçevesinde. */
export const straight = (d, pole = [0, -1, 0], k = 0.6) => reach(add(SHOULDER_L, scale(unit(d), k)), pole);

/** Hazır kollar (sol kol; sağ aynalanır). */
export const ARMS = {
  /**
   * Bar sırtta: üst kol geriye-aşağı, hafif dışa; ön kol yukarı-öne bara döner (dirsek bileğin altında ve gerisinde: bilek yana
   * sapmaz). rigid.js holdBackBar tutma ceplerini bara çözer, el bara üstten oturur (hands.js onBackBar). Eskiden avuç hedefiyle
   * kuruluydu: dirsek omzun içine düşüyor, ön kol dışa açılıyordu (bilek 50° yana sapacaktı).
   */
  backRack: bentArm([0.3, -0.4, -0.87], [0, 1, 1], 110),
  /** Good morning: tutuş squat'takinden geniş, dirsekler aşağı-geriye. */
  backRackWide: bentArm([0.4, -0.4, -0.8], [0, 1, 1], 110),
  /** Tek dambıl / kettlebell iki elle: kollar aşağı sarkar, avuçlar orta hatta kalçanın önünde buluşur (alet bacakların arasına sarkar). */
  hang: reach([0.035, -0.3, 0.2], [1, -0.3, 0.2]),
  /** Kollar yanda düz sarkık (dünya çerçevesi): dambıl / bar yanlarda. */
  side: W([0.1, -1, 0.02], [0.08, -1, 0.05]),
  /** Denge için kollar öne uzanır (dünya çerçevesi). */
  reach: W([0.08, 0.05, 1], [0.02, 0.05, 1]),
  /**
   * Ön raf (front squat): üst kol dümdüz öne, göğüs çerçevesinde yataydan 4° yukarı (dipte gövde ~20° öne eğilince dünyada ~16° aşağı);
   * dirsek 152° bükük, ön kol omza geri-yukarı döner. Omuzlar öne alınır (RACK.clav): bar ön deltoidlerin rafında, köprücüklerin önünde
   * oturur. Eskiden avuç hedefiyle kuruluydu: dirsekler 42–52° aşağı-yana sarkıyor, bar köprücüğün 14 cm altında, göğsün önünde havada
   * yalnız elde duruyordu (denetim front_squat #1, #2). Kural testi: front-rack.test.js.
   */
  frontRack: bentArm([0, Math.sin(4 * D2R), Math.cos(4 * D2R)], [0, 0.3, -1], 152),
  /**
   * Hack squat / ayakta calf makinesi: eller omuz pedlerinin önünde-dışında, öne uzanan tutamaklarda (nötr tutuş, başparmak geriye);
   * ön kol öne-yukarı eğik, dirsek altta, gövdenin yanında. Eskiden ön raf koluyla dirsekler yana açıktı, tutamak eli izleyen yüzen
   * bir saptı (denetim hack_squat #1).
   */
  padGrip: forearmUp([0.25, 0.32, 0.22], [0, 1, 0.5]),
  /** Barlı omuz presinin başı: bar köprücüklerin önünde, ön kollar dikeye yakın, dirsekler barın altında ve önde. */
  pressRack: forearmUp([0.24, 0.33, 0.2]),
  /**
   * Dambıl presinin ortası: dambıllar yolun yarısında (alt ile kilit arası yükseklik), hâlâ omuzların dışında; yol dikeye yakın, kilide
   * doğru içe toplanır. Eskiden ortadaki avuç kulak hizasında (y 0,47, alttan yalnız 4 cm yukarıda) ve içerideydi (x 0,24): itişin ilk
   * çeyreğinde dambıllar önce içe kayıp şakağın 3,5 cm yanından geçiyordu (gerçekte ~10 cm). Kural testi: tool-head.test.js.
   */
  pressMid: reach([0.3, 0.68, 0.09], [0.5, -1, 0.3]),
  /** Kilit: bar başın üstünde, omuz ekleminin dikey hizasına yakın (z 0,04). Eski hedef z 0,17 kapalı formun ıskalamasına göre yazılmıştı. */
  pressTop: reach([0.22, 0.93, 0.04], [0.4, -1, 0.1]),
  /**
   * Dambıl presinin başı: dambıllar kulak hizasında, omuzun dışında ve hafif önünde; ön kol dikey, dirsek omuzun altında-yanında,
   * hafif önde (kürek düzlemi). Eskiden yalnız avuç hedefi vardı ([0.36, 0.31, 0.04]); avuç tam oturunca dirsek omuzun arkasına düştü.
   */
  dbBottom: forearmUp([0.37, 0.43, 0.15]),
  /**
   * Arnold presinin başı: dambıllar çenenin önünde, dirsekler gövdenin önünde, ön kollar dikey (avuçlar yüze, bkz. patterns.js). Ön kol
   * hedefte 11° dışa: modelin eğik ön kolu ve bileği parmakları içe yatırıp sapı 20° eğiyordu. Dambıllar çenenin ~8 cm önünde, eller
   * arası ~50 cm: eskiden (avuç [0.24, 0.38, 0.2]) iç plaka çenenin yanına 6,4 cm geliyordu (gerçekte ~10 cm; tool-head.test.js). Daha
   * öne alınca avuç yüze dönemiyor (ön kol dönüş sınırı; shoulder-press-start "palms face the face").
   */
  arnoldBottom: forearmUp([0.26, 0.4, 0.22], [0.2, 1, 0]),
  /**
   * Dambıl presinin kilidi: dambıllar omuzların üstünde (avuç omuz ekleminin ~3 cm dışında), kollar dikeye yakın. Eski hedef (x 0,3)
   * bilekleri omuz ekleminin 1,9 katı açıyordu, kollar dikeyden 15° dışa "V" çiziyordu (2026-12-18 omuz denetimi D3).
   */
  dbTop: reach([0.195, 0.94, 0.0], [1, 0, 0]),
  /** Eller kalçada (dinlenen kol). */
  hip: reach([0.2, -0.17, 0.05], [1, 0, -0.6]),
  /** Tek kollu hareketlerde boştaki kol: yanda serbest sarkar, dirsek hafif bükük, avuç uyluğa bakar. */
  rest: W([0.08, -1, 0.03], [0.05, -1, 0.07]),
  /** Eller başın yanında (crunch). */
  ears: reach([0.1, 0.42, 0.01], [1, 0, 0.2]),
  /** Kollar göğüste çapraz (alttaki kol; iki kol için CROSSED_ARMS). */
  crossed: reach([-0.08, 0.2, 0.17], [1, -0.5, 0.3]),
  // Dünya yönüyle yazılan kolda yön kemiğin yerel eksenidir; modelin kolu bağlama duruşunda dışa eğik (omuz→dirsek 9°, dirsek→bilek
  // 12°). Sırtüstü kollarda verilen dışa pay bununla toplanıp kolları 16–18° açıyordu (dead bug, lying leg raise, glute bridge);
  // aşağıdaki içe pay eğikliği karşılar.
  /** Sırtüstü yerde: kollar gövdenin yanında yerde, avuçlar aşağı, eller kalçanın yanında (omuz→bilek ~6° dışa; ayaklar +z). */
  floor: W([-0.06, -0.1, 1]),
  /** Sırtüstü yerde: kollar tavana dik, paralel (omuz→bilek ~4° dışa). */
  ceiling: W([-0.12, 1, 0.05]),
};
/**
 * Göğüste çapraz kollar: sağ ön kol solun üstünde, göğüsten 6 cm daha önde; kollar bilerek simetrik değil (kalıp motion.crossedArms koyar, anatomy.js simetri sınaması kolları atlar). Eskiden iki kol birbirinin aynasıydı, ön kollar aynı
 * derinlikte kesişiyordu (ön kol ön kolun 2,6 cm içinde; çarpışma taraması 2026-12-18).
 */
export const CROSSED_ARMS = pair(ARMS.crossed, reach([-0.08, 0.2, 0.23], [1, -0.5, 0.3]));

/**
 * Ön raf (ARMS.frontRack ile): wrist, bileğin tutuşun kendi açılmasına (hands.js GRIP_EXTENSION) eklenen geriye açılması (derece; anatomy.js
 * ile ölçülen bilek ekstansiyonu ~69°, ROM sınırı 95): avuç yukarı-öne bakar, bar avuç–parmak cebinde (modelin parmakları tek eklem: parmak ucu tutuşu yerine cep).
 * clav: köprücüğün protraksiyonu ve elevasyonu (derece): kürek kemiği öne kayar, ön deltoidler barın oturduğu rafı yapar; omuzlar öne
 * alınmadan bar ya deltoidden uzak kalıyor ya da boğazın içinden geçiyordu.
 */
export const RACK = Object.freeze({ wrist: 48, clav: [32, 0] });

/** f(x) = 0 olan x (ikiye bölme; f lo..hi arasında işaret değiştirmeli, yoksa yakın uç). */
export function solve(f, lo, hi, iters = 32) {
  let a = lo, b = hi, fa = f(a);
  if (Math.sign(fa) === Math.sign(f(b))) return Math.abs(fa) < Math.abs(f(b)) ? a : b;
  for (let i = 0; i < iters; i++) {
    const m = (a + b) / 2, fm = f(m);
    if (Math.sign(fm) === Math.sign(fa)) { a = m; fa = fm; } else b = m;
  }
  return (a + b) / 2;
}
/**
 * Ayak ucunun alt yüzü, ayak ekleminin çerçevesinde (bağlama duruşundan; modelin ayak kaslarının en önündeki alt köşeleri). Ayak tek
 * parça (parmaklar bükülmez): plank / şınavda yere değen nokta. Yerde destekli hareketlerde gövde eğimi bu noktadan çözülür.
 */
export const TOE_TIP = [0, -0.053, 0.17];
/** Ayak ucunun (ve diz üstü duruşta dizin) mattaki yüksekliği: minderin üst yüzü (1 cm) + 0,5 cm. */
export const TOE_Y = 0.015;
/** Ayak ucunun dünyadaki yeri. */
export const toeTip = (F, s) => new THREE.Vector3(...TOE_TIP).applyQuaternion(F.quat[`foot_${s}`]).add(F.pos[`foot_${s}`]);
/**
 * Diz üstünde dururken yere değen nokta (kaval kemiğinin üst ucu, dizkapağının hemen altı), kaval ekleminin çerçevesinde; modelin diz
 * çevresindeki en alçak kas köşesi (diz 30–100° bükükken aynı nokta). Diz üstü ve dört ayak duruşları bu noktadan yerleşir.
 */
export const KNEE_PAD = [0, -0.037, 0.04];
export const kneePad = (F, s) => new THREE.Vector3(...KNEE_PAD).applyQuaternion(F.quat[`shin_${s}`]).add(F.pos[`shin_${s}`]);
/**
 * Diz üstü: dizler (KNEE_PAD) matta (ya da `top` yüksekliğinde), iki diz ortası z = 0'da. Eskiden diz eklemi 7 cm'ye konuyordu: diz kapağının altı matın 2 cm
 * üstünde kalıyordu (ab wheel, cable crunch, nordic). Ara pozlarda da dizler yerinde: plant.js keepKnees. Kural testi floor-support.test.js.
 * @param {import('./pose.js').Pose} p
 */
export function onKnees(p, top = TOE_Y) {
  const F = fk({ ...p, plant: null });
  const low = Math.min(kneePad(F, 'L').y, kneePad(F, 'R').y), sh = Math.min(F.pos.shin_L.y, F.pos.shin_R.y);
  return place(p, { at: ['shin_L', 'shin_R'], y: sh - low + top, z: 0 });
}
/**
 * Nordic istasyonunun diz minderinin kalınlığı (m; yere oturur, props.js nordicRoller). Dizler minderin üstünde durur (onKnees'e
 * NORDIC_PAD + 0,5 cm): eskiden mat yüksekliğinde (1,5 cm) konuyordu, kaval kemikleri 2,5 cm'lik minderin 1,8 cm içindeydi
 * (çarpışma taraması 2026-12-19).
 */
export const NORDIC_PAD = 0.025;
/** Ayak bileği yerden yüksekliği (bağlama duruşundaki gibi 0.057 m). */
export const ANKLE_Y = 0.057;

// Dış kabuklar (el ve ayağın yere / yüzeye değen noktaları): hulls.js.
export { FOOT_HULL, HAND_HULL, FINGER_HULL, hullLow } from './hulls.js';
/** Yere düz basan avucun bilek ekleminin yüksekliği: avuç matta (mat üstü + 0,5 cm, TOE_Y gibi); hands.js flatten ile. */
export const HAND_Y = TOE_Y + FLAT_HAND_DEPTH;

// ---- Zorlanma eğrileri ----
// İki anahtarlı döngüde [başlangıç, bitiş]: 0→0.5 kaldırma (kasılma), 0.5→1 indirme. peak = en zor anın evresi (kasın parlaklığı
// buradan gelir, strain-profile.js loadCurve). Dış yükün moment kolu çekişin sonunda en büyük olanlar (row, reverse fly, face pull,
// lateral/front raise, hip thrust, back extension, hanging leg raise): 0.45. Dipte/gerilmiş başlangıçta en büyük olanlar (bench,
// şınav, dip, fly, pullover, deadlift/RDL, lunge, split squat, step-up, leg press): 0.08. Ortada en büyük olanlar (curl): 0.2–0.25.
export const lift = (peak = 0.25, base = 0.15) => (p) =>
  Math.min(1, Math.max(base + 0.3 * Math.sin(Math.PI * p), base + (1 - base) * bell(p, peak, 0.15)));
/** Durarak tutma (plank, taşıma): sabit. Yük profili (strain-profile.js loadCurve) sabit eğriyi baştan sona 1 sayar: çalışan kaslar
 *  hareket boyunca tepe değerinde parlar. level yalnız oynatıcının zorlanma değeri. */
export const hold = (level = 0.65) => () => level;

// ---- Kameralar ----
/** Barfiks barının yüksekliği (dünya y, m). */
export const BAR_HEIGHT = 2.15;

/**
 * Bara asılı gövde: iki el barın hizasına (y BAR_HEIGHT, z 0) oturtulur, gövde ellerin altında sallanır. Bütün asılı hareketler
 * bununla yerleşir; yalnız y verilip z serbest bırakılınca bacak kalkarken eller (ve bar) 17 cm öne kayıyordu (hanging leg raise).
 */
export const hangFrom = (pose) => place(pose, { at: ['hand_L', 'hand_R'], y: BAR_HEIGHT, z: 0 });

export const CAM = {
  side: { azimuth: 55, elevation: 8, distance: 3.6, height: 0.9 },
  front: { azimuth: 25, elevation: 6, distance: 3.5, height: 1.0 },
  back: { azimuth: 155, elevation: 10, distance: 3.6, height: 1.0 },
  lying: { azimuth: 78, elevation: 24, distance: 3.3, height: 0.5 },
  floor: { azimuth: 70, elevation: 22, distance: 3.2, height: 0.35 },
  hang: { azimuth: 40, elevation: 2, distance: 4.0, height: 1.35 },
};

// ---- Hazır vücut duruşları ----
/** Ayakta (ayaklar yerde sabit). */
export function stand(spec = {}) {
  return buildPose({ legs: legs(0, 0, 'shoulder'), ...spec, axial: { pelvis: [2, 0, 0], ...spec.axial } });
}
/** Kalçadan menteşe: gövde öne eğik, dizler hafif bükük. */
export function hinge(deg, spec = {}) {
  return buildPose({ legs: legs(14, -6, 'shoulder'), ...spec, axial: { pelvis: [deg, 0, 0], spine: [6, 0, 0], neck: [-14, 0, 0], head: [-10, 0, 0], ...spec.axial } });
}
/** Sehpada oturuş (ayaklar yerde). */
export function seated(spec = {}) {
  return buildPose({ legs: legs(88, 0, 'seat'), ...spec, axial: { pelvis: [-4, 0, 0], ...spec.axial } });
}
/**
 * Sehpada sırtüstü; incline: sırt açısı (derece, + baş yukarı, - baş aşağı). Ayaklar yerde, omuzdan biraz geniş (bilekler
 * omuz genişliğinin ~1,1 katı), ayak uçları 15° dışa (eskiden 'wide': 1,4 kat ve 25°; denetimde bacaklar fazla açık görünüyordu).
 * Decline (incline < 0): kalça yüksek uçta; uyluklar yükselen uyluk minderinde yukarı-öne uzanır (sırttan ~10° bükük), dizler
 * minderin ucundan aşağı bükülür, kaval kemikleri aşağı-öne sarkar ve bilekler sehpanın bacak tutucusundaki silindirin altına
 * kilitlenir (bkz. props.js 'under' legHold). Bacaklar dar: iki bilek tek silindirin döşemesinde kalır.
 */
export function supineBench(spec = {}, incline = 0) {
  const decline = incline < 0;
  const p = buildPose({
    legs: decline ? legs(115, 20, 'narrow') : legs(72, -14, 'shoulder'),
    ...spec,
    root: { rot: [-(90 - incline), 0, 0] },
    axial: { neck: [6, 0, 0], ...spec.axial },
  });
  return place(p, { at: ['pelvis'], y: decline ? 0.72 : 0.56, z: 0 });
}
/** Sırtüstü yerde dizler bükülü, ayak tabanları yerde, kalça genişliğinde (eskiden omuz genişliği: dizler "V" açılıyordu). */
export const KNEES_UP = legs(140, 15, 'narrow');
/** Yerde yatan / oturan vücut: gövde ve bacaklar (ayaklar plant.js clearFloor'da, kollar kalıpta yerleşir). */
export const FLOOR_TRUNK = ['pelvis', 'spine', 'chest', 'head', 'thigh_L', 'thigh_R', 'shin_L', 'shin_R'];
/**
 * Yerde yatan / oturan gövdenin en alçak zarf noktasının yüksekliği (m): matın üst yüzü (1 cm) − 0,5 cm (deri biraz ezilir; zarf
 * deriden ~0,4 cm alçak).
 */
export const FLOOR_REST = 0.005;
/**
 * Pozu dikeyde kaydırır: gövdenin (zarf.js) en alçak noktası `y`'de. lift: yalnız yukarı (zemine girmişse). Eskiden yerdeki gövde
 * eklem yükseklikleriyle konuyordu: mekik ve russian twist'te kalça eti matın 1,5–1,9 cm içindeydi, mekikte gövde kalkınca kalça
 * 3,6 cm iniyordu (çarpışma taraması 2026-12-18).
 */
export function restOn(pose, { y = FLOOR_REST, bones = FLOOR_TRUNK, lift = false } = {}) {
  const dy = y - zarfLowest(fk({ ...pose, plant: null }), bones);
  if (lift && dy <= 0) return pose;
  const r = pose.root.pos;
  return { ...pose, root: { ...pose.root, pos: [r[0], r[1] + dy, r[2]] }, plant: null };
}
/** Yerde sırtüstü; dizler bükülü, ayak tabanı yerde. Gövde en alçak noktasıyla matta. */
export function supineFloor(spec = {}) {
  const p = buildPose({ legs: KNEES_UP, ...spec, root: { rot: [-90, 0, 0], ...spec.root } });
  return restOn(place(p, { at: ['thigh_L', 'thigh_R', 'chest'], y: 0.1, z: 0 }));
}
/** Yerde yüzüstü; incline: gövdenin yerle açısı (şınav için ~15). */
export function prone(spec = {}, incline = 0) {
  return buildPose({ ...spec, root: { rot: [90 - incline, 0, 0] } });
}
/** Yan yatış. side: altta kalan taraf ('R' → sol taraf yukarıda). */
/**
 * Yan yatışta gövdenin merkezi yerden bu kadar yukarıda: alttaki omuz ve kalça matın (1 cm) üstüne değer. Eskiden 0,19: matın kalınlığı
 * sayılmamıştı, alttaki omuz 2,4 cm, başın altındaki el 2,8 cm, alttaki ayak 1,8 cm matın içindeydi (çarpışma taraması).
 */
export const SIDE_Y = 0.205;
export function sideLying(side, spec = {}, tilt = 0) {
  const a = (90 - tilt) * (side === 'R' ? 1 : -1);
  return buildPose({ ...spec, root: { rot: [0, 0, a] } });
}
