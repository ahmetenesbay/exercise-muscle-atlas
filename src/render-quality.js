// Ambient occlusion (AO) makes every frame more expensive: it turns itself off on a slow device.
import * as THREE from 'three';

/**
 * Whether to take the AO path (EffectComposer) or draw directly. With a muscle selected the others are semi-transparent: AO would cast
 * dirty shadows from their depth onto the selected muscle; draw directly then.
 */
export function useComposer({ ao, selected, strain }) {
  return ao && !(selected !== null && !strain);
}

/** The composer's render target: multisampled (no jagged edges), HDR intermediate buffer. */
export function composerTarget(w, h) {
  return new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
}

/**
 * @param {{budgetMs?: number, windowFrames?: number}} [opts]
 * If the window average exceeds the budget two windows in a row, AO turns off permanently (so it doesn't flicker on and off).
 * Frames longer than 250 ms (loading, throttled background tab) don't count as slowness and are not included.
 */
export function createAoGovernor({ budgetMs = 28, windowFrames = 60 } = {}) {
  let sum = 0, count = 0, slowWindows = 0;
  const g = {
    enabled: true,
    /** @param {number} ms duration of the last frame @returns {boolean} whether AO is on */
    sample(ms) {
      if (!g.enabled) return false;
      if (ms > 250) return true;
      sum += ms;
      if (++count >= windowFrames) {
        slowWindows = sum / count > budgetMs ? slowWindows + 1 : 0;
        sum = 0; count = 0;
        if (slowWindows >= 2) g.enabled = false;
      }
      return g.enabled;
    },
  };
  return g;
}
