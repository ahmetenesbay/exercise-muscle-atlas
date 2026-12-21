// Tendons can't be clicked; when all the muscles they belong to are hidden they are hidden too (so they don't float in mid-air).
export const TENDON_PARENTS = {
  calcaneal_tendon: ['gastrocnemius_medial', 'gastrocnemius_lateral', 'soleus'],
  iliotibial_tract: ['tensor_fasciae_latae', 'gluteus_maximus'],
};

/** @param {string} key tendon @param {Set<string>} hidden hidden muscles */
export function tendonVisible(key, hidden) {
  const parents = TENDON_PARENTS[key];
  return !parents || !parents.every((k) => hidden.has(k));
}

/** Name shown on hover: a tendon appears under its own name and is said not to be a muscle. */
export const TENDON_LABELS = {
  calcaneal_tendon: 'Achilles Tendon · tendon, not a muscle',
  iliotibial_tract: 'Iliotibial Band (IT band) · connective tissue, not a muscle',
};

/**
 * What the ray hits, near to far → the thing hovered and clicked. A tendon shows its name but clicking it selects
 * the muscle behind it (a tendon has no exercise list of its own). The visible skeleton stops the ray.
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
