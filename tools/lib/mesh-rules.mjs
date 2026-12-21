// Z-Anatomy mesh'leri için küçük kurallar (birim: cm, vücudun solu +x).

/** Ekseni ortadaki kabul aralığı (cm). */
const MIDLINE_CM = 1;

/**
 * @param {'L'|'R'|'C'} side classifyMuscle sonucu
 * @param {number} centroidX mesh merkezinin x'i (cm)
 * @returns {'L'|'R'|'C'}
 */
export function resolveSide(side, centroidX) {
  if (side !== 'C') return side;
  if (Math.abs(centroidX) < MIDLINE_CM) return 'C';
  return centroidX > 0 ? 'L' : 'R';
}

const EXCLUDED_BONE_GROUPS = /^(Auditory_ossicles|Laryngeal_cartilages|Nasal_cartilages|Cartilages_of_ear)g$/;

/**
 * Bir mesh iskeletin gösterilecek bir kemiği mi?
 * Kemikler bir grup düğümünün (adı "g" ile biter) doğrudan çocuğudur; kemik altındaki mesh'ler kas yapışma işaretleridir.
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
 * İndekssiz üçgen konum dizisinde her üçgenin 2. ve 3. köşesini yer değiştirir (yüz yönünü ters çevirir).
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
 * Merkezi koşula uyan üçgenleri atar (indekssiz konum dizisi).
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
 * Adductor magnus'u iki işlevsel kısmına böler (Z-Anatomy'de tek parça; FBX uzayı, cm).
 * Hamstring (iskiyokondiler) kısım: oturak kemiğinden dizin iç yanındaki adductor tüberkülüne inen arka şerit
 * ve diz üstündeki dar tendon. Geri kalanı (kasık kemiğinden gelip uyluk kemiğine yelpaze gibi yapışan lifler)
 * adductor kısmı. Ölçüler kesit ölçümünden: arkada (z < 0), iç kenardan |x| 7,5 cm'ye (y 81) / 6,6 cm'ye (y 47) kadar.
 * @param {Float32Array} positions indekssiz üçgenler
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
