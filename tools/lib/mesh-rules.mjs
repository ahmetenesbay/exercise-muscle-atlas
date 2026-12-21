// Small rules for Z-Anatomy meshes (unit: cm, body's left +x).

/** Tolerance for calling an axis central (cm). */
const MIDLINE_CM = 1;

/**
 * @param {'L'|'R'|'C'} side result of classifyMuscle
 * @param {number} centroidX x of the mesh centre (cm)
 * @returns {'L'|'R'|'C'}
 */
export function resolveSide(side, centroidX) {
  if (side !== 'C') return side;
  if (Math.abs(centroidX) < MIDLINE_CM) return 'C';
  return centroidX > 0 ? 'L' : 'R';
}

const EXCLUDED_BONE_GROUPS = /^(Auditory_ossicles|Laryngeal_cartilages|Nasal_cartilages|Cartilages_of_ear)g$/;

/**
 * Is a mesh a bone of the skeleton that should be shown?
 * Bones are direct children of a group node (name ends in "g"); meshes under a bone are muscle attachment markers.
 */
export function isSkeletonMesh(name, parentName, vertexCount) {
  if (!parentName || !parentName.endsWith('g')) return false;
  if (EXCLUDED_BONE_GROUPS.test(parentName)) return false;
  if (name.endsWith('j') || vertexCount < 100) return false;
  return true;
}

/** @param {string} key @param {'L'|'R'|'C'} side */
export function muscleMeshName(key, side) {
  return `m__${key}__${side}`;
}

/**
 * Swaps the 2nd and 3rd vertex of each triangle in a non-indexed triangle position array (flips face orientation).
 * @param {Float32Array} positions
 */
export function flipTriangleWinding(positions) {
  for (let t = 0; t + 9 <= positions.length; t += 9) {
    for (let c = 0; c < 3; c++) {
      const tmp = positions[t + 3 + c];
      positions[t + 3 + c] = positions[t + 6 + c];
      positions[t + 6 + c] = tmp;
    }
  }
  return positions;
}

/**
 * Removes triangles whose centre meets the condition (non-indexed position array).
 * @param {Float32Array} positions
 * @param {(x: number, y: number, z: number) => boolean} drop
 * @returns {Float32Array}
 */
export function dropTriangles(positions, drop) {
  const keep = [];
  for (let t = 0; t + 9 <= positions.length; t += 9) {
    const x = (positions[t] + positions[t + 3] + positions[t + 6]) / 3;
    const y = (positions[t + 1] + positions[t + 4] + positions[t + 7]) / 3;
    const z = (positions[t + 2] + positions[t + 5] + positions[t + 8]) / 3;
    if (!drop(x, y, z)) for (let i = 0; i < 9; i++) keep.push(positions[t + i]);
  }
  return new Float32Array(keep);
}

/**
 * Splits adductor magnus into its two functional parts (single piece in Z-Anatomy; FBX space, cm).
 * Hamstring (ischiocondylar) part: the posterior strip running from the ischium to the adductor tubercle on the inner side of the knee,
 * plus the narrow tendon above the knee. The rest (fibers from the pubic bone fanning onto the femur) is the
 * adductor part. Measurements from cross-sections: at the back (z < 0), from the inner edge to |x| 7.5 cm (y 81) / 6.6 cm (y 47).
 * @param {Float32Array} positions non-indexed triangles
 * @returns {{ adductor: Float32Array, hamstring: Float32Array }}
 */
export function splitAdductorMagnus(positions) {
  const hamstring = (x, y, z) => {
    const line = 4.6 + ((y - 47) / 34) * 0.9;
    return y < 52 || (Math.abs(x) <= line + 2 && z < 0);
  };
  return {
    adductor: dropTriangles(positions, hamstring),
    hamstring: dropTriangles(positions, (x, y, z) => !hamstring(x, y, z)),
  };
}
