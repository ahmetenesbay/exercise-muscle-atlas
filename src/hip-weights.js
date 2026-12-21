// Kalçanın altındaki kas köşeleri uyluğa aittir. Model kurulurken ağırlıklar "en yakın kemik"ten aktarıldı;
// oturak kemiği (ischium) uyluk kaslarının içine sarktığı için hamstring, adduktor ve gracilis'in üst
// kısmı kalça ekleminin ~17 cm altına kadar leğen kemiğine bağlı kaldı. Gövde öne eğilince (dört ayak,
// deadlift, good morning) o parça gövdeyle dönüp kalçanın arkasından dışarı taşıyordu.

/** Kalça ekleminin bu kadar altına (oturak kemiğinin alt ucu) kadar leğen kemiği ağırlığı korunur (m). */
export const PELVIS_REACH = 0.07;
/** Sonrasında leğen ağırlığı bu mesafe boyunca yumuşakça uyluğa geçer (m). */
export const PELVIS_FADE = 0.05;
/** Yanı bilinmeyen mesh'te orta hattaki (pelvis tabanı) köşelere dokunulmaz (|x|, m). */
const MIDLINE = 0.03;

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * Köşe ağırlıklarını yerinde düzeltir.
 * @param {ArrayLike<number>} positions köşeler (bağlama duruşu, metre), xyz
 * @param {Uint16Array|number[]} skinIndex köşe başına 4 kemik indeksi (değiştirilir)
 * @param {Float32Array|number[]} skinWeight köşe başına 4 ağırlık (değiştirilir)
 * @param {(string|null)[]} jointOf kemik indeksi → eklem adı
 * @param {number} hipY kalça ekleminin yüksekliği (bağlama duruşu)
 * @param {'L'|'R'} [side] mesh'in yanı (bilinirse orta hatta yakın iç uyluk köşeleri de o yana gider)
 * @returns {number} değişen köşe sayısı
 */
export function thighOwnsBelowHip(positions, skinIndex, skinWeight, jointOf, hipY, side) {
  const pelvis = jointOf.indexOf('pelvis');
  const thigh = { L: jointOf.indexOf('thigh_L'), R: jointOf.indexOf('thigh_R') };
  if (pelvis < 0) return 0;
  let changed = 0;
  for (let v = 0; v < positions.length / 3; v++) {
    const x = positions[v * 3], y = positions[v * 3 + 1];
    if (!side && Math.abs(x) < MIDLINE) continue;
    const move = smooth((hipY - y - PELVIS_REACH) / PELVIS_FADE);
    if (move === 0) continue;
    const t = thigh[side ?? (x > 0 ? 'L' : 'R')]; // +x vücudun solu
    if (t < 0) continue;
    let pc = -1, tc = -1;
    for (let c = 0; c < 4; c++) {
      if (!skinWeight[v * 4 + c]) continue;
      if (skinIndex[v * 4 + c] === pelvis) pc = c;
      else if (skinIndex[v * 4 + c] === t) tc = c;
    }
    if (pc < 0) continue;
    const shift = skinWeight[v * 4 + pc] * move;
    if (move === 1) {
      // Leğen yuvası tamamen uyluğa döner (uyluk yuvası varsa ona eklenir).
      if (tc >= 0) { skinWeight[v * 4 + tc] += shift; skinWeight[v * 4 + pc] = 0; }
      else skinIndex[v * 4 + pc] = t;
    } else {
      skinWeight[v * 4 + pc] -= shift;
      if (tc < 0) {
        // Uyluk yuvası yoksa en hafif (ya da boş) yuvaya yaz.
        tc = [0, 1, 2, 3].filter((c) => c !== pc).reduce((a, b) => (skinWeight[v * 4 + b] < skinWeight[v * 4 + a] ? b : a));
        const lost = skinWeight[v * 4 + tc];
        skinIndex[v * 4 + tc] = t;
        skinWeight[v * 4 + tc] = 0;
        skinWeight[v * 4 + pc] += lost; // atılan küçük ağırlık leğene geri: toplam 1 kalır
      }
      skinWeight[v * 4 + tc] += shift;
    }
    changed++;
  }
  return changed;
}

const LEG = /^(thigh|shin|foot|toes?)_([LR])$/;

/**
 * Yanı bilinen kasın karşı bacağa verilmiş ağırlıklarını kendi bacağına taşır (yerinde değiştirir).
 * İki uyluğun iç yüzü birbirine çok yakın olduğundan "en yakın kemik" aktarımı iç uyluk kaslarını
 * (gracilis, semimembranosus, adduktorlar) kısmen öbür uyluğa bağlamıştı: tek diz kalkınca öbür bacak
 * o köşeleri aşağı çekip uyluğun altında şişlik yapıyordu.
 * @param {Uint16Array|number[]} skinIndex
 * @param {Float32Array|number[]} skinWeight
 * @param {(string|null)[]} jointOf
 * @param {'L'|'R'|undefined} side
 * @returns {number} değişen köşe sayısı
 */
export function ownSideLeg(skinIndex, skinWeight, jointOf, side) {
  if (side !== 'L' && side !== 'R') return 0;
  const other = side === 'L' ? 'R' : 'L';
  /** karşı bacak kemiği indeksi → kendi yanındaki eşi */
  const swap = new Map();
  jointOf.forEach((name, i) => {
    const m = name && LEG.exec(name);
    if (!m || m[2] !== other) return;
    const own = jointOf.indexOf(`${m[1]}_${side}`);
    if (own >= 0) swap.set(i, own);
  });
  if (!swap.size) return 0;
  let changed = 0;
  for (let v = 0; v < skinWeight.length / 4; v++) {
    let hit = false;
    for (let c = 0; c < 4; c++) {
      const w = skinWeight[v * 4 + c];
      const own = swap.get(skinIndex[v * 4 + c]);
      if (!w || own === undefined) continue;
      hit = true;
      const oc = [0, 1, 2, 3].find((k) => k !== c && skinWeight[v * 4 + k] && skinIndex[v * 4 + k] === own);
      if (oc === undefined) skinIndex[v * 4 + c] = own;
      else { skinWeight[v * 4 + oc] += w; skinWeight[v * 4 + c] = 0; }
    }
    if (hit) changed++;
  }
  return changed;
}
