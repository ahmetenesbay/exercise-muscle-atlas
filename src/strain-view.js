// Kasların rengi: seçim, üzerine gelme ve hareket oynarken kasılma; "Çalışan kaslar" ayarının saklanması.
import * as THREE from 'three';
import { TIMING_RATIO } from './data/timing-ratio.js';
import { activationOf } from './catalog.js';

const KEY = 'exercise-muscle-atlas:working';
const DEEP_KEY = 'exercise-muscle-atlas:deep';

/**
 * Tarayıcı depolamaya erişimi tümden reddedebilir (site verisi engelli, korumalı çerçeve): o zaman
 * `window.localStorage`'ı okumak bile hata fırlatır. Erişilemezse null; ayar açık başlar, kaydedilmez.
 * @param {{ localStorage?: Storage }} win
 */
export function safeStorage(win) {
  try { return win.localStorage ?? null; } catch { return null; }
}

/**
 * Hareket oynarken: kullanılmayan kaslar tek koyu kırmızı; çalışan kas yüküyle orantılı olarak bu kırmızıdan turuncuya döner (%0 = dinlenen
 * kas, %100 = tam turuncu). Ölçümü olmayan ana kas da turuncu, ama yük profili TIMING_LEVEL'e ölçeklenir (en çok orta parlaklık).
 */
export const PLAY_COLORS = { rest: '#5c1712', hot: '#ff8a1c', glow: '#c24800' };
/**
 * Ölçümsüz kasın parlaklığı: büyüklük bilinmiyor (EMG yok), yalnız ne zaman kasıldığı. Yük profili (0..1, en zor an 1) bu sabit orta
 * düzeye ölçeklenir: turuncunun tam parlaklığına çıkmaz.
 */
export const TIMING_LEVEL = 0.6;

/** Hareketin ölçülmüş ana kası: targets listesinde EMG değeri olan ilk kas (yoksa null). */
export function measuredMain(ex) {
  return (ex?.targets ?? []).find((k) => ex.emg?.[k]) ?? null;
}

/** Ölçümsüz kas / ölçülmüş ana kas parlaklık sınırı (data/timing-ratio.js; varsayılan 1). */
export function timingRatio(id) {
  return TIMING_RATIO[id] ?? 1;
}

/**
 * Hareketin ölçümsüz kaslarının tepe düzeyi (kullanıcı, 2026-12-19): ölçülmüş ana kastan parlak görünmesin, en çok onun k katı.
 * Ölçümsüz ve ölçülen kaslar aynı yük profilini paylaşır (strain-profile.js), bu yüzden düzey sınırı her evrede geçerli:
 * ölçümsüz = profil × düzey ≤ k × aktivasyon × profil. Ölçülmüş ana kas yoksa TIMING_LEVEL. Sınır yalnız düşürür.
 * @param {{ targets?: string[], emg?: Record<string, { pct: number }> }} ex katalog kaydı @param {string} id hareket kimliği
 */
export function timingLevel(ex, id) {
  const main = measuredMain(ex);
  if (!main) return TIMING_LEVEL;
  return Math.min(TIMING_LEVEL, timingRatio(id) * activationOf(ex)[main]);
}

/** Kas profilinin parlaklık katı: ölçümsüz kasta hareketin düzeyi (yoksa TIMING_LEVEL), ölçülen kasta 1. */
export function levelOf(prof) {
  return prof?.timing ? prof.level ?? TIMING_LEVEL : 1;
}
const C = Object.fromEntries(Object.entries(PLAY_COLORS).map(([k, v]) => [k, new THREE.Color(v)]));
const SELECTED = new THREE.Color('#35d07f');
const SELECTED_GLOW = new THREE.Color('#0b3a22');
const WHITE = new THREE.Color('#ffffff');
export const HOVER_LIFT = 0.3; // üzerine gelince ton bu oranda beyaza yaklaşır
/** Oynarken çalışan derin kası örten, kendisi dinlenen kasın opaklığı (cover.js): alttaki boyalı kas görünür. */
export const COVER_OPACITY = 0.3;

/** "Çalışan kaslar" ayarı açıksa hareketin bütün kasları, kapalıysa yalnız seçili kas renklenir. */
export function participates(key, { working, selected }) {
  return working || key === selected;
}

/**
 * Bir kasın o anki rengi ve parıltısı.
 * @param {{ playing: boolean, participating: boolean, selected: boolean, hovered: boolean, base: THREE.Color, load: number, timing?: boolean, covering?: boolean }} s
 * load: yük 0..1. Ölçülen kasta aktivasyon × yük profili; ölçümsüz kasta (timing) yalnız yük profili (en zor an 1).
 * timing: hareketin ana kası ama hiçbir çalışma ölçmemiş (sayısı yok): oynarken turuncu, yük profiliyle en çok `level`'e kadar parlar.
 * level: ölçümsüz kasın tepe düzeyi (timingLevel / levelOf; varsayılan TIMING_LEVEL). Ölçülen kası etkilemez.
 * covering: çalışan derin bir kası örtüyor ve kendisi dinleniyor (cover.js): oynarken yarı saydam, derinlik yazmaz. Seçili kas ve
 *   oynatma dışı (kas seçim modu) her zaman katı.
 * @param {{ color: THREE.Color, emissive: THREE.Color, opacity?: number, transparent?: boolean, depthWrite?: boolean }} [out]
 */
export function muscleLook({ playing, participating, selected, hovered, base, load, timing = false, level = TIMING_LEVEL, covering = false }, out = { color: new THREE.Color(), emissive: new THREE.Color() }) {
  const see = playing && covering && !selected;
  out.opacity = see ? COVER_OPACITY : 1;
  out.transparent = see;
  out.depthWrite = !see;
  if (playing) {
    if (participating) {
      // Ölçümsüz kas (timing) da turuncu (kullanıcı, 2026-12-18): büyüklüğü bilinmediği için yük profili hareketin düzeyine
      // (en çok TIMING_LEVEL, ölçülmüş ana kasın k katını geçmez; timingLevel) ölçeklenir, tam turuncuya çıkmaz.
      const l = timing ? load * level : load;
      out.color.copy(C.rest).lerp(C.hot, l);
      out.emissive.setRGB(0, 0, 0).lerp(C.glow, l);
    } else {
      out.color.copy(C.rest);
      out.emissive.setRGB(0, 0, 0);
    }
  } else if (selected) {
    out.color.copy(SELECTED);
    out.emissive.copy(SELECTED_GLOW);
  } else {
    out.color.copy(base);
    if (hovered) out.color.lerp(WHITE, HOVER_LIFT);
    out.emissive.setRGB(0, 0, 0);
  }
  return out;
}

/** @param {Pick<Storage, 'getItem'> | null} storage */
export function loadWorkingSetting(storage) {
  try { return storage.getItem(KEY) !== '0'; } catch { return true; }
}

/** @param {Pick<Storage, 'setItem'> | null} storage */
export function saveWorkingSetting(storage, on) {
  try { storage.setItem(KEY, on ? '1' : '0'); } catch { /* gizli pencere vb.: hatırlanmaz */ }
}

/** "Derin kasları göster" (cover.js): varsayılan kapalı; yalnız açıkça açıldıysa açık. @param {Pick<Storage, 'getItem'> | null} storage */
export function loadDeepSetting(storage) {
  try { return storage.getItem(DEEP_KEY) === '1'; } catch { return false; }
}

/** @param {Pick<Storage, 'setItem'> | null} storage */
export function saveDeepSetting(storage, on) {
  try { storage.setItem(DEEP_KEY, on ? '1' : '0'); } catch { /* hatırlanmaz */ }
}
