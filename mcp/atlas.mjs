// Questions an assistant can ask the atlas. Pure functions over the catalogue; the MCP server only wraps them.
import { readFileSync } from 'node:fs';
import { rankExercises } from '../src/catalog.js';
import { mainMuscle } from '../src/exercise-index.js';
import { normalizeTr, searchMuscles } from '../src/search.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../src/data/${name}`, import.meta.url), 'utf8'));
export const catalog = read('exercises.json');
export const muscles = read('muscles.json');
const SITE = 'https://ahmetenesbay.github.io/exercise-muscle-atlas/';
const entries = Object.entries(muscles).map(([key, m]) => ({ key, ...m }));

export const CAVEAT = 'Values are %MVIC from separate EMG studies that differ in load, participants and electrode placement: small differences between exercises are not meaningful, and EMG does not directly measure force or predict growth.';

const starts = (...prefixes) => Object.keys(muscles).filter((k) => prefixes.some((p) => k.startsWith(p)));
const region = (name) => entries.filter((m) => m.region === name).map((m) => m.key);
/** Gym names that cover several muscles, or that a plain text search would get wrong ("biceps" also matches biceps femoris). */
export const GROUPS = {
  biceps: starts('biceps_brachii'), triceps: starts('triceps_brachii'), forearms: region('Forearm'),
  chest: starts('pectoralis_major'), pecs: starts('pectoralis_major'), shoulders: starts('deltoid'), delts: starts('deltoid'),
  'front delts': ['deltoid_anterior'], 'side delts': ['deltoid_lateral'], 'rear delts': ['deltoid_posterior'],
  'rotator cuff': ['supraspinatus', 'infraspinatus', 'teres_minor', 'subscapularis'],
  back: ['latissimus_dorsi', ...starts('trapezius', 'rhomboid'), 'teres_major'], lats: ['latissimus_dorsi'], traps: starts('trapezius'),
  'lower back': ['iliocostalis', 'longissimus', 'spinalis', 'multifidus'], abs: starts('rectus_abdominis'),
  core: [...starts('rectus_abdominis'), 'external_oblique', 'internal_oblique', 'transversus_abdominis'],
  obliques: ['external_oblique', 'internal_oblique'], glutes: starts('gluteus'),
  quads: ['rectus_femoris', ...starts('vastus')], quadriceps: ['rectus_femoris', ...starts('vastus')],
  hamstrings: ['biceps_femoris_long', 'biceps_femoris_short', 'semitendinosus', 'semimembranosus'],
  adductors: [...starts('adductor_longus', 'adductor_brevis', 'adductor_magnus'), 'gracilis', 'pectineus'],
  'hip flexors': ['psoas_major', 'iliacus', 'rectus_femoris'], calves: [...starts('gastrocnemius'), 'soleus'], neck: region('Neck'),
};
const byNorm = new Map(Object.entries(GROUPS).map(([k, v]) => [normalizeTr(k), v]));

/** Muscle keys for a gym name, an anatomical name (English, Latin or Turkish) or a key. */
export function findMuscles(query) {
  const q = normalizeTr(query);
  if (!q) return [];
  const exact = entries.find((m) => [m.key, m.en, m.latin, m.tr].some((n) => normalizeTr(n) === q));
  if (exact) return [exact.key];
  return byNorm.get(q) ?? byNorm.get(`${q}s`) ?? searchMuscles(query, entries);
}

/** Exercise ids for a name or id; an exact name wins, otherwise every exercise containing all the words. */
export function findExercises(query) {
  const all = Object.entries(catalog), q = normalizeTr(query);
  if (!q) return [];
  const exact = all.find(([id, e]) => [id, e.en, e.tr].some((n) => normalizeTr(n) === q));
  if (exact) return [exact[0]];
  const words = query.split(/[\s_-]+/).map(normalizeTr).filter(Boolean);
  return all.filter(([id, e]) => { const t = normalizeTr(`${id} ${e.en} ${e.tr}`); return words.every((w) => t.includes(w)); }).map(([id]) => id);
}

const nameOf = (key) => muscles[key].en;
const link = (id) => `${SITE}?exercise=${id}`;

export function listMuscles({ query = '' } = {}) {
  const keys = query ? findMuscles(query) : Object.keys(muscles);
  if (!keys.length) throw new Error(`No muscle matches "${query}". Call list_muscles without a query to see all ${entries.length}.`);
  // Descriptions only for a search: the full list stays short.
  return { count: keys.length, muscles: keys.map((key) => { const { en, latin, region: r, function: f, note } = muscles[key]; return { key, name: en, region: r, ...(query && { latin, function: f, note }) }; }) };
}

export function listExercises({ query = '', equipment } = {}) {
  let ids = query ? findExercises(query) : Object.keys(catalog);
  if (equipment) ids = ids.filter((id) => catalog[id].params.load === equipment);
  if (!ids.length) throw new Error('No exercise matches. Call list_exercises without arguments to see the whole catalogue.');
  return { count: ids.length, exercises: ids.map((id) => { const e = catalog[id], m = mainMuscle(e); return { id, name: e.en, equipment: e.params.load ?? null, main_muscle: m && nameOf(m), measured: e.basis === 'emg' }; }) };
}

export function exercisesForMuscle({ muscle, equipment, limit = 10 }) {
  const keys = findMuscles(muscle);
  if (!keys.length) throw new Error(`No muscle matches "${muscle}". Call list_muscles to see the names.`);
  const cat = equipment ? Object.fromEntries(Object.entries(catalog).filter(([, e]) => e.params.load === equipment)) : catalog;
  const found = new Map();
  for (const key of keys) for (const r of rankExercises(key, cat, { min: 0, max: Infinity })) {
    if (!found.has(r.id)) found.set(r.id, { id: r.id, name: r.en, best: -1, measured: [], unmeasured: [], link: link(r.id) });
    const x = found.get(r.id);
    if (r.pct === null) x.unmeasured.push(nameOf(key));
    else {
      x.best = Math.max(x.best, r.pct);
      x.measured.push({ muscle: nameOf(key), pct_mvic: r.pct, ...(r.approx && { approximate: true }), source: r.source });
    }
  }
  const all = [...found.values()].sort((a, b) => b.best - a.best || a.name.localeCompare(b.name));
  const strip = ({ best, unmeasured, ...x }) => x;
  return {
    muscles: keys.map(nameOf),
    measured: all.filter((x) => x.best >= 0).slice(0, limit).map(strip),
    // Exercises that target the muscle but have no published value: no number, so they are never mixed into the ranking.
    targets_without_measurement: all.filter((x) => x.best < 0).slice(0, limit).map(({ id, name }) => ({ id, name })),
    note: CAVEAT,
  };
}

export function exerciseDetails({ exercise }) {
  const ids = findExercises(exercise);
  if (!ids.length) {
    const close = [...new Set(exercise.split(/[\s_-]+/).filter((w) => w.length > 2).flatMap(findExercises))].slice(0, 12).map((id) => catalog[id].en);
    throw new Error(`"${exercise}" is not in the atlas.${close.length ? ` Exercises with a similar name: ${close.join(', ')}.` : ''} Call list_exercises to see all of them.`);
  }
  if (ids.length > 1) return { ambiguous: true, matches: ids.map((id) => ({ id, name: catalog[id].en })) };
  const id = ids[0], e = catalog[id], emg = e.emg ?? {};
  return {
    id, name: e.en, name_tr: e.tr, setup: e.params, link: link(id),
    measured: Object.entries(emg).sort((a, b) => b[1].pct - a[1].pct).map(([k, m]) => ({ muscle: nameOf(k), pct_mvic: m.pct, ...(m.sd != null && { sd: m.sd }), ...(m.approx && { approximate: true }), measured_as: m.what, source: e.sources[m.src].url })),
    targets_without_measurement: (e.targets ?? []).filter((k) => !emg[k]).map(nameOf),
    sources: (e.sources ?? []).map(({ cite, url }) => ({ cite, url })),
    note: e.basis === 'emg' ? CAVEAT : 'No usable published EMG value was found for this exercise, so there are no numbers, only target muscles.',
  };
}
