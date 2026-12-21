// Düz karın kası (rectus abdominis) modelde tek parça. Üst ve alt karın ayrı gösterilir: kas göbek hizasından
// (kasık kemiğinden göğüs kemiği ucuna doğru yolun %40'ı) üçgenleriyle ikiye ayrılır; iki yarı aynı köşeleri paylaşır.

export const UMBILICUS_FRACTION = 0.4;

/**
 * Kesim yüksekliği: kasın sol ve sağ yarısının en alt ve en üst noktası arasında göbek hizası.
 * @param {ArrayLike<number>[]} positionsList
 * @param {(p: ArrayLike<number>, i: number) => number} heightOf p dizisinde i'nci köşenin dünya yüksekliği
 */
export function abdominalCut(positionsList, heightOf) {
  let lo = Infinity, hi = -Infinity;
  for (const p of positionsList) for (let i = 0; i < p.length; i += 3) { const y = heightOf(p, i); lo = Math.min(lo, y); hi = Math.max(hi, y); }
  return lo + UMBILICUS_FRACTION * (hi - lo);
}

/**
 * Üçgenleri ağırlık merkezinin yüksekliğine göre üst ve alt diye ayırır.
 * @param {ArrayLike<number>} index
 * @param {ArrayLike<number>} positions
 * @param {number} cut
 * @param {(x: number, y: number, z: number) => number} height yerel köşe → dünya yüksekliği
 */
export function splitIndexByHeight(index, positions, cut, height) {
  const up = [], low = [];
  for (let t = 0; t < index.length; t += 3) {
    let h = 0;
    for (let c = 0; c < 3; c++) { const v = index[t + c] * 3; h += height(positions[v], positions[v + 1], positions[v + 2]); }
    (h / 3 >= cut ? up : low).push(index[t], index[t + 1], index[t + 2]);
  }
  const T = index.length > 65535 * 3 || positions.length / 3 > 65535 ? Uint32Array : (index.constructor ?? Uint32Array);
  return { upper: T.from(up), lower: T.from(low) };
}

/** Sahnede ikiye ayrılan kaslar: model anahtarı → sitede kullanılan anahtarlar. */
export const SPLIT_KEYS = { rectus_abdominis: ['rectus_abdominis_upper', 'rectus_abdominis_lower'] };

/** Model bildirimindeki kaslar (manifest.muscles) → sitede görünen kas anahtarları, bölünenler açılmış olarak. */
export function siteMuscles(manifestMuscles) {
  return manifestMuscles.flatMap((m) => (SPLIT_KEYS[m.key] ?? [m.key]).map((key) => ({ ...m, key })));
}
