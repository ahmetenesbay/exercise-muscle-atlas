// Türkçe karakter ve büyük-küçük harf farkını yok sayan kas araması.

const MAP = { ı: 'i', i̇: 'i', ş: 's', ğ: 'g', ü: 'u', ö: 'o', ç: 'c', â: 'a', î: 'i', û: 'u' };

/** @param {string} s */
export function normalizeTr(s) {
  return s
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .toLowerCase()
    .replace(/i̇|[ışğüöçâîû]/g, (c) => MAP[c] ?? c)
    .replace(/[\s_()\-.,/]+/g, '');
}

/**
 * @param {string} query
 * @param {Array<{key: string, en?: string, tr: string, latin: string}>} entries
 * @returns {string[]}
 */
export function searchMuscles(query, entries) {
  const q = normalizeTr(query);
  if (!q) return entries.map((e) => e.key);
  return entries.filter((e) => normalizeTr(`${e.en ?? ''} ${e.tr} ${e.latin} ${e.key}`).includes(q)).map((e) => e.key);
}
