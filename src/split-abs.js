// The rectus abdominis is a single piece in the model. Upper and lower abs are shown separately: the muscle is split in two by its triangles
// at navel level (40% of the way from the pubic bone to the tip of the sternum); the two halves share the same vertices.

export const UMBILICUS_FRACTION = 0.4;

/**
 * Cut height: navel level between the lowest and highest point of the muscle's left and right halves.
 * @param {ArrayLike<number>[]} positionsList
 * @param {(p: ArrayLike<number>, i: number) => number} heightOf world height of the i'th vertex in array p
 */
export function abdominalCut(positionsList, heightOf) {
  let lo = Infinity, hi = -Infinity;
  for (const p of positionsList) for (let i = 0; i < p.length; i += 3) { const y = heightOf(p, i); lo = Math.min(lo, y); hi = Math.max(hi, y); }
  return lo + UMBILICUS_FRACTION * (hi - lo);
}

/**
 * Separates triangles into upper and lower by the height of their centroid.
 * @param {ArrayLike<number>} index
 * @param {ArrayLike<number>} positions
 * @param {number} cut
 * @param {(x: number, y: number, z: number) => number} height local vertex → world height
 */
export function splitIndexByHeight(index, positions, cut, height) {
  const up = [], low = [];
  for (let t = 0; t < index.length; t += 3) {
    let h = 0;
    for (let c = 0; c < 3; c++) { const v = index[t + c] * 3; h += height(positions[v], positions[v + 1], positions[v + 2]); }
    (h / 3 >= cut ? up : low).push(index[t], index[t + 1], index[t + 2]);
  }
  const T = index.length > 65535 * 3 || positions.length / 3 > 65535 ? Uint32Array : (index.constructor ?? Uint32Array);
  return { upper: T.from(up), lower: T.from(low) };
}

/** Muscles split in two in the scene: model key → keys used on the site. */
export const SPLIT_KEYS = { rectus_abdominis: ['rectus_abdominis_upper', 'rectus_abdominis_lower'] };

/** Muscles in the model manifest (manifest.muscles) → muscle keys shown on the site, with split ones expanded. */
export function siteMuscles(manifestMuscles) {
  return manifestMuscles.flatMap((m) => (SPLIT_KEYS[m.key] ?? [m.key]).map((key) => ({ ...m, key })));
}
