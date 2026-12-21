// Vücut zarfı (çalışma anında): gövde ve uyluk kemiklerinin çevresinde modelden ölçülmüş yüzey (tools/zarf-table.mjs, çarpışma
// tarayıcısının zarfıyla aynı). El, sap, dambıl gibi noktaların vücudun içine ne kadar girdiğini ölçer; kol ve alet yerleştiren
// kurallar (kalçadaki el, gövdeye çekilen sap, sarkan dambıl) bununla temas noktasında durur. Eskiden her kural kendi elipsini ya da
// kapsülünü kullanıyordu: eller leğenin 7–11 cm, saplar karnın 8 cm, dambıl leğenin 12 cm içindeydi (raporlar/carpisma.md).
import * as THREE from 'three';
import { BIND_POS } from './fk.js';
import { ZARF_DATA } from './zarf-data.js';
import { withTwist } from '../twist-bones.js';

const SIDES = ['L', 'R'];
/** Zarfı tutulan kemikler: tarayıcının bütün kemikleri (tools/zarf-table.mjs bunları yazar). */
export const ZARF_BONES = ['pelvis', 'spine', 'chest', 'neck', 'head',
  ...SIDES.flatMap((s) => ['clavicle', 'upperarm', 'forearm', 'hand', 'fingers', 'thigh', 'shin', 'foot'].map((b) => `${b}_${s}`))];
/** Mindere / pede yaslanan kemikler: el ve parmaklar hariç (tutulan sap, tutamak). */
export const PAD_BONES = ZARF_BONES.filter((b) => !/^(hand|fingers)_/.test(b));
/** Minderin vücut zarfına gömülmesi (m): yaslanan deri hafifçe ezilir. Zarf deriyi her yerde kapsamaz (omuz kuşağı dönünce deri zarfın
 *  ~1 cm dışına çıkar; 1 cm'de omuz press'te kürek derisi minderin 1,8 cm içindeydi): 0,5 cm. Tarayıcının sert alet eşiği 1,5 cm. */
export const PAD_SINK = 0.005;
/** Gövde ve uyluklar (kol / yük kurallarının engeli). */
export const TRUNK_BONES = ['pelvis', 'spine', 'chest', 'thigh_L', 'thigh_R'];
const DT = 0.01, NTH = 36;

let VOLS = null;
function vols() {
  if (VOLS) return VOLS;
  VOLS = {};
  for (const [bone, d] of Object.entries(ZARF_DATA)) {
    const bin = atob(d.r), u8 = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const r = Float32Array.from(new Uint16Array(u8.buffer), (x) => x / 1000);
    let rmax = 0;
    for (const x of r) rmax = Math.max(rmax, x);
    const a = new THREE.Vector3(...d.a), u = new THREE.Vector3(...d.u), v = new THREE.Vector3(...d.v), c = new THREE.Vector3(...d.c);
    VOLS[bone] = { a, u, v, c, t0: d.t0, nT: d.nT, r, rmax, O: new THREE.Vector3(...BIND_POS[bone]) };
  }
  return VOLS;
}

const _q = new THREE.Quaternion(), _p = new THREE.Vector3();
/** Ön kol zarfı, tarayıcıdaki gibi pronasyonun yarısını taşıyan yardımcı kemiğin çerçevesinde. */
const TW = new WeakMap();
function frameOf(F, bone) {
  if (!bone.startsWith('forearm_')) return { P: F.pos[bone], R: F.quat[bone] };
  let T = TW.get(F);
  if (!T) TW.set(F, (T = withTwist(F)));
  const j = `${bone}_tw5`;
  return { P: T.pos[j], R: T.quat[j] };
}
/**
 * Noktanın kemik zarfına gömülmesi (m; artı içeride, eksi dışarıda), zarfın boyu ya da en geniş yarıçapı dışında null.
 * @param {{ pos: Record<string, THREE.Vector3>, quat: Record<string, THREE.Quaternion> }} F fk çıktısı
 * @param {string} bone @param {THREE.Vector3} p dünya noktası
 */
export function zarfDepth(F, bone, p) {
  const V = vols()[bone];
  if (!V) return null;
  // Bağlama uzayına: R⁻¹ (p − P) + O.
  const { P, R } = frameOf(F, bone);
  _p.copy(p).sub(P).applyQuaternion(_q.copy(R).invert()).add(V.O).sub(V.c);
  const t = _p.dot(V.a);
  const s = (t - V.t0) / DT - 0.5;
  if (s < -0.5 || s > V.nT - 0.5) return null;
  const px = _p.dot(V.u), py = _p.dot(V.v), rho = Math.hypot(px, py);
  if (rho > V.rmax + 0.05) return null;
  const i0 = Math.max(0, Math.min(V.nT - 1, Math.floor(s))), i1 = Math.min(V.nT - 1, i0 + 1), fi = Math.max(0, Math.min(1, s - i0));
  const th = ((((Math.atan2(py, px) / (2 * Math.PI)) + 1) % 1) * NTH) - 0.5;
  const j0 = ((Math.floor(th) % NTH) + NTH) % NTH, j1 = (j0 + 1) % NTH, fj = th - Math.floor(th);
  const r = V.r;
  const A = r[i0 * NTH + j0] * (1 - fj) + r[i0 * NTH + j1] * fj, B = r[i1 * NTH + j0] * (1 - fj) + r[i1 * NTH + j1] * fj;
  return A * (1 - fi) + B * fi - rho;
}

/**
 * Noktaların verilen kemik zarflarına en derin gömülmesi (m; artı içeride). Hiçbir zarfın boyunda değilse -Infinity.
 * @param {*} F @param {THREE.Vector3[]} pts @param {string[]} [bones]
 */
export function zarfDeepest(F, pts, bones = TRUNK_BONES) {
  let d = -Infinity;
  for (const b of bones) for (const p of pts) { const x = zarfDepth(F, b, p); if (x !== null && x > d) d = x; }
  return d;
}
/**
 * En derin gömülen nokta ve oradaki dışa normal (dünya; zarfın ekseninden noktaya, eksene dik). pts: { p, r } (r: noktanın kendi
 * yarıçapı, ör. ön kol ekseni üstündeki nokta için kolun kalınlığı). Hiçbiri zarfın boyunda değilse d = -Infinity.
 * @param {*} F @param {{ p: THREE.Vector3, r?: number }[]} pts @param {string[]} [bones]
 */
export function zarfWorst(F, pts, bones = TRUNK_BONES) {
  let best = { d: -Infinity, p: null, bone: null };
  for (const b of bones) for (const q of pts) {
    const x = zarfDepth(F, b, q.p);
    if (x !== null && x + (q.r ?? 0) > best.d) best = { d: x + (q.r ?? 0), p: q.p, bone: b };
  }
  if (!best.p) return { ...best, n: null };
  const V = vols()[best.bone], { P, R } = frameOf(F, best.bone);
  _p.copy(best.p).sub(P).applyQuaternion(_q.copy(R).invert()).add(V.O).sub(V.c);
  const n = V.a.clone().multiplyScalar(-_p.dot(V.a)).add(_p).applyQuaternion(R);
  return { ...best, n: n.lengthSq() > 1e-10 ? n.normalize() : null };
}

/** Eklem okuyucudan (placeProp'un J'si) zarfın istediği fk biçimi: bütün eklemlerin dünya konumu ve yönü. */
export function framesOf(J) {
  const F = { pos: {}, quat: {} };
  for (const j of Object.keys(BIND_POS)) { F.pos[j] = J.pos(j, new THREE.Vector3()); F.quat[j] = J.quat(j, new THREE.Quaternion()); }
  return F;
}

/**
 * Kutunun yüzeyinde ~step aralıklı noktalar (dünya). size / center kutunun yerel ölçüsü (userData.box gibi), M yereli dünyaya taşır.
 * @param {{ size: number[], center: number[] }} box @param {THREE.Matrix4} M
 */
export function boxSurface({ size, center }, M, step = 0.03) {
  const out = [];
  const n = size.map((s) => Math.max(1, Math.ceil(s / step)));
  for (let a = 0; a < 3; a++) for (const side of [-1, 1]) {
    const b = (a + 1) % 3, c = (a + 2) % 3;
    for (let i = 0; i <= n[b]; i++) for (let j = 0; j <= n[c]; j++) {
      const l = [0, 0, 0];
      l[a] = center[a] + (side * size[a]) / 2;
      l[b] = center[b] + size[b] * (i / n[b] - 0.5);
      l[c] = center[c] + size[c] * (j / n[c] - 0.5);
      out.push(new THREE.Vector3(l[0], l[1], l[2]).applyMatrix4(M));
    }
  }
  return out;
}

/**
 * Yaslanılan minderin vücuda göre kayması (m, `dir` yönünde; dir vücuttan dışarı, birim): yüzey noktalarının kemik zarflarına en derin
 * gömülmesi (bütün evrelerde) tam `sink` olsun. Artı: minder dışarı itilir (vücut içindeydi), eksi: vücuda yaklaşır (vücut havadaydı).
 * Minderler eklemlerden sabit uzaklıkla konunca vücudun en dış yerine (kürek kemiği, yan yatışta omuz, göğüs) göre değil, ortalamaya
 * göre duruyordu: sırt pedinde omuz kuşağı 2 cm, yan yatışta alttaki omuz 5 cm içerideydi, eğimli sehpada sırt 3 cm havadaydı
 * (çarpışma taraması 2026-12-18). `out: true` yalnız dışarı iter.
 * @param {{ pos: Record<string, THREE.Vector3>, quat: Record<string, THREE.Quaternion> }[]} Fs @param {THREE.Vector3[]} pts
 * @param {THREE.Vector3} dir @param {string[]} [bones] @param {{ sink?: number, out?: boolean }} [o]
 */
export function padShift(Fs, pts, dir, bones = PAD_BONES, { sink = PAD_SINK, out = false } = {}) {
  let shift = 0;
  const q = pts.map((p) => p.clone());
  for (let it = 0; it < 8; it++) {
    let d = -Infinity;
    for (const F of Fs) d = Math.max(d, zarfDeepest(F, q, bones));
    if (d === -Infinity) break; // zarfın erimi dışında: ölçülemez, yerinde kalır
    let step = d - sink;
    if (out) step = Math.max(0, step);
    if (Math.abs(step) < 5e-4) break;
    // Uzaktan yaklaşırken zarfın erimi (en geniş yarıçap + 5 cm) dışına taşmasın diye adım 3 cm ile sınırlı.
    step = Math.max(-0.03, step) + (step > 0 ? 0.0005 : 0);
    shift += step;
    for (const p of q) p.addScaledVector(dir, step);
  }
  return shift;
}

/**
 * Kemik zarflarının en alçak noktası (dünya y, m): zarfın her bölmesinin (dilim × açı) dış köşesi. Yerde yatan / oturan vücut bununla
 * zemine oturur (kit.js restOn).
 * @param {{ pos: Record<string, THREE.Vector3>, quat: Record<string, THREE.Quaternion> }} F @param {string[]} bones
 */
export function zarfLowest(F, bones) {
  let low = Infinity;
  const w = new THREE.Vector3();
  for (const b of bones) {
    const V = vols()[b], { P, R } = frameOf(F, b);
    // Dünya y = (R (q + c − O)).y + P.y; R'nin y satırı ile.
    const e = new THREE.Matrix4().makeRotationFromQuaternion(R).elements, ry = [e[1], e[5], e[9]];
    const base = w.copy(V.c).sub(V.O);
    const b0 = ry[0] * base.x + ry[1] * base.y + ry[2] * base.z + P.y;
    const ay = ry[0] * V.a.x + ry[1] * V.a.y + ry[2] * V.a.z, uy = ry[0] * V.u.x + ry[1] * V.u.y + ry[2] * V.u.z, vy = ry[0] * V.v.x + ry[1] * V.v.y + ry[2] * V.v.z;
    for (let i = 0; i < V.nT; i++) {
      const ty = b0 + ay * (V.t0 + (i + 0.5) * DT);
      for (let j = 0; j < NTH; j++) {
        const r = V.r[i * NTH + j];
        if (!r) continue;
        const th = ((j + 0.5) / NTH) * 2 * Math.PI;
        const y = ty + r * (uy * Math.cos(th) + vy * Math.sin(th));
        if (y < low) low = y;
      }
    }
  }
  return low;
}

/** Bacak silindirinin döşemesi (props.js padRoller): yarıçap, yarı boy (m). */
export const ROLLER = Object.freeze({ r: 0.042, half: 0.142 });
/** Diz silindirinin (oturarak calf) merkezi diz ekleminden uyluk boyunca bu kadar yukarıda (m): uyluğun alt ucunda, dizkapağının
 *  üstünde (2 cm'de silindir diz zarflarının sınırına düşüyor, kavalın 3,5 cm içindeydi). */
export const KNEE_ROLLER_UP = 0.07;
/** Silindirin yaslandığı bacak kemikleri. */
export const ROLLER_BONES = ['thigh_L', 'thigh_R', 'shin_L', 'shin_R', 'foot_L', 'foot_R'];
const _rp = Array.from({ length: 15 * 16 }, () => new THREE.Vector3());
/**
 * Bacak silindirinin (ekseni dünya x) merkezinin `base`ten `d` (birim, bacaktan dışarı) yönündeki uzaklığı (m): döşemesi bacak
 * zarflarına tam PAD_SINK gömülür. Eskiden merkez eklemden sabit 7 cm uzaktaydı: 4,2 cm yarıçaplı silindir kavalın 1,5–1,8, oturarak
 * calf'ın diz silindiri uyluğun 5,3 cm içindeydi, leg extension'da 1 cm havadaydı (çarpışma taraması 2026-12-19). Bacak zarfın
 * eriminde değilse `off0`.
 * @param {*} F fk çıktısı @param {THREE.Vector3} base @param {THREE.Vector3} d @param {number} [off0]
 */
export function rollerOffset(F, base, d, off0 = 0.07) {
  let i = 0;
  for (let a = 0; a < 15; a++) for (let k = 0; k < 16; k++) {
    const t = (k / 16) * Math.PI * 2;
    _rp[i++].set(-ROLLER.half + (2 * ROLLER.half * a) / 14, ROLLER.r * Math.cos(t), ROLLER.r * Math.sin(t)).add(base).addScaledVector(d, off0);
  }
  return off0 + padShift([F], _rp, d, ROLLER_BONES);
}

/**
 * padShift, sonra gömülme PAD_SINK'e inene dek 3 mm adımla dışarı (en çok 10 cm). Ayak ucu / topuk zarfı keskin: gömülme kaymayla
 * 2 cm'de 4 cm değişir, padShift'in adımları salınıp derinde kalabiliyordu (GHD ayak plakası, leg press platformu 2026-12-19).
 * @param {*[]} Fs @param {THREE.Vector3[]} pts @param {THREE.Vector3} dir @param {string[]} bones
 */
export function padClear(Fs, pts, dir, bones, sink = PAD_SINK) {
  let s = padShift(Fs, pts, dir, bones, { sink });
  const q = pts.map((p) => p.clone());
  const depth = (x) => { let d = -Infinity; for (const F of Fs) { q.forEach((p, i) => p.copy(pts[i]).addScaledVector(dir, x)); d = Math.max(d, zarfDeepest(F, q, bones)); } return d; };
  while (s < 0.1 && depth(s) > sink) s += 0.003;
  return s;
}
