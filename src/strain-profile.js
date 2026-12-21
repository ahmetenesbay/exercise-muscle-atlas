// Hareket boyunca her kasın ne zaman, ne kadar çalıştığı. Parlaklık = kasın EMG tepe değeri (aktivasyon) × o anki yük profili
// (0..1). Yük profili kasın boyunun değişim hızından değil, hareketin taşıdığı yükten gelir (loadCurve): kalıbın zorlanma eğrisi
// (`effort`) en zor duruşu verir; yük bu duruştan uzaklaştıkça azalır, indirme (eksantrik) aynı duruşta kaldırmanın ECC katıdır,
// hiçbir çalışan kas FLOOR'un altına inmez (dönüş noktası, kilitlenme: yük hâlâ tutuluyor). Durarak tutmada (zorlanma eğrisi
// sabit: plank, taşıma) profil baştan sona 1.
// Tek kollu/bacaklı harekette dinlenen taraf karanlık kalır: hareket çalışan uzvu söylüyorsa (`work`, patterns.js) ona göre, yoksa
// kasın uçlarının (bağlı olduğu kemikler) boy değişiminden bulunur. Hareketin bütün çalışan kasları aynı profili paylaşır; kaslar
// arası fark EMG değerinden gelir. Ölçümü olmayan ana kaslar (timing) aynı profili EMG'siz alır: yalnız ne zaman kasıldıkları.
import * as THREE from 'three';
import { fk, BIND_POS } from './motion/fk.js';
import { samplePose } from './motion/pose.js';
import { MUSCLE_JOINTS } from './muscle-joints.js';

/** Çalışan kasın hiçbir anda inmediği yük payı (tepe değerin kesri). Tekrarın en kolay anında (kilitlenme, dönüş) yük kalkmaz,
 *  yalnız moment kolu kısalır; bu anlarda çalışan kasın EMG'si tepe değerinin aşağı yukarı üçte biri kadar kalır. */
export const FLOOR = 0.35;
/** Eksantrik (yükü frenleyerek indirme) geçişte yük, aynı duruşun konsantrik geçişindekinin bu katı. */
export const ECC = 0.8;
/** İki an aynı duruş sayılır: her eklemi, hareketin en birbirinden uzak iki duruşu arasındaki farkın bu kesrinden yakınsa. */
export const SAME_POSE = 0.1;
/** Boyu bundan az (oransal) değişen kas hareket etmiyor sayılır (yalnız çalışan tarafı bulmak için). */
export const STATIC_RANGE = 0.04;
/** Boyu ölçülemeyen (kürek kemiği modelde oynamıyor, deri ağırlığı eksik) ama bu kadar aktif kas ana kastır. */
export const PRIME_ACT = 0.6;
const SAMPLES = 48;
const MIN_SHARE = 0.08;

/**
 * @param {ArrayLike<number>} positions köşe konumları (bağlama duruşu, metre), xyz
 * @param {ArrayLike<number>} skinIndex köşe başına 4 kemik indeksi
 * @param {ArrayLike<number>} skinWeight köşe başına 4 ağırlık
 * @param {string[]} jointOf kemik indeksi → eklem adı
 * @returns {{ joint: string, point: number[] }[]} deri ağırlığının en az %8'ini taşıyan her kemik için ağırlıklı merkez
 */
export function muscleAnchors(positions, skinIndex, skinWeight, jointOf, minShare = MIN_SHARE) {
  const acc = new Map();
  let total = 0;
  for (let v = 0; v < positions.length / 3; v++) {
    for (let k = 0; k < 4; k++) {
      const w = skinWeight[v * 4 + k];
      if (!w) continue;
      const j = jointOf[skinIndex[v * 4 + k]];
      if (!j) continue;
      const a = acc.get(j) ?? acc.set(j, [0, 0, 0, 0]).get(j);
      a[0] += positions[v * 3] * w; a[1] += positions[v * 3 + 1] * w; a[2] += positions[v * 3 + 2] * w; a[3] += w;
      total += w;
    }
  }
  return [...acc].filter(([, a]) => a[3] >= minShare * total)
    .map(([joint, a]) => ({ joint, point: [a[0] / a[3], a[1] / a[3], a[2] / a[3]] }));
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3();
function place(anchor, F, out) {
  return out.fromArray(anchor.point).sub(_b.fromArray(BIND_POS[anchor.joint])).applyQuaternion(F.quat[anchor.joint]).add(F.pos[anchor.joint]);
}
/** Uç noktaları arasındaki toplam mesafe (kasın boyu yerine geçer). */
function lengthIn(anchors, F) {
  const pts = anchors.map((a) => place(a, F, new THREE.Vector3()));
  let L = 0;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) L += pts[i].distanceTo(pts[j]);
  return L;
}

/**
 * kind (bilgi; yükü yalnız 'rest' değiştirir): move (boyu değişiyor), static (sabitleyici), sync (ana kas ama boyu ölçülemiyor),
 *       rest (tek kollu/bacaklı harekette dinlenen taraf: yük 0), hold (durarak tutma hareketi)
 * load: aktivasyon × yük profili (loadCurve); dinlenen taraf 0. timing: ölçümsüz ana kas, load yalnız yük profili (büyüklük yok).
 * level: ölçümsüz kasın tepe parlaklığı (opts.level; yoksa TIMING_LEVEL).
 * @typedef {{ kind: 'move'|'static'|'sync'|'rest'|'hold', load: Float32Array, timing?: true, level?: number }} MuscleProfile
 * @param {Record<string, number>} activation kas anahtarı → aktivasyon (0..1)
 * @param {Map<string, { key: string, anchors: { joint: string, point: number[] }[] }>} meshes mesh kimliği (key__yan) → uçlar
 * @param {import('./motion/pose.js').Pose[]} keys hareketin anahtar pozları
 * @param {(phase: number) => number} effort kalıbın zorlanma eğrisi (yük profilinin kaynağı)
 * @param {{ arms?: 'L'|'R', legs?: 'L'|'R', phases?: { from: number, to: number, arms?: 'L'|'R', legs?: 'L'|'R' }[] }} [work] tek taraflı
 *   harekette çalışan kol / bacak (patterns.js). Verilen uzvun öbür yanındaki kol/bacak kasları dinlenir (gövde kasları iki yanda kalır).
 *   phases: yanları sırayla çalışan hareket (bird dog); her evre aralığında o aralığın uzvunun öbür yanı dinlenir. Verilmezse çalışan
 *   taraf kas boylarından bulunur.
 * @param {{ timing?: Iterable<string> }} [opts] timing: hareketin ölçümü olmayan ana kasları (anahtar). Yük profilini EMG'siz alırlar
 *   (en zor an 1); tek taraflı harekette dinlenen tarafları 'rest'. Ölçülen kasların sonucunu değiştirmezler: durarak tutma ve dinlenen
 *   taraf kararı ölçülen kaslardan verilir (hareketin hiç ölçümü yoksa ana kaslardan).
 *   level: ölçümsüz kasların tepe parlaklığı (strain-view.js timingLevel: ölçülmüş ana kastan parlak görünmesinler); verilirse
 *   ölçümsüz profillere `level` olarak yazılır, verilmezse boyama TIMING_LEVEL kullanır. Yükü (load) değiştirmez.
 * @returns {Map<string, MuscleProfile>} hareketin kullandığı her mesh için evre örnekleri
 */
export function strainProfile(activation, meshes, keys, effort, work, { timing = [], level } = {}) {
  const frames = Array.from({ length: SAMPLES }, (_, i) => fk(samplePose(keys, i / SAMPLES)));
  const symmetric = mirrorSymmetric(frames);
  const timed = new Set(timing);
  const info = new Map();
  for (const [id, m] of meshes) {
    const measured = activation?.[m.key] ?? 0;
    // Ölçümsüz ana kas karar için tam aktif sayılır (ana kas); yükü yalnız profil olur.
    const act = measured > 0 ? measured : timed.has(m.key) ? 1 : 0;
    if (act <= 0) continue;
    // Tek kemiğe bağlı mesh'in (deri ağırlığı tek kemikte) boyu ölçülemez: boyu değişmiyor sayılır.
    const L = m.anchors.length < 2 ? frames.map(() => 1) : frames.map((F) => lengthIn(m.anchors, F));
    const mean = L.reduce((s, x) => s + x, 0) / SAMPLES;
    const range = (Math.max(...L) - Math.min(...L)) / mean;
    info.set(id, { key: m.key, side: id.slice(-1), act, L, moving: range >= STATIC_RANGE, timing: !(measured > 0) });
  }
  const movingKeys = new Set([...info.values()].filter((x) => x.moving).map((x) => x.key));
  // Hareketin karakterini (durarak tutma, dinlenen taraf) ölçülen kaslar belirler; ölçüm yoksa ana kaslar.
  const deciders = [...info.values()].some((x) => !x.timing) ? [...info.values()].filter((x) => !x.timing) : [...info.values()];
  // Anlamlı çalışan kasların hiçbiri boy değiştirmiyorsa hareket durarak tutmadır (plank): dinlenen taraf aranmaz.
  const isometric = !deciders.some((x) => x.moving && x.act >= 0.25);
  // Tek taraflı hareket: bir tarafın hareket eden kasları öbürünün üçte birinden azsa çalışan taraf belli. Hareket çalışan uzvu
  // söylüyorsa bu tahmin yapılmaz: iki bacağın da oynadığı step-up / split squat'ta ve ana kasın boyu ölçülemeyen tek kol row'da
  // (sağ latissimus'un kola bağlı ucu deri ağırlığının %8'inin altında) iki yan eşit yanıyordu.
  const declared = Boolean(work?.arms || work?.legs || work?.phases);
  const score = { L: 0, R: 0 };
  for (const x of deciders) if (x.moving && x.side in score) score[x.side] += x.act;
  const idle = symmetric || declared ? null : score.L < score.R / 3 ? 'L' : score.R < score.L / 3 ? 'R' : null;
  const out = new Map();
  if (symmetric) {
    // Ayna simetrik hareket (iki kol / iki bacak aynı anda, aynı biçimde): iki yan aynı yanar. Modelde sol ve sağ kasın
    // deri ağırlıkları birebir simetrik değil (ör. sağ latissimus'un kola bağlı ucu eksik): yanlar ayrı ölçülünce bir yan
    // "dinlenen kol" sayılıp kararıyor ya da bir anda öbüründen farklı yanıp sönüyordu. Her çiftte daha çok değişen yan ölçülür.
    for (const [id, own] of info) {
      const twin = info.get(id.replace(/[LR]$/, (c) => (c === 'L' ? 'R' : 'L')));
      if (!twin || !/[LR]$/.test(id)) continue;
      const rng = (x) => (Math.max(...x.L) - Math.min(...x.L)) / (x.L.reduce((a, b) => a + b, 0) / SAMPLES);
      const lead = rng(twin) > rng(own) || (rng(twin) === rng(own) && twin.side === 'L') ? twin : own;
      if (lead !== own) info.set(id, { ...lead, side: own.side });
    }
  }
  const curve = loadCurve(frames, effort);
  for (const [id, own] of info) {
    // İki taraflı harekette bir yanın boy değişimi eşiğin altında kalabilir (modelde L/R uçları birebir simetrik değil):
    // o yan dinlenen uzuv değil, ikizi gibi çalışır.
    const twin = info.get(id.replace(/[LR]$/, (s) => (s === 'L' ? 'R' : 'L')));
    const x = !own.moving && twin?.moving && own.side !== idle && idle === null ? { ...twin, side: own.side } : own;
    // Aynı kas öbür tarafta hareket ediyorsa bu taraf dinlenen uzuv (tek kol/bacak); yoksa sabitleyici ya da boyu ölçülemeyen ana kas.
    const limb = limbOf(x.key);
    const resting = Boolean(limb && work?.[limb] && /[LR]/.test(own.side) && own.side !== work[limb]);
    const kind = resting ? 'rest' : isometric ? 'hold' : x.moving ? 'move'
      : movingKeys.has(x.key) ? 'rest' : x.act >= PRIME_ACT ? (x.side === idle ? 'rest' : 'sync') : 'static';
    const load = new Float32Array(SAMPLES);
    // Sırayla iki yan (bird dog): evre aralığında çalışan uzvun öbür yanı o aralıkta dinlenir.
    const off = (i) => Boolean(limb && /[LR]/.test(own.side) && work?.phases?.some((p) => p[limb] && p[limb] !== own.side && i / SAMPLES >= p.from && i / SAMPLES < p.to));
    if (kind !== 'rest') for (let i = 0; i < SAMPLES; i++) load[i] = off(i) ? 0 : Math.min(1, x.act * curve[i]);
    out.set(id, own.timing ? { kind, load, timing: true, ...(level === undefined ? {} : { level }) } : { kind, load });
  }
  return out;
}

/**
 * Kasın uzvu (MUSCLE_JOINTS'ten): kol (omuz kuşağı dahil: köprücük/kürek, kol, ön kol, el), bacak (uyluk, kaval, ayak) ya da gövde
 * (null). Kafatasına uzanan boyun kasları (trapez üstü, SCM) gövde sayılır: tek kolla taşımada iki yanda çalışırlar.
 * @param {string} key @returns {'arms'|'legs'|null}
 */
export function limbOf(key) {
  const j = MUSCLE_JOINTS[key];
  if (!j || j.includes('head')) return null;
  if (j.some((x) => /^(clavicle|upperarm|forearm|hand|fingers)_S$/.test(x))) return 'arms';
  if (j.some((x) => /^(thigh|shin|foot)_S$/.test(x))) return 'legs';
  return null;
}

/** Duruş ölçüsünde eklemle dönen uç nokta (eklemin yerel çerçevesinde, 10 cm). */
const TIP = new THREE.Vector3(1, 1, 1).normalize().multiplyScalar(0.1);
/**
 * Hareketin yük profili (0..1, evre örnekleri): bütün çalışan kasları aynı eğri sürer, kas başına EMG ile ölçeklenir.
 * 1) Zorlanma eğrisi en yüksek değerine bölünür (r; en zor an = 1). Eğri sabitse (durarak tutma) profil baştan sona 1.
 * 2) Duruşun yükü: yük duruşa bağlıdır (dış yükün eklemlere moment kolu), zamana değil. Her an, eğrinin her anından (r) duruş
 *    uzaklığıyla doğrusal azalan bir pay alır: aynı duruşta tam, hareketin en uzak iki duruşu kadar uzakta FLOOR katı. Böylece en zor
 *    duruşa (dipteki squat, çekiş sonundaki row) yaklaşırken yük kademeli artar; zorlanma eğrisinin dar çanı yarı yolu FLOOR'a
 *    indiriyordu.
 * 3) Eksantrik: aynı duruştan (SAME_POSE) geçen anlardan zorlanma eğrisi daha düşük olan (indirme) en çok ECC katına iner; eğri iki
 *    geçişte eşitse ikisi de tam.
 * 4) FLOOR: çalışan kas hiçbir anda (dönüş noktası, kilitlenme dahil) tepe değerinin bu kesrinin altına inmez.
 * @param {{ pos: Record<string, THREE.Vector3>, quat?: Record<string, THREE.Quaternion> }[]} frames evre örneklerinde eklemler (fk)
 * @param {(phase: number) => number} effort kalıbın zorlanma eğrisi
 * @returns {Float32Array}
 */
export function loadCurve(frames, effort) {
  const n = frames.length;
  const e = frames.map((_, i) => effort(i / n));
  const top = Math.max(...e), low = Math.min(...e);
  const out = new Float32Array(n).fill(1);
  if (!(top > 0) || top - low <= 1e-3 * top) return out;
  const r = e.map((v) => v / top);
  // Duruş: her eklemin merkezi ve eklemle dönen bir uç nokta (merkezden 10 cm). Yalnız merkezler yetmez: baldır kaldırmada ayak
  // bileği yerinde döner, merkezler kıpırdamaz (eskiden duruş farkı sayısal gürültüydü, profil titriyordu).
  const joints = Object.keys(frames[0].pos);
  const pts = frames.map((F) => joints.flatMap((k) => [F.pos[k], F.quat?.[k] ? TIP.clone().applyQuaternion(F.quat[k]).add(F.pos[k]) : F.pos[k]]));
  const dist = Array.from({ length: n }, () => new Float32Array(n));
  let span = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      let d = 0;
      for (let k = 0; k < pts[i].length; k++) d = Math.max(d, pts[i][k].distanceTo(pts[j][k]));
      dist[i][j] = dist[j][i] = d;
      span = Math.max(span, d);
    }
  }
  for (let i = 0; i < n; i++) {
    let pose = r[i], same = r[i];
    for (let j = 0; j < n; j++) {
      const d = span > 1e-4 ? dist[i][j] / span : 0;
      pose = Math.max(pose, r[j] * (1 - (1 - FLOOR) * d));
      if (d <= SAME_POSE) same = Math.max(same, r[j]);
    }
    out[i] = Math.max(FLOOR, pose * Math.max(ECC, r[i] / same));
  }
  return out;
}

const PAIRS = ['upperarm', 'forearm', 'hand', 'thigh', 'shin', 'foot'];
/**
 * Hareket boyunca sol uzuvlar sağdakilerin aynadaki görüntüsü mü (orta hatta göre, 4 cm içinde)?
 * İki kollu pres / row: evet. Bird dog, yürüyüş, tek kollu hareket: hayır.
 * @param {{ pos: Record<string, THREE.Vector3> }[]} frames
 */
export function mirrorSymmetric(frames) {
  return frames.every((F) => {
    const mid = F.pos.pelvis.x;
    return PAIRS.every((j) => {
      const l = F.pos[`${j}_L`], r = F.pos[`${j}_R`];
      return Math.hypot(l.x - mid + (r.x - mid), l.y - r.y, l.z - r.z) < 0.04;
    });
  });
}

/** @param {MuscleProfile} p @param {number} phase 0..1 */
export function loadAt(p, phase) {
  const n = p.load.length;
  const s = (((phase % 1) + 1) % 1) * n;
  const i = Math.floor(s), f = s - i;
  return p.load[i] * (1 - f) + p.load[(i + 1) % n] * f;
}
