// The "Exercises" list on the right: all exercises, grouped head to toe by the region of the muscle they work most.
import { REGION_ORDER } from './ui/regions.js';
import { normalizeTr } from './search.js';

/**
 * The exercise's primary muscle: first in the target list (the muscle the exercise is actually done for). The highest EMG
 * muscle is sometimes a helper (a forearm muscle in a curl), so it is used only when there is no target list.
 */
export function mainMuscle(ex) {
  if (ex.targets?.length) return ex.targets[0];
  const emg = Object.entries(ex.emg ?? {});
  return emg.length ? emg.reduce((a, b) => (b[1].pct > a[1].pct ? b : a))[0] : null;
}

/**
 * @param {Record<string, {en: string, tr: string, targets?: string[], emg?: object}>} catalog
 * @param {Record<string, {region: string}>} content muscles.json
 * @param {string} [query] text contained in the English or Turkish name
 * @returns {{region: string, items: {id: string, en: string, tr: string}[]}[]}
 */
export function exerciseGroups(catalog, content, query = '') {
  const q = normalizeTr(query.trim());
  const byRegion = new Map();
  for (const [id, ex] of Object.entries(catalog)) {
    if (q && !normalizeTr(`${ex.en} ${ex.tr}`).includes(q)) continue;
    const region = content[mainMuscle(ex)]?.region ?? 'Other';
    if (!byRegion.has(region)) byRegion.set(region, []);
    byRegion.get(region).push({ id, en: ex.en, tr: ex.tr });
  }
  const rank = (r) => { const i = REGION_ORDER.indexOf(r); return i < 0 ? REGION_ORDER.length : i; };
  return [...byRegion].sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([region, items]) => ({ region, items: items.sort((a, b) => a.en.localeCompare(b.en, 'en')) }));
}
