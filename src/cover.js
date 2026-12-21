// Derin kası örten yüzeysel kas. Hareket oynarken çalışan bir derin kasın (ör. bel dikleştiriciler) üstündeki dinlenen kas
// (latissimus) yarı saydam çizilir: alttaki boyalı kas görünür. "Örtme" görüş yönüne göre değil, gövdenin içinden dışına doğru
// tanımlanır ve modelden bir kez çıkarılır (tools/cover-table.mjs → src/data/cover.json); sahne yalnız tabloyu okur.
//
// Ölçü (bağlama duruşu, metre): derin kasın köşelerinden (en çok `samples` tane) dışa doğru ışın atılır. "Dışa" = köşenin en
// yakın iskelet ekseninden (eklem → çocuk eklem doğru parçası) köşeye doğru yön. Işın kasın kendisinden çıkıp üst üste duran
// katmanları geçer; aralarında `gap`'ten büyük boşluk olunca durur (kol gövdenin yanında olsa da ona varmaz). Işının geçtiği her
// başka kas (ya da zar, ör. iliotibial bant) o köşeyi örter. Pay = örtülen köşe / bakılan köşe. Sol kasın ışını sağ yandaki kasları
// saymaz (uyluk içleri, orta hat). Tablo anahtar düzeyinde: sol ve sağın ortalaması.
import { buildBvh, rayHitsBvh } from './pick-bvh.js';
import { BIND_POS, PARENT } from './motion/fk.js';

/**
 * share: tabloya girmek için en az pay. deep: örtülen kasın en az aktivasyonu (0..1). low: örten kas bundan az çalışıyorsa saydamlaşır.
 * backing: örten kas olabilmek için iç yüzünün arkasında kas/zar olan en az pay (coverBacking). Saydamlaşan kasın ardında çoğunlukla
 *   kas görünmeli; yoksa çalışan derin kas değil, iskelet, organ ya da boşluk açığa çıkar (side plank'ta düz karın: iç oblik onun
 *   yalnız kenarında, ardı karın boşluğu ve omurga).
 * gap: ışın boyunca katmanlar arası en büyük boşluk (m). reach: ışının en uzun boyu (m). samples: kas başına en çok köşe.
 */
export const COVER = { share: 0.15, deep: 0.3, low: 0.2, backing: 0.5, gap: 0.02, reach: 0.12, samples: 300 };

/** Bağlama duruşunda iskelet eksenleri; uç kemiklere (baş, parmaklar, ayak) kısa bir uzantı. */
function skeletonSegments() {
  const P = (j) => BIND_POS[j];
  const segs = Object.entries(PARENT).map(([j, p]) => [P(p), P(j)]);
  segs.push([P('head'), [P('head')[0], P('head')[1] + 0.15, P('head')[2]]]);
  for (const s of ['L', 'R']) {
    const h = P(`hand_${s}`), f = P(`fingers_${s}`);
    segs.push([f, [2 * f[0] - h[0], 2 * f[1] - h[1], 2 * f[2] - h[2]]]);
    const a = P(`foot_${s}`);
    segs.push([a, [a[0], a[1] - 0.03, a[2] + 0.15]]);
  }
  return segs;
}

/** Dışa yön: (x, y, z)'ye en yakın iskelet ekseni noktasından ona doğru birim vektör (eksenin üstündeyse null). */
function outward(segs, x, y, z) {
  let best = Infinity, bx = 0, by = 0, bz = 0;
  for (const [a, b] of segs) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const L = ux * ux + uy * uy + uz * uz;
    let t = L > 0 ? ((x - a[0]) * ux + (y - a[1]) * uy + (z - a[2]) * uz) / L : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = a[0] + ux * t, qy = a[1] + uy * t, qz = a[2] + uz * t;
    const d = (x - qx) ** 2 + (y - qy) ** 2 + (z - qz) ** 2;
    if (d < best) { best = d; bx = qx; by = qy; bz = qz; }
  }
  const dx = x - bx, dy = y - by, dz = z - bz, n = Math.hypot(dx, dy, dz);
  return n < 1e-4 ? null : [dx / n, dy / n, dz / n];
}

/**
 * @param {{ kind: 'muscle'|'tendon', key: string, side: string, positions: Float32Array, index: ArrayLike<number> }[]} meshes
 *   kas ve zar mesh'leri, bağlama duruşunda metre
 * @returns {Map<string, Map<string, number>>} derin kas mesh'i (key__yan) → (örten kas anahtarı → pay 0..1)
 */
export function coverShares(meshes, { gap = COVER.gap, reach = COVER.reach, samples = COVER.samples } = {}) {
  const segs = skeletonSegments();
  const parts = meshes.map((m) => ({ m, bvh: buildBvh(m.positions, m.index) }));
  const out = new Map();
  const hits = [], t0 = [];
  for (const D of parts) {
    if (D.m.kind !== 'muscle') continue;
    const p = D.m.positions, n = p.length / 3;
    const stride = Math.max(1, Math.floor(n / samples));
    const counts = new Map();
    let total = 0;
    // Işının çarpabileceği mesh'ler: öbür yandakiler sayılmaz.
    const others = parts.filter((C) => !(D.m.side !== 'C' && C.m.side !== 'C' && C.m.side !== D.m.side));
    for (let v = 0; v < n; v += stride) {
      const x = p[v * 3], y = p[v * 3 + 1], z = p[v * 3 + 2];
      const d = outward(segs, x, y, z);
      if (!d) continue;
      total++;
      hits.length = 0;
      for (const C of others) {
        t0.length = 0;
        rayHitsBvh(C.bvh, [x, y, z], d, reach, t0);
        for (const t of t0) if (t > 1e-5) hits.push([t, C]);
      }
      hits.sort((a, b) => a[0] - b[0]);
      let last = 0;
      const seen = new Set();
      for (const [t, C] of hits) {
        if (t - last > gap) break;
        last = t;
        if (C !== D && C.m.key !== D.m.key) seen.add(C.m.key);
      }
      for (const k of seen) counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    out.set(`${D.m.key}__${D.m.side}`, new Map([...counts].map(([k, c]) => [k, total ? c / total : 0])));
  }
  return out;
}

/**
 * Her kasın (ve zarın) arkasının ne kadarı kas: köşelerinden içe doğru (dışa yönün tersi) ışın atılır; ışın kasın kendi kalınlığını
 * geçtikten sonra `gap` içinde başka bir kasa/zara çarpıyorsa o köşenin ardı kas sayılır. Kemik ve organ mesh'leri listede yok:
 * onlara ya da boşluğa varan ışın "ardı kas değil" sayılır. Sol kasın ışını sağ yandakileri saymaz.
 * @param {{ kind: 'muscle'|'tendon', key: string, side: string, positions: Float32Array, index: ArrayLike<number> }[]} meshes
 * @returns {Map<string, number>} kas anahtarı → pay 0..1 (anahtarın mesh'lerinin ortalaması)
 */
export function coverBacking(meshes, { gap = COVER.gap, reach = COVER.reach, samples = COVER.samples } = {}) {
  const segs = skeletonSegments();
  const parts = meshes.map((m) => ({ m, bvh: buildBvh(m.positions, m.index) }));
  const byKey = new Map();
  const t0 = [];
  for (const C of parts) {
    const p = C.m.positions, n = p.length / 3;
    const stride = Math.max(1, Math.floor(n / samples));
    const others = parts.filter((X) => X.m.key !== C.m.key && !(C.m.side !== 'C' && X.m.side !== 'C' && X.m.side !== C.m.side));
    let total = 0, backed = 0;
    for (let v = 0; v < n; v += stride) {
      const o = [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]];
      const d = outward(segs, o[0], o[1], o[2]);
      if (!d) continue;
      d[0] = -d[0]; d[1] = -d[1]; d[2] = -d[2];
      total++;
      let first = Infinity;
      for (const X of others) {
        t0.length = 0;
        rayHitsBvh(X.bvh, o, d, reach, t0);
        for (const t of t0) if (t > 1e-5 && t < first) first = t;
      }
      // Kasın kendi kalınlığı: ilk başka kasa kadar kendi yüzeyinden son çıkış.
      t0.length = 0;
      rayHitsBvh(C.bvh, o, d, reach, t0);
      let exit = 0;
      for (const t of t0) if (t > 1e-5 && t < first && t > exit) exit = t;
      if (first - exit <= gap) backed++;
    }
    if (!byKey.has(C.m.key)) byKey.set(C.m.key, []);
    byKey.get(C.m.key).push(total ? backed / total : 0);
  }
  return new Map([...byKey].map(([k, v]) => [k, Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100]));
}

/**
 * Sol ve sağın ortalaması; `share`'den küçük paylar atılır, iki basamağa yuvarlanır. `backing` verilirse ardı yeterince kas olmayan
 * (coverBacking < COVER.backing) örtü kasları tabloya girmez.
 * @param {Map<string, Map<string, number>>} shares coverShares çıktısı
 * @param {{ share?: number, backing?: Map<string, number> | null }} [opts]
 * @returns {Record<string, Record<string, number>>} derin kas → (örten kas → pay)
 */
export function coverTable(shares, { share = COVER.share, backing = null } = {}) {
  const byKey = new Map();
  for (const [id, row] of shares) {
    const key = id.replace(/__[LRC]$/, '');
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(row);
  }
  const table = {};
  for (const key of [...byKey.keys()].sort()) {
    const rows = byKey.get(key);
    const covers = [...new Set(rows.flatMap((r) => [...r.keys()]))].sort();
    const row = {};
    for (const c of covers) {
      const s = rows.reduce((a, r) => a + (r.get(c) ?? 0), 0) / rows.length;
      if (s >= share && (!backing || (backing.get(c) ?? 0) >= COVER.backing)) row[c] = Math.round(s * 100) / 100;
    }
    if (Object.keys(row).length) table[key] = row;
  }
  return table;
}

/** Sahne düz karın kasını göbek hizasından üst ve alt diye ikiye böler (split-abs.js): tablo iki parçaya da aynı payı verir. */
const SPLIT = { rectus_abdominis: ['rectus_abdominis_upper', 'rectus_abdominis_lower'] };
export function withSplitAbs(table) {
  const out = {};
  const keys = (k) => SPLIT[k] ?? [k];
  for (const [deep, row] of Object.entries(table)) {
    const r = {};
    for (const [c, s] of Object.entries(row)) for (const k of keys(c)) r[k] = s;
    for (const k of keys(deep)) out[k] = { ...r };
  }
  return out;
}

/**
 * Oynayan harekette saydamlaşacak mesh'ler: çalışan (aktivasyon ≥ deep, dinlenen taraf değil) bir derin kası tabloya göre örten ve
 * kendisi az çalışan (< low ve derin kasın yarısından az) her kas/zar mesh'i, aynı yanda (orta hat kası iki yana da sayılır).
 * Yalnız "Derin kasları göster" açıkken (deep); varsayılan kapalı, oynatma yoksa da boş. Ölçümü olmayan kas (aktivasyon 0)
 * dinleniyor sayılır; ama hareketin ölçümsüz ana kası (profilde timing, dinlenen taraf değil) çalışıyordur: saydamlaşmaz.
 * @param {Record<string, Record<string, number>>} table
 * @param {{ id: string, key: string, side: string }[]} meshes sahnedeki kas ve zar mesh'leri
 * @param {Record<string, number>} activation kas → 0..1
 * @param {Map<string, { kind: string, timing?: boolean }> | null} profile strainProfile çıktısı (mesh kimliği → profil)
 * @param {{ only?: Set<string> | null, deep?: boolean }} [opts] only: yalnız bu derin kaslar sayılır ("Çalışan kaslar" kapalıyken
 *   seçili kas). deep: "Derin kasları göster" anahtarı.
 * @returns {Set<string>} mesh kimlikleri (key__yan)
 */
export function coverFades(table, meshes, activation, profile, { only = null, deep = false } = {}) {
  const out = new Set();
  if (!profile || !deep) return out;
  const act = (k) => activation?.[k] ?? 0;
  const working = [];
  for (const [id, p] of profile) {
    if (p.kind === 'rest') continue;
    const key = id.replace(/__[LRC]$/, '');
    if (act(key) < COVER.deep || !table[key] || (only && !only.has(key))) continue;
    working.push({ key, side: id.slice(-1) });
  }
  if (!working.length) return out;
  for (const { id, key, side } of meshes) {
    if (act(key) >= COVER.low) continue;
    const own = profile.get(id);
    if (own?.timing && own.kind !== 'rest') continue;
    const a = act(key);
    if (working.some((w) => table[w.key][key] && a < act(w.key) / 2 && (side === 'C' || w.side === 'C' || side === w.side))) out.add(id);
  }
  return out;
}
