// Testler için: pozlanmış vücudun bütün köşelerini (kas, tendon, kemik) en ağır bağlı eklemleriyle birlikte gezer.
import { loadBody, skinMatrices, skin } from './body-model.js';
import { fixMuscleWeights } from '../../skin-weights.js';

let cache = null;
async function body() {
  if (cache) return cache;
  const b = await loadBody();
  const meshes = b.meshes.map((m) => {
    const c = { ...m, skinIndex: m.skinIndex.slice(), skinWeight: m.skinWeight.slice() };
    fixMuscleWeights(c.name, c.positions, c.skinIndex, c.skinWeight, b.jointOf);
    return c;
  });
  // Köşenin en ağır bağlı eklemi (ör. el / ön kol köşelerini ayırmak için).
  const main = meshes.map((m) => {
    const out = new Array(m.positions.length / 3);
    for (let i = 0; i < out.length; i++) {
      let bj = 0, bw = -1;
      for (let c = 0; c < 4; c++) if (m.skinWeight[i * 4 + c] > bw) { bw = m.skinWeight[i * 4 + c]; bj = m.skinIndex[i * 4 + c]; }
      out[i] = b.jointOf[bj];
    }
    return out;
  });
  return (cache = { jointOf: b.jointOf, meshes, main });
}

/**
 * Pozdaki bütün köşeler: her köşe için cb(x, y, z, mesh, eklem).
 * @param {{ pos: object, quat: object }} F fk çıktısı
 * @param {(x: number, y: number, z: number, mesh: { name: string }, joint: string) => void} cb
 */
export async function eachVertex(F, cb) {
  const B = await body();
  const mats = skinMatrices(F, B.jointOf);
  B.meshes.forEach((mesh, mi) => {
    const p = skin(mesh, mats);
    for (let k = 0; k < p.length; k += 3) cb(p[k], p[k + 1], p[k + 2], mesh, B.main[mi][k / 3]);
  });
}
