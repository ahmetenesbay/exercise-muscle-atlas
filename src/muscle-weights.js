// Kas köşelerinin deri ağırlıklarını kasın kendi kemiklerine sınırlar (muscle-joints.js tablosu).
// İzin verilmeyen bir kemiğe düşen ağırlık, köşeye en yakın izinli kemik parçasına taşınır.

/** Parçanın uç noktası yoksa eklemden bu yönde uzatılır (m). */
const TIP = {
  head: [0, 0.2, 0.02],
  fingers_L: [0.004, -0.09, 0.02], fingers_R: [-0.004, -0.09, 0.02],
  foot_L: [0, -0.04, 0.16], foot_R: [0, -0.04, 0.16],
};
/** Eklem → parçanın öbür ucundaki eklem. */
const NEXT = {
  pelvis: 'spine', spine: 'chest', chest: 'neck', neck: 'head',
  clavicle_L: 'upperarm_L', upperarm_L: 'forearm_L', forearm_L: 'hand_L', hand_L: 'fingers_L',
  clavicle_R: 'upperarm_R', upperarm_R: 'forearm_R', forearm_R: 'hand_R', hand_R: 'fingers_R',
  thigh_L: 'shin_L', shin_L: 'foot_L', thigh_R: 'shin_R', shin_R: 'foot_R',
};

/**
 * Kürek kemiğinin köşeleri (bağlama duruşu, m; iskelet mesh'inin clavicle_L köşelerinden ölçüldü, sağ taraf x'in aynası).
 * Omuz kuşağı eklemi (clavicle_S) köprücükle birlikte kürek kemiğini de döndürür; ama köprücüğün tek doğru parçası
 * kürek kemiğini temsil etmiyordu: kürek kemiği üstündeki rotator cuff ve teres major köşelerinin kaburga (göğüs)
 * payı "en yakın izinli parça" olarak humerusa gidiyor, kol kalkınca kasın kürek kemiğindeki ucu kolla birlikte uçuyordu.
 */
const SCAPULA_L = {
  superiorAngle: [0.082, 1.401, -0.09], spineRoot: [0.061, 1.359, -0.112], inferiorAngle: [0.094, 1.245, -0.113],
  acromion: [0.174, 1.403, -0.057],
};
export const SCAPULA = {
  L: SCAPULA_L,
  R: Object.fromEntries(Object.entries(SCAPULA_L).map(([k, [x, y, z]]) => [k, [-x, y, z]])),
};
/**
 * Kürek kemiğini çizen parçalar: iç kenar (üst açı → spina kökü → alt açı) ve spina (kök → akromiyon). Dış kenar yok:
 * koltuk altında humerusa daha yakın olan triceps uzun başı köşeleri ona çekilip kol kalkınca yırtılıyordu.
 */
const scapulaSegments = (s) => [
  [s.superiorAngle, s.spineRoot], [s.spineRoot, s.inferiorAngle], [s.spineRoot, s.acromion],
];

/**
 * Bağlama duruşunda her eklemin kemik parçası (eklem merkezinden bir sonraki ekleme). Omuz kuşağı (clavicle_S)
 * köprücük parçasına ek olarak kürek kemiğinin parçalarını da taşır: değer tek parça [a, b] ya da parça listesidir.
 * @param {Record<string, number[]>} bindPos
 * @returns {Record<string, [number[], number[]] | [number[], number[]][]>}
 */
export function boneSegments(bindPos) {
  const out = {};
  for (const [j, a] of Object.entries(bindPos)) {
    const b = NEXT[j] ? bindPos[NEXT[j]] : a.map((v, k) => v + (TIP[j]?.[k] ?? 0));
    const side = /^clavicle_([LR])$/.exec(j)?.[1];
    out[j] = side ? [[a, b], ...scapulaSegments(SCAPULA[side])] : [a, b];
  }
  return out;
}

/** Tek parça ya da parça listesi → parça listesi. */
const segList = (s) => (typeof s[0][0] === 'number' ? [s] : s);

function segDist2(x, y, z, [a, b]) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const L = dx * dx + dy * dy + dz * dz;
  let t = L ? ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / L : 0;
  t = Math.max(0, Math.min(1, t));
  const px = a[0] + t * dx - x, py = a[1] + t * dy - y, pz = a[2] + t * dz - z;
  return px * px + py * py + pz * pz;
}

/**
 * İzinli payı olmayan köşede yasak ağırlık en yakın izinli kemik parçasına ve ondan en çok bu kadar uzaktaki parçalara
 * azalarak paylaşılır (m): sert "en yakın" kararı iki kemiğe neredeyse eşit uzak komşu köşeleri ayrı kemiklere veriyordu.
 */
export const RESTRICT_BLEND = 0.03;
/**
 * Köşenin izinli payı (toplamın) en az bu orandaysa yasak pay tamamen izinli payların oranında dağılır: ham ağırlık
 * kemiklere yakınlıkla verildiği için bu, aktarımı yalnız izinli kemiklerle yapmaya denk düşer ve komşu köşeler aynı
 * oranı alır. Daha az izinli payda en yakın parça kuralıyla doğrusal karışır.
 */
export const RESTRICT_OWN = 0.5;

/**
 * Köşe ağırlıklarını yerinde düzeltir: izin verilmeyen eklemdeki ağırlık köşenin izinli paylarının oranında
 * (RESTRICT_OWN), izinli payı azsa en yakın izinli kemik parçalarına (RESTRICT_BLEND) dağılır. Toplam değişmez.
 * @param {ArrayLike<number>} positions bağlama duruşu, metre
 * @param {Uint16Array|number[]} skinIndex köşe başına 4
 * @param {Float32Array|number[]} skinWeight köşe başına 4
 * @param {(string|null)[]} jointOf kemik indeksi → eklem adı
 * @param {string[]} allowed izinli eklem adları
 * @param {ReturnType<typeof boneSegments>} segments boneSegments çıktısı
 * @returns {number} değişen köşe sayısı
 */
export function restrictWeights(positions, skinIndex, skinWeight, jointOf, allowed, segments) {
  const okList = [...new Set(allowed.map((j) => jointOf.indexOf(j)).filter((i) => i >= 0))];
  if (!okList.length) return 0;
  const isOk = new Uint8Array(jointOf.length);
  for (const i of okList) isOk[i] = 1;
  const segs = okList.map((i) => segList(segments[jointOf[i]]));
  /** eklem indeksi → ağırlık: köşenin izinli payları + paylaşılan yasak pay */
  const acc = new Float64Array(jointOf.length), dist = new Float64Array(okList.length);
  let changed = 0;
  for (let v = 0; v < skinWeight.length / 4; v++) {
    let bad = 0, own = 0;
    for (let c = 0; c < 4; c++) {
      const w = skinWeight[v * 4 + c];
      if (w) { if (isOk[skinIndex[v * 4 + c]]) own += w; else bad += w; }
    }
    if (!bad) continue;
    changed++;
    for (const i of okList) acc[i] = 0;
    const keep = Math.min(1, own / (own + bad) / RESTRICT_OWN);
    for (let c = 0; c < 4; c++) {
      const w = skinWeight[v * 4 + c], j = skinIndex[v * 4 + c];
      if (w && isOk[j]) acc[j] += w * (1 + (bad * keep) / own);
    }
    if (keep < 1) {
      const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
      let dmin = Infinity;
      for (let k = 0; k < okList.length; k++) {
        let d = Infinity;
        for (const seg of segs[k]) d = Math.min(d, segDist2(x, y, z, seg));
        dist[k] = Math.sqrt(d);
        if (dist[k] < dmin) dmin = dist[k];
      }
      let sum = 0;
      for (let k = 0; k < okList.length; k++) { dist[k] = Math.max(0, 1 - (dist[k] - dmin) / RESTRICT_BLEND); sum += dist[k]; }
      for (let k = 0; k < okList.length; k++) acc[okList[k]] += (bad * (1 - keep) * dist[k]) / sum;
    }
    const all = okList.filter((i) => acc[i] > 1e-6).map((i) => [i, acc[i]]).sort((p, q) => q[1] - p[1]);
    // 4 yuvaya sığmayan en hafif paylar en ağıra eklenir.
    while (all.length > 4) { const [, w] = all.pop(); all[0][1] += w; }
    for (let c = 0; c < 4; c++) { skinIndex[v * 4 + c] = all[c]?.[0] ?? 0; skinWeight[v * 4 + c] = all[c]?.[1] ?? 0; }
  }
  return changed;
}

/**
 * Ağırlıkları mesh komşuluğu boyunca yumuşatır (yerinde): her köşe komşularının ortalamasına yaklaşır.
 * Eklem üstünde bir kemikten öbürüne geçiş birkaç köşe yerine kasın bir bölümüne yayılır; böylece
 * eklem bükülünce kas tek bir kıvrımda ezilip uzamaz. Köşe başına en ağır 4 eklem kalır.
 * @param {ArrayLike<number>} index üçgen köşe indeksleri
 * @param {Uint16Array|number[]} skinIndex
 * @param {Float32Array|number[]} skinWeight
 * @param {number} iterations
 * @param {number} [alpha] her adımda komşu ortalamasına yaklaşma oranı
 */
export function smoothWeights(index, skinIndex, skinWeight, iterations, alpha = 0.5) {
  const n = skinWeight.length / 4;
  if (!iterations || !n) return;
  // Komşuluk (CSR).
  const deg = new Uint32Array(n);
  for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) { deg[index[t + k]] += 2; }
  const start = new Uint32Array(n + 1);
  for (let i = 0; i < n; i++) start[i + 1] = start[i] + deg[i];
  const nb = new Uint32Array(start[n]), fill = start.slice(0, n);
  for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = index[t + k], b = index[t + (k + 1) % 3], c = index[t + (k + 2) % 3];
    nb[fill[a]++] = b; nb[fill[a]++] = c;
  }
  // Yoğun ağırlıklar: bu mesh'te geçen eklemler üzerinden.
  const used = [...new Set(Array.from(skinIndex).filter((_, i) => skinWeight[i] > 0))];
  const col = new Map(used.map((j, c) => [j, c]));
  const J = used.length;
  if (J < 2) return;
  let W = new Float32Array(n * J), next = new Float32Array(n * J);
  for (let v = 0; v < n; v++) for (let c = 0; c < 4; c++) {
    const w = skinWeight[v * 4 + c];
    if (w) W[v * J + col.get(skinIndex[v * 4 + c])] += w;
  }
  for (let it = 0; it < iterations; it++) {
    for (let v = 0; v < n; v++) {
      const s = start[v], e = start[v + 1];
      for (let j = 0; j < J; j++) {
        let acc = 0;
        for (let k = s; k < e; k++) acc += W[nb[k] * J + j];
        const avg = e > s ? acc / (e - s) : W[v * J + j];
        next[v * J + j] = W[v * J + j] + alpha * (avg - W[v * J + j]);
      }
    }
    [W, next] = [next, W];
  }
  for (let v = 0; v < n; v++) {
    const top = used.map((j, c) => [j, W[v * J + c]]).sort((a, b) => b[1] - a[1]).slice(0, 4).filter((x) => x[1] > 1e-4);
    const sum = top.reduce((a, x) => a + x[1], 0) || 1;
    for (let c = 0; c < 4; c++) {
      skinIndex[v * 4 + c] = top[c]?.[0] ?? 0;
      skinWeight[v * 4 + c] = top[c] ? top[c][1] / sum : 0;
    }
  }
}

/** Boyun arkası kasları: omurgaya yaslanan payları yüksekliğe göre göğüs → boyun → kafa kemiğine dağıtılır. true: kafatasına yapışır. */
export const CERVICAL = { semispinalis: true, splenius: true, trapezius_upper: true, levator_scapulae: false };
const smooth01 = (x) => Math.min(1, Math.max(0, x));

/**
 * Model kurulurken boyun arkası kaslarının (semispinalis %85, üst trapez %73) ağırlığı göğüs kafesinde kalmıştı:
 * baş öne-arkaya eğilince bu kaslar yerinde durup boyundan ayrılıyordu. Köşenin omurga payı (göğüs + boyun + kafa)
 * bağlama duruşundaki yüksekliğine göre yeniden dağıtılır: C7'nin altı göğüs, üstü boyun, kafatası hizası kafa.
 * Omuz kuşağı (köprücük) payı olduğu gibi kalır; toplam değişmez.
 * @param {ArrayLike<number>} positions @param {Uint16Array|number[]} skinIndex @param {Float32Array|number[]} skinWeight
 * @param {(string|null)[]} jointOf @param {{ neck: number, head: number }} Y boyun ve kafa ekleminin yüksekliği
 * @param {boolean} skull kas kafatasına kadar uzanıyor mu
 */
export function cervicalWeights(positions, skinIndex, skinWeight, jointOf, Y, skull) {
  const J = { chest: jointOf.indexOf('chest'), neck: jointOf.indexOf('neck'), head: jointOf.indexOf('head') };
  if (J.chest < 0 || J.neck < 0 || (skull && J.head < 0)) return 0;
  const axial = new Set([J.chest, J.neck, J.head]);
  let changed = 0;
  for (let v = 0; v < skinWeight.length / 4; v++) {
    let a = 0;
    for (let c = 0; c < 4; c++) if (skinWeight[v * 4 + c] && axial.has(skinIndex[v * 4 + c])) a += skinWeight[v * 4 + c];
    if (!a) continue;
    const y = positions[v * 3 + 1];
    const toNeck = smooth01((y - (Y.neck - 0.02)) / 0.06);
    const toHead = skull ? smooth01((y - (Y.head - 0.01)) / 0.05) : 0;
    const want = [[J.chest, a * (1 - toNeck)], [J.neck, a * toNeck * (1 - toHead)], [J.head, a * toNeck * toHead]].filter(([, w]) => w > 1e-4);
    const others = [];
    for (let c = 0; c < 4; c++) {
      const w = skinWeight[v * 4 + c];
      if (w && !axial.has(skinIndex[v * 4 + c])) others.push([skinIndex[v * 4 + c], w]);
    }
    const all = [...others, ...want].sort((p, q) => q[1] - p[1]);
    // 4 yuvaya sığmayan en hafif paylar en ağıra eklenir.
    while (all.length > 4) { const [, w] = all.pop(); all[0][1] += w; }
    for (let c = 0; c < 4; c++) { skinIndex[v * 4 + c] = all[c]?.[0] ?? 0; skinWeight[v * 4 + c] = all[c]?.[1] ?? 0; }
    changed++;
  }
  return changed;
}

/** Karın duvarı kasları: kaburgadan leğene köprü kurar, aradaki bel omurlarıyla bükülür. */
export const TRUNK = new Set(['rectus_abdominis', 'rectus_abdominis_upper', 'rectus_abdominis_lower', 'external_oblique', 'internal_oblique', 'transversus_abdominis']);

/**
 * Karın duvarının ön ve yan yüzü bel omurlarından uzak: "en yakın kemik" aktarımı bel hizasındaki köşeleri ya alt
 * kaburgaya (göğüs) ya leğen kemiğine %100 bağlamıştı. Komşu iki köşe biri göğüs biri leğenle döndüğünden mekik,
 * dönüş ve yana eğilmede karın göbek hizasında 5-12 cm yırtılıyordu. Köşenin gövde payı (leğen + bel + göğüs)
 * yüksekliğine göre yeniden dağıtılır: kalça kemiği tepesinin altı leğen, bel hizası bel omurları, alt kaburgalardan
 * yukarısı göğüs; geçişler yumuşak (TRUNK_BANDS).
 * Uyluk gibi gövde dışı paylar olduğu gibi kalır; toplam değişmez.
 * @param {ArrayLike<number>} positions @param {Uint16Array|number[]} skinIndex @param {Float32Array|number[]} skinWeight
 * @param {(string|null)[]} jointOf @param {{ spine: number, chest: number }} Y bel (L5/S1) ve göğüs (T12/L1) ekleminin yüksekliği
 */
/**
 * Geçiş bantları (m), bel (L5/S1) ve göğüs (T12/L1) ekleminin yüksekliğine göre: leğen → bel, L5/S1'in 1 cm üstünden
 * 4 cm boyunca (kalça kemiği tepesine değen köşeler leğende kalır); bel → göğüs, T12/L1'in 10 cm altından 5 cm boyunca
 * (yan tarafta en alt kaburgalar o hizaya iner, onlara değen köşeler göğüste kalır).
 */
export const TRUNK_BANDS = { spine: [0.01, 0.04], chest: [-0.1, 0.05] };
export function trunkWeights(positions, skinIndex, skinWeight, jointOf, Y) {
  const J = { pelvis: jointOf.indexOf('pelvis'), spine: jointOf.indexOf('spine'), chest: jointOf.indexOf('chest') };
  if (J.pelvis < 0 || J.spine < 0 || J.chest < 0) return 0;
  const axial = new Set([J.pelvis, J.spine, J.chest]);
  let changed = 0;
  for (let v = 0; v < skinWeight.length / 4; v++) {
    let a = 0;
    for (let c = 0; c < 4; c++) if (skinWeight[v * 4 + c] && axial.has(skinIndex[v * 4 + c])) a += skinWeight[v * 4 + c];
    if (!a) continue;
    const y = positions[v * 3 + 1];
    const toSpine = smooth01((y - (Y.spine + TRUNK_BANDS.spine[0])) / TRUNK_BANDS.spine[1]);
    const toChest = smooth01((y - (Y.chest + TRUNK_BANDS.chest[0])) / TRUNK_BANDS.chest[1]);
    const want = [[J.pelvis, a * (1 - toSpine)], [J.spine, a * toSpine * (1 - toChest)], [J.chest, a * toSpine * toChest]].filter(([, w]) => w > 1e-4);
    const others = [];
    for (let c = 0; c < 4; c++) {
      const w = skinWeight[v * 4 + c];
      if (w && !axial.has(skinIndex[v * 4 + c])) others.push([skinIndex[v * 4 + c], w]);
    }
    const all = [...others, ...want].sort((p, q) => q[1] - p[1]);
    while (all.length > 4) { const [, w] = all.pop(); all[0][1] += w; }
    for (let c = 0; c < 4; c++) { skinIndex[v * 4 + c] = all[c]?.[0] ?? 0; skinWeight[v * 4 + c] = all[c]?.[1] ?? 0; }
    changed++;
  }
  return changed;
}

/**
 * Dirsek iç yüzü (2026-12-19 dirsek çukuru). Model kurulurken kas ağırlıkları kemik noktalarına ters kare uzaklıkla 6 cm yarıçapta
 * aktarıldı (tools/lib/rig.mjs transferWeights). Dirsekte humerusun alt ucu ile radius/ulna başı bu yarıçapta birlikte kaldığından
 * kasların humerus → ön kol geçişi eklemin ±6–8 cm'sine yayıldı: eklem hizasında ön kol payı %30, 3 cm yukarıda %18 (biceps,
 * brachialis, brachioradialis, pronator teres, bilek bükücüleri). Kemik ise katı. Dirsek bükülünce humerusun önünde yatan doku ön kolla
 * kısmen dönüp humerusun ön yüzünden kayıyor, ön kolun başındaki doku da geride kalıyordu: dirsek çukurunda kaslar arası yarık
 * açılıyor, epikondiller ve trochlea görünüyordu (90°'de), 130°'de ilk görünen yüzey düz dirsekteki kas örtüsünden 2 cm içeri iniyordu.
 * Bükülmenin iç (ön) yüzünde geçiş eski geçişin ortasına daraltılır: ön kol payı g, [0,5 − k, 0,5 + k] aralığında 0 → 1 (smoothstep):
 * humerusa yaslanan doku humerusla, ön kola yaslanan doku ön kolla kalır, iç yüzde iki yan birbirine yaslanır.
 * Arka yüzde (olekranonun üstünden gerilen triceps, anconeus) geniş geçiş kalır: dış yüz bükülünce gerilir, orada dar geçiş kası yırtar.
 * İç epikondildeki ortak bükücü başlangıcında (FCR, palmaris, FDS, FCU) daraltma iç yana doğru söner: bu kirişli tabaka epikondile
 * yapışık, 130°'de dar geçişle başlangıcından kopup içi görünüyordu.
 */
export const ELBOW = {
  /** daraltma: g'nin 0,5 ± k aralığı 0 → 1'e yayılır */
  k: 0.2,
  /** ön yüz: köşe kol ekseninin (bağlama duruşu) bu kadar önündeyse (m) daraltma 0 → 1 */
  front: [-0.005, 0.01],
  /** iç yan: köşe dirsek merkezinden iç yana bu kadar uzaktaysa (m) daraltma 1 → 0 */
  medial: [0, 0.015],
  /** dirsek merkezinden uzaklık (m): bunun ötesinde dokunulmaz (orada g zaten 0 ya da 1) */
  reach: 0.12,
};
const sstep = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

/**
 * Dirseği geçen kasın humerus / ön kol paylarını bükülmenin iç yüzünde daraltır (yerinde). Yalnız iki eklemin (upperarm_S, forearm_S)
 * kendi payları değişir; toplam değişmez. Yardımcı (twist) kemikler dağıtılmadan önce çağrılmalı.
 * @param {ArrayLike<number>} positions bağlama duruşu, m @param {Uint16Array|number[]} skinIndex @param {Float32Array|number[]} skinWeight
 * @param {(string|null)[]} jointOf @param {'L'|'R'} side
 * @param {Record<string, number[]>} bindPos eklem merkezleri (BIND_POS)
 * @returns {number} değişen köşe sayısı
 */
export function elbowWeights(positions, skinIndex, skinWeight, jointOf, side, bindPos) {
  const { k, front, medial, reach } = ELBOW;
  return foldWeights(positions, skinIndex, skinWeight, jointOf.indexOf(`upperarm_${side}`), jointOf.indexOf(`forearm_${side}`),
    [bindPos[`upperarm_${side}`], bindPos[`forearm_${side}`], bindPos[`hand_${side}`]],
    { k, reach, inner: 1, band: front, medial, inward: side === 'R' ? 1 : -1 }); // +x vücudun solu: sağ kolda iç yan +x
}

/**
 * Diz arkası (2026-12-19 diz arkası). Dirsekteki aktarım hatası dizde de vardı: diz arkasını geçen kasların (hamstringler,
 * gastrocnemius iki baş, plantaris, popliteus, gracilis/sartorius uçları) uyluk → kaval geçişi eklemin ±4–6 cm'sine yayılmıştı (diz
 * hizasında kaval payı ~%50, 2 cm yukarıda %20, 2 cm aşağıda %80). Diz bükülünce arka-iç yanda femur ve tibia kondilleri kas yüzeyinin
 * 1,2 cm dışına çıkıyordu (90–120°: leg press, hack squat, leg curl'ler, nordic, lunge).
 * Bükülmenin iç yüzü burada arka: geçiş orada eski geçişin ortasına daraltılır (dirsekle aynı k). Uyluğa yaslanan doku (gastrocnemius
 * başlarının femur kondillerindeki başlangıcı dahil) femurla, kavala yaslanan doku (hamstring yapışmaları) kavalla kalır.
 * Ön yüzde (patella üstündeki quadriceps) geniş geçiş kalır: bükülünce gerilen yüz, dar geçiş orada kası yırtar.
 * Yan yönde sönüm yok: kondillerin yan yüzü ve fibula başı arkadaki daraltmanın dışında kalıyor; ölçümde iç/dış yanda kopma görülmedi.
 */
export const KNEE = {
  /** daraltma: g'nin 0,5 ± k aralığı 0 → 1'e yayılır */
  k: 0.2,
  /** arka yüz: köşe bacak ekseninin (bağlama duruşu) bu kadar arkasındaysa (m) daraltma 0 → 1 */
  back: [-0.005, 0.01],
  /** diz merkezinden uzaklık (m): bunun ötesinde dokunulmaz (orada g zaten 0 ya da 1) */
  reach: 0.15,
};

/**
 * Dizi geçen kasın uyluk / kaval paylarını bükülmenin iç (arka) yüzünde daraltır (yerinde). Yalnız thigh_S ve shin_S payları değişir;
 * toplam değişmez.
 * @param {ArrayLike<number>} positions bağlama duruşu, m @param {Uint16Array|number[]} skinIndex @param {Float32Array|number[]} skinWeight
 * @param {(string|null)[]} jointOf @param {'L'|'R'} side @param {Record<string, number[]>} bindPos eklem merkezleri (BIND_POS)
 * @returns {number} değişen köşe sayısı
 */
export function kneeWeights(positions, skinIndex, skinWeight, jointOf, side, bindPos) {
  const { k, back, reach } = KNEE;
  return foldWeights(positions, skinIndex, skinWeight, jointOf.indexOf(`thigh_${side}`), jointOf.indexOf(`shin_${side}`),
    [bindPos[`thigh_${side}`], bindPos[`shin_${side}`], bindPos[`foot_${side}`]], { k, reach, inner: -1, band: back });
}

/**
 * Menteşe eklemin (dirsek, diz) bükülme iç yüzünde üst / alt kemik paylarını daraltan ortak kural (yerinde).
 * @param {number} ju üst kemik eklem indeksi @param {number} jf alt kemik eklem indeksi
 * @param {number[][]} pts [üst eklem, menteşe merkezi, alt kemiğin ucu] (bağlama duruşu)
 * @param {{ k: number, reach: number, inner: 1|-1, band: number[], medial?: number[], inward?: number }} o
 *   inner: bükülmenin iç yüzü +z (dirsek: ön) ya da −z (diz: arka); band: köşenin eksenden iç yüze uzaklığında daraltma 0 → 1;
 *   medial/inward: verilirse daraltma iç yana (inward·x) doğru 1 → 0 söner.
 */
function foldWeights(positions, skinIndex, skinWeight, ju, jf, [S, E, H], o) {
  if (ju < 0 || jf < 0) return 0;
  const { k, reach, inner, band, medial, inward } = o;
  let changed = 0;
  for (let v = 0; v < skinWeight.length / 4; v++) {
    let a = 0, b = 0, ca = -1, cb = -1;
    for (let c = 0; c < 4; c++) {
      const w = skinWeight[v * 4 + c];
      if (!w) continue;
      if (skinIndex[v * 4 + c] === ju) { a += w; ca = c; } else if (skinIndex[v * 4 + c] === jf) { b += w; cb = c; }
    }
    if (!a || !b) continue;
    const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    if (Math.hypot(x - E[0], y - E[1], z - E[2]) > reach) continue;
    // Uzuv ekseninin (merkezin üstünde üst kemik, altında alt kemik) bu yükseklikteki z'si; köşe iç yüze ne kadar yakın.
    const T = y > E[1] ? S : H, axz = E[2] + ((y - E[1]) / (T[1] - E[1])) * (T[2] - E[2]);
    let f = sstep(((z - axz) * inner - band[0]) / (band[1] - band[0]));
    if (medial) f *= 1 - sstep(((x - E[0]) * inward - medial[0]) / (medial[1] - medial[0]));
    if (!f) continue;
    const g = b / (a + b), g2 = g + f * (sstep((g - (0.5 - k)) / (2 * k)) - g);
    skinWeight[v * 4 + ca] = (a + b) * (1 - g2);
    skinWeight[v * 4 + cb] = (a + b) * g2;
    changed++;
  }
  return changed;
}
