// For tests: walks all vertices of the posed body (muscle, tendon, bone) with their most heavily bound joints.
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
  // The vertex's most heavily bound joint (e.g. to separate hand / forearm vertices).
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
 * All vertices in the pose: cb(x, y, z, mesh, joint) for each vertex.
 * @param {{ pos: object, quat: object }} F fk output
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
