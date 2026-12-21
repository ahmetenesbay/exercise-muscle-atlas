// Muscle colours: selection, hover and contraction while an exercise plays; persisting the "Working muscles" setting.
import * as THREE from 'three';
import { TIMING_RATIO } from './data/timing-ratio.js';
import { activationOf } from './catalog.js';

const KEY = 'exercise-muscle-atlas:working';
const DEEP_KEY = 'exercise-muscle-atlas:deep';

/**
 * The browser may refuse storage access entirely (site data blocked, sandboxed frame): then even reading
 * `window.localStorage` throws. null if unavailable; the setting starts on and is not saved.
 * @param {{ localStorage?: Storage }} win
 */
export function safeStorage(win) {
  try { return win.localStorage ?? null; } catch { return null; }
}

/**
 * While an exercise plays: unused muscles are a single dark red; a working muscle turns from this red to orange in proportion to its load (0% = resting
 * muscle, 100% = full orange). An unmeasured primary muscle is orange too, but its load profile is scaled to TIMING_LEVEL (at most medium brightness).
 */
export const PLAY_COLORS = { rest: '#5c1712', hot: '#ff8a1c', glow: '#c24800' };
/**
 * Brightness of an unmeasured muscle: magnitude unknown (no EMG), only when it contracts. The load profile (0..1, hardest moment 1) is scaled to
 * this fixed medium level: it never reaches full orange brightness.
 */
export const TIMING_LEVEL = 0.6;

/** The exercise's measured primary muscle: the first muscle in the targets list with an EMG value (null if none). */
export function measuredMain(ex) {
  return (ex?.targets ?? []).find((k) => ex.emg?.[k]) ?? null;
}

/** Brightness limit of unmeasured vs measured primary muscle (data/timing-ratio.js; default 1). */
export function timingRatio(id) {
  return TIMING_RATIO[id] ?? 1;
}

/**
 * Peak level of the exercise's unmeasured muscles (user feedback, 2026-12-19): not brighter than the measured primary, at most k times it.
 * Unmeasured and measured muscles share the same load profile (strain-profile.js), so the level limit holds in every phase:
 * unmeasured = profile × level ≤ k × activation × profile. TIMING_LEVEL if there is no measured primary. The limit only lowers.
 * @param {{ targets?: string[], emg?: Record<string, { pct: number }> }} ex catalog entry @param {string} id exercise id
 */
export function timingLevel(ex, id) {
  const main = measuredMain(ex);
  if (!main) return TIMING_LEVEL;
  return Math.min(TIMING_LEVEL, timingRatio(id) * activationOf(ex)[main]);
}

/** Brightness factor of a muscle profile: the exercise's level (or TIMING_LEVEL) for unmeasured muscles, 1 for measured ones. */
export function levelOf(prof) {
  return prof?.timing ? prof.level ?? TIMING_LEVEL : 1;
}
const C = Object.fromEntries(Object.entries(PLAY_COLORS).map(([k, v]) => [k, new THREE.Color(v)]));
const SELECTED = new THREE.Color('#35d07f');
const SELECTED_GLOW = new THREE.Color('#0b3a22');
const WHITE = new THREE.Color('#ffffff');
export const HOVER_LIFT = 0.3; // on hover the shade moves this far towards white
/** Opacity of a resting muscle covering a working deep muscle while playing (cover.js): the coloured muscle below shows. */
export const COVER_OPACITY = 0.3;

/** With "Working muscles" on, all muscles of the exercise are coloured; off, only the selected muscle. */
export function participates(key, { working, selected }) {
  return working || key === selected;
}

/**
 * A muscle's current colour and glow.
 * @param {{ playing: boolean, participating: boolean, selected: boolean, hovered: boolean, base: THREE.Color, load: number, timing?: boolean, covering?: boolean }} s
 * load: load 0..1. For a measured muscle activation × load profile; for an unmeasured one (timing) only the load profile (hardest moment 1).
 * timing: the exercise's primary muscle but no study measured it (no number): orange while playing, glows with the load profile up to at most `level`.
 * level: peak level of an unmeasured muscle (timingLevel / levelOf; default TIMING_LEVEL). Does not affect measured muscles.
 * covering: covers a working deep muscle and is itself resting (cover.js): semi-transparent while playing, no depth write. The selected muscle and
 *   outside playback (muscle selection mode) always solid.
 * @param {{ color: THREE.Color, emissive: THREE.Color, opacity?: number, transparent?: boolean, depthWrite?: boolean }} [out]
 */
export function muscleLook({ playing, participating, selected, hovered, base, load, timing = false, level = TIMING_LEVEL, covering = false }, out = { color: new THREE.Color(), emissive: new THREE.Color() }) {
  const see = playing && covering && !selected;
  out.opacity = see ? COVER_OPACITY : 1;
  out.transparent = see;
  out.depthWrite = !see;
  if (playing) {
    if (participating) {
      // Unmeasured muscles (timing) are orange too (user feedback, 2026-12-18): magnitude unknown, so the load profile is scaled to the exercise's level
      // (at most TIMING_LEVEL, not above k times the measured primary; timingLevel) and never reaches full orange.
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
  try { storage.setItem(KEY, on ? '1' : '0'); } catch { /* private window etc.: not remembered */ }
}

/** "Show deep muscles" (cover.js): off by default; on only if explicitly turned on. @param {Pick<Storage, 'getItem'> | null} storage */
export function loadDeepSetting(storage) {
  try { return storage.getItem(DEEP_KEY) === '1'; } catch { return false; }
}

/** @param {Pick<Storage, 'setItem'> | null} storage */
export function saveDeepSetting(storage, on) {
  try { storage.setItem(DEEP_KEY, on ? '1' : '0'); } catch { /* not remembered */ }
}
