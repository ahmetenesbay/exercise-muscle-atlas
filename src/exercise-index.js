// Sağdaki "Hareketler" listesi: bütün hareketler, en çok çalıştırdıkları kasın bölgesine göre baştan ayağa gruplu.
import { REGION_ORDER } from './ui/regions.js';
import { normalizeTr } from './search.js';

/**
 * Hareketin ana kası: hedef listesinin ilki (hareketin asıl çalıştırmak için yapıldığı kas). EMG'de en yüksek kas
 * bazen yardımcı kastır (curl'de ön kol kası), bu yüzden yalnız hedef listesi yoksa kullanılır.
 */
export function mainMuscle(ex) {
  if (ex.targets?.length) return ex.targets[0];
  const emg = Object.entries(ex.emg ?? {});
  return emg.length ? emg.reduce((a, b) => (b[1].pct > a[1].pct ? b : a))[0] : null;
}

/**
 * @param {Record<string, {en: string, tr: string, targets?: string[], emg?: object}>} catalog
 * @param {Record<string, {region: string}>} content muscles.json
 * @param {string} [query] İngilizce ya da Türkçe adda geçen metin
 * @returns {{region: string, items: {id: string, en: string, tr: string}[]}[]}
 */
export function exerciseGroups(catalog, content, query = '') {
  const q = normalizeTr(query.trim());
  const byRegion = new Map();
  for (const [id, ex] of Object.entries(catalog)) {
    if (q && !normalizeTr(`${ex.en} ${ex.tr}`).includes(q)) continue;
    const region = content[mainMuscle(ex)]?.region ?? 'Diğer';
    if (!byRegion.has(region)) byRegion.set(region, []);
    byRegion.get(region).push({ id, en: ex.en, tr: ex.tr });
  }
  const rank = (r) => { const i = REGION_ORDER.indexOf(r); return i < 0 ? REGION_ORDER.length : i; };
  return [...byRegion].sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([region, items]) => ({ region, items: items.sort((a, b) => a.en.localeCompare(b.en, 'en')) }));
}
