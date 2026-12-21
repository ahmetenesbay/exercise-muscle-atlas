// Top right while an exercise plays: the published EMG values of the working muscles (%MVIC, with source). The number is from the
// paper; it does not change with the exercise phase. For an exercise without measurements the list is empty.

/** At most this many muscles in the list (the selected muscle is added on top). */
export const READOUT_LIMIT = 6;

/**
 * @param {Map<string, import('./strain-profile.js').MuscleProfile> | null} profile mesh id (key__side) → profile
 * @param {{ emg?: Record<string, { pct: number, sd?: number, approx?: boolean, src: number, what: string }>, sources?: { short: string }[] }} ex catalog entry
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

/** Primary working muscles: the first this many of the catalog targets. */
export const MAIN_MOVERS = 6;

/**
 * Primary muscles of the exercise that no study measured ("not measured" in the box, grey on the model).
 * @param {{ targets?: string[], emg?: Record<string, unknown> }} ex
 * @param {(key: string) => string} nameOf
 * @returns {{ key: string, name: string }[]}
 */
export function unmeasuredRows(ex, nameOf, { limit = MAIN_MOVERS } = {}) {
  return (ex?.targets ?? []).slice(0, limit).filter((k) => !ex.emg?.[k]).map((key) => ({ key, name: nameOf(key) }));
}

/** "94.9%", "40%"; a value the authors gave as approximate: "≈55%". */
export function formatPct({ pct, approx = false }) {
  return `${approx ? '≈' : ''}${pct}%`;
}
