// Exercise catalog: each exercise's name, movement pattern, settings and how hard it works the muscles. Numbers come only
// from published EMG studies (%MVIC, with sources); an exercise without a measurement has no numbers, only target muscles.

export const PATTERN_IDS = [
  'squat', 'hinge', 'lunge', 'split_squat', 'step_up', 'hip_thrust', 'glute_bridge', 'leg_press', 'leg_extension', 'leg_curl',
  'calf_raise', 'hip_abduction', 'hip_adduction', 'horizontal_press', 'incline_press', 'decline_press', 'push_up', 'dip', 'fly',
  'overhead_press', 'lateral_raise', 'front_raise', 'reverse_fly', 'row', 'pulldown', 'pull_up', 'pullover', 'shrug', 'face_pull',
  'curl', 'triceps_extension', 'triceps_pushdown', 'wrist_curl', 'rotation_cuff', 'crunch', 'leg_raise', 'plank', 'side_plank',
  'rotation', 'back_extension', 'carry', 'neck', 'swing', 'jump',
];

export const PARAM_VALUES = {
  stance: ['narrow', 'shoulder', 'wide', 'sumo'],
  grip: ['pronated', 'supinated', 'neutral', 'mixed'],
  load: ['barbell', 'dumbbell', 'kettlebell', 'cable', 'band', 'bodyweight', 'machine', 'plate', 'ez_bar'],
  body: ['standing', 'supine', 'prone', 'seated', 'hanging', 'kneeling', 'side_lying', 'quadruped'],
  incline: 'number',
  unilateral: 'boolean',
  depth: ['partial', 'full'],
  direction: ['up', 'down', 'forward', 'backward', 'lateral'],
};

/** emg: a published EMG measurement exists; none: there is none (only target muscles are known, no number is given). */
const BASES = ['emg', 'none'];

/**
 * @param {Record<string, any>} catalog
 * @param {string[]} muscleKeys
 * @returns {string[]} problems (empty = valid)
 */
export function validateCatalog(catalog, muscleKeys) {
  const known = new Set(muscleKeys);
  const problems = [];
  for (const [id, e] of Object.entries(catalog)) {
    const p = (msg) => problems.push(`${id}: ${msg}`);
    if (!e.en || !e.tr) p('missing en/tr name');
    if (!PATTERN_IDS.includes(e.pattern)) p(`unknown pattern "${e.pattern}"`);
    if (!BASES.includes(e.basis)) p(`unknown basis "${e.basis}"`);
    for (const [k, v] of Object.entries(e.params ?? {})) {
      const allowed = PARAM_VALUES[k];
      if (!allowed) p(`unknown option "${k}"`);
      else if (allowed === 'number' ? typeof v !== 'number' : allowed === 'boolean' ? typeof v !== 'boolean' : !allowed.includes(v)) p(`"${k}": invalid value "${v}"`);
    }
    if ('activation' in e) p('estimated activation left over');
    for (const k of e.targets ?? []) if (!known.has(k)) p(`unknown target muscle "${k}"`);
    const measured = Object.entries(e.emg ?? {});
    if (e.basis === 'emg') {
      if (!measured.length) p('EMG-based but has no measurement');
      for (const s of e.sources ?? []) if (!s.short || !s.cite || !/^https?:\/\//.test(s.url ?? '')) p('incomplete source (short name, citation, link)');
      for (const [k, m] of measured) {
        if (!known.has(k)) p(`unknown muscle "${k}"`);
        else if (typeof m.pct !== 'number' || !(m.pct > 0)) p(`"${k}": invalid %MVIC value (${m.pct})`);
        else if (!e.sources?.[m.src]) p(`"${k}": measurement has no source`);
      }
    } else if (e.basis === 'none' && measured.length) p('marked as unmeasured but has numbers');
    if (!measured.length && !(e.targets ?? []).length) p('no muscles at all');
  }
  return problems;
}

/** Measured activation of the exercise's muscles, 0..1 (%MVIC / 100, at most 1). Empty without measurements: no estimates. */
export function activationOf(e) {
  return Object.fromEntries(Object.entries(e?.emg ?? {}).map(([k, m]) => [k, Math.min(1, Math.round(m.pct * 10) / 1000)]));
}

/**
 * Exercises that work a muscle: first those with a published measurement for it (%MVIC, high to low), then those
 * that target it without a measurement (no number, sorted by name).
 * @returns {Array<{id: string, en: string, tr: string, pct: number|null, sd?: number|null, approx?: boolean, source?: string, what?: string}>}
 */
export function rankExercises(muscleKey, catalog, { min = 20, max = 12 } = {}) {
  const measured = [], unmeasured = [];
  for (const [id, e] of Object.entries(catalog)) {
    const m = e.emg?.[muscleKey];
    if (m) {
      if (m.pct >= min) measured.push({ id, en: e.en, tr: e.tr, pct: m.pct, sd: m.sd ?? null, approx: Boolean(m.approx), source: e.sources[m.src].short, what: m.what });
    } else if (e.targets?.includes(muscleKey)) unmeasured.push({ id, en: e.en, tr: e.tr, pct: null });
  }
  measured.sort((a, b) => b.pct - a.pct || a.en.localeCompare(b.en));
  unmeasured.sort((a, b) => a.en.localeCompare(b.en));
  return [...measured, ...unmeasured].slice(0, max);
}

/**
 * Numbered rows for the panel. The Turkish name is hidden if it equals the English one (ignoring case).
 * @param {Array<{id: string, en: string, tr: string}>} ranked output of rankExercises
 * @returns {Array<{n: number, id: string, en: string, tr: string|null, pct: number|null}>} measurement fields are passed through unchanged
 */
export function exerciseRows(ranked) {
  return ranked.map(({ id, en, tr, ...m }, i) => ({
    n: i + 1,
    id,
    en,
    tr: tr.toLocaleLowerCase('tr') === en.toLocaleLowerCase('tr') ? null : tr,
    ...m,
  }));
}
