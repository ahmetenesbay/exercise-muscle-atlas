// Ortam gölgesi (AO) her kareyi pahalılaştırır: yavaş cihazda kendiliğinden kapanır.
import * as THREE from 'three';

/**
 * AO yolu (EffectComposer) mu, doğrudan çizim mi. Kas seçiliyken diğerleri yarı saydam: AO onların
 * derinliğinden seçili kasa kirli gölge düşürür; o sırada doğrudan çizilir.
 */
export function useComposer({ ao, selected, strain }) {
  return ao && !(selected !== null && !strain);
}

/** Composer'ın çizim hedefi: çoklu örneklemeli (kenarlar tırtıklanmasın), HDR ara tampon. */
export function composerTarget(w, h) {
  return new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
}

/**
 * @param {{budgetMs?: number, windowFrames?: number}} [opts]
 * Pencere ortalaması bütçeyi iki pencere üst üste aşarsa AO kalıcı olarak kapanır (açılıp kapanıp titremesin).
 * 250 ms'den uzun kareler (yükleme, kısılmış arka plan sekmesi) yavaşlık sayılmaz, hiç hesaba katılmaz.
 */
export function createAoGovernor({ budgetMs = 28, windowFrames = 60 } = {}) {
  let sum = 0, count = 0, slowWindows = 0;
  const g = {
    enabled: true,
    /** @param {number} ms son karenin süresi @returns {boolean} AO açık mı */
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
