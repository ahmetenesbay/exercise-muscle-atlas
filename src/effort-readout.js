// Hareket oynarken sağ üstte: çalışan kasların yayımlanmış EMG değeri (%MVIC, kaynağıyla). Sayı makaleden gelir;
// hareketin evresine göre değiştirilmez. Ölçümü olmayan harekette liste boştur.

/** Listede en çok bu kadar kas (seçili kas ayrıca eklenir). */
export const READOUT_LIMIT = 6;

/**
 * @param {Map<string, import('./strain-profile.js').MuscleProfile> | null} profile mesh kimliği (key__yan) → profil
 * @param {{ emg?: Record<string, { pct: number, sd?: number, approx?: boolean, src: number, what: string }>, sources?: { short: string }[] }} ex katalog kaydı
 * @param {(key: string) => string} nameOf
 * @returns {{ key: string, name: string, ids: string[], selected: boolean, pct: number, sd: number|null, approx: boolean, what: string, source: string }[]}
 */
export function readoutRows(profile, ex, nameOf, { limit = READOUT_LIMIT, selected = null } = {}) {
  if (!profile || !ex?.emg) return [];
  const byKey = new Map();
  for (const [id, p] of profile) {
    if (p.kind === 'rest') continue;
    const key = id.replace(/__[LR]$/, '');
    if (!ex.emg[key]) continue;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(id);
  }
  const all = [...byKey].map(([key, ids]) => {
    const m = ex.emg[key];
    return { key, name: nameOf(key), ids: ids.sort(), selected: key === selected, pct: m.pct, sd: m.sd ?? null, approx: Boolean(m.approx), what: m.what, source: ex.sources[m.src].short };
  }).sort((a, b) => b.pct - a.pct || a.key.localeCompare(b.key));
  const rows = all.slice(0, limit);
  const sel = all.find((r) => r.selected);
  if (sel && !rows.includes(sel)) rows.push(sel);
  return rows;
}

/** Ana çalışan kaslar: katalogdaki hedeflerin ilk bu kadarı. */
export const MAIN_MOVERS = 6;

/**
 * Hareketin ana çalışan kaslarından hiçbir çalışmanın ölçmediği kaslar (kutuda "ölçülmedi", modelde gri).
 * @param {{ targets?: string[], emg?: Record<string, unknown> }} ex
 * @param {(key: string) => string} nameOf
 * @returns {{ key: string, name: string }[]}
 */
export function unmeasuredRows(ex, nameOf, { limit = MAIN_MOVERS } = {}) {
  return (ex?.targets ?? []).slice(0, limit).filter((k) => !ex.emg?.[k]).map((key) => ({ key, name: nameOf(key) }));
}

/** Türkçe yüzde: "%94,9", "%40"; yazarların yaklaşık verdiği değer "≈%55". */
export function formatPct({ pct, approx = false }) {
  return `${approx ? '≈' : ''}%${String(pct).replace('.', ',')}`;
}
