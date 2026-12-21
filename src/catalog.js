// Hareket kataloğu: her hareketin adı, hareket kalıbı, ayarları ve kasları ne kadar çalıştırdığı. Sayılar yalnız
// yayımlanmış EMG çalışmalarından (%MVIC, kaynaklı); ölçümü olmayan harekette sayı yok, yalnız hedef kaslar.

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

/** emg: yayımlanmış EMG ölçümü var; none: yok (yalnız hedef kaslar bilinir, sayı verilmez). */
const BASES = ['emg', 'none'];

/**
 * @param {Record<string, any>} catalog
 * @param {string[]} muscleKeys
 * @returns {string[]} sorunlar (boş = geçerli)
 */
export function validateCatalog(catalog, muscleKeys) {
  const known = new Set(muscleKeys);
  const problems = [];
  for (const [id, e] of Object.entries(catalog)) {
    const p = (msg) => problems.push(`${id}: ${msg}`);
    if (!e.en || !e.tr) p('en/tr adı eksik');
    if (!PATTERN_IDS.includes(e.pattern)) p(`bilinmeyen kalıp "${e.pattern}"`);
    if (!BASES.includes(e.basis)) p(`bilinmeyen dayanak "${e.basis}"`);
    for (const [k, v] of Object.entries(e.params ?? {})) {
      const allowed = PARAM_VALUES[k];
      if (!allowed) p(`bilinmeyen ayar "${k}"`);
      else if (allowed === 'number' ? typeof v !== 'number' : allowed === 'boolean' ? typeof v !== 'boolean' : !allowed.includes(v)) p(`"${k}" için geçersiz değer "${v}"`);
    }
    if ('activation' in e) p('tahmini aktivasyon kaldı');
    for (const k of e.targets ?? []) if (!known.has(k)) p(`bilinmeyen hedef kas "${k}"`);
    const measured = Object.entries(e.emg ?? {});
    if (e.basis === 'emg') {
      if (!measured.length) p('EMG dayanaklı ama ölçüm yok');
      for (const s of e.sources ?? []) if (!s.short || !s.cite || !/^https?:\/\//.test(s.url ?? '')) p('kaynak eksik (kısa ad, künye, bağlantı)');
      for (const [k, m] of measured) {
        if (!known.has(k)) p(`bilinmeyen kas "${k}"`);
        else if (typeof m.pct !== 'number' || !(m.pct > 0)) p(`"${k}" %MVIC değeri geçersiz (${m.pct})`);
        else if (!e.sources?.[m.src]) p(`"${k}" ölçümünün kaynağı yok`);
      }
    } else if (e.basis === 'none' && measured.length) p('ölçüm yok denmiş ama sayı var');
    if (!measured.length && !(e.targets ?? []).length) p('hiç kas yok');
  }
  return problems;
}

/** Hareketin kaslarındaki ölçülmüş aktivasyon, 0..1 (%MVIC / 100, en çok 1). Ölçüm yoksa boş: tahmin yok. */
export function activationOf(e) {
  return Object.fromEntries(Object.entries(e?.emg ?? {}).map(([k, m]) => [k, Math.min(1, Math.round(m.pct * 10) / 1000)]));
}

/**
 * Bir kası çalıştıran hareketler: önce o kas için yayımlanmış ölçümü olanlar (%MVIC büyükten küçüğe), sonra
 * kası hedefleyip ölçümü olmayanlar (sayısız, ada göre).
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
 * Panelde gösterilecek numaralı satırlar. Türkçe ad İngilizceyle aynıysa (büyük/küçük harf farkı hariç) gizlenir.
 * @param {Array<{id: string, en: string, tr: string}>} ranked rankExercises çıktısı
 * @returns {Array<{n: number, id: string, en: string, tr: string|null, pct: number|null}>} ölçüm alanları aynen taşınır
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
