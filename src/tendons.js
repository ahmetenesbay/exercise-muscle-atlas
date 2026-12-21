// Tendonlar tıklanamaz; ait oldukları kasların hepsi gizlenince onlar da gizlenir (havada kalmasınlar).
export const TENDON_PARENTS = {
  calcaneal_tendon: ['gastrocnemius_medial', 'gastrocnemius_lateral', 'soleus'],
  iliotibial_tract: ['tensor_fasciae_latae', 'gluteus_maximus'],
};

/** @param {string} key tendon @param {Set<string>} hidden gizli kaslar */
export function tendonVisible(key, hidden) {
  const parents = TENDON_PARENTS[key];
  return !parents || !parents.every((k) => hidden.has(k));
}

/** Üzerine gelince çıkan ad: tendon kendi adıyla görünür, kas olmadığı söylenir. */
export const TENDON_LABELS = {
  calcaneal_tendon: 'Achilles Tendon · tendon, not a muscle',
  iliotibial_tract: 'Iliotibial Band (IT band) · connective tissue, not a muscle',
};

/**
 * Işının yakından uzağa çarptıkları → üzerine gelinen ve tıklanan şey. Tendon adıyla görünür ama
 * tıklanınca arkasındaki kas seçilir (tendonun kendi hareket listesi yok). Görünür iskelet ışını durdurur.
 * @param {Array<{ kind: 'muscle'|'tendon'|'bone', key?: string }>} hits
 * @returns {{ hover: { kind: 'muscle'|'tendon', key: string } | null, click: string | null }}
 */
export function pickTarget(hits) {
  let hover = null;
  for (const h of hits) {
    if (h.kind === 'bone') return { hover, click: null };
    if (!hover) hover = { kind: h.kind, key: h.key };
    if (h.kind === 'muscle') return { hover, click: h.key };
  }
  return { hover, click: null };
}
