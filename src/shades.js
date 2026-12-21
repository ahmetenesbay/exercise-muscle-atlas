// Different shades for neighbouring muscles: so the muscles don't look like one red mass.

// Shades of real muscle red; neighbouring muscles are told apart by light/dark contrast.
export const MUSCLE_SHADES = ['#a8352a', '#7a2320', '#c4503f', '#8f2a30', '#b2442e', '#651d1d', '#cf6250', '#94372a'];

/**
 * Which muscle surfaces touch each other, and along how long a border?
 * Vertices are distributed into a grid of size `cell` (and a second grid shifted by half a cell);
 * for each muscle pair sharing a cell the weight goes up by 1.
 * @param {Array<{key: string, positions: ArrayLike<number>}>} meshes in world coordinates (metres)
 * @param {number} cell metres
 * @returns {Map<string, Map<string, number>>} muscle → (neighbour muscle → contact weight)
 */
export function contactGraph(meshes, cell = 0.01) {
  const graph = new Map();
  for (const m of meshes) if (!graph.has(m.key)) graph.set(m.key, new Map());
  const keys = [...graph.keys()];
  const index = new Map(keys.map((k, i) => [k, i]));

  for (const shift of [0, cell / 2]) {
    /** @type {Map<number, Set<number>>} */
    const cells = new Map();
    for (const m of meshes) {
      const ki = index.get(m.key);
      const p = m.positions;
      for (let i = 0; i + 2 < p.length; i += 3) {
        const ix = Math.floor((p[i] + shift) / cell) + 512;
        const iy = Math.floor((p[i + 1] + shift) / cell) + 512;
        const iz = Math.floor((p[i + 2] + shift) / cell) + 512;
        const c = (ix * 1024 + iy) * 1024 + iz;
        let set = cells.get(c);
        if (!set) cells.set(c, (set = new Set()));
        set.add(ki);
      }
    }
    for (const set of cells.values()) {
      if (set.size < 2) continue;
      const list = [...set];
      for (let a = 0; a < list.length; a++) {
        for (let b = a + 1; b < list.length; b++) {
          const ka = keys[list[a]], kb = keys[list[b]];
          graph.get(ka).set(kb, (graph.get(ka).get(kb) ?? 0) + 1);
          graph.get(kb).set(ka, (graph.get(kb).get(ka) ?? 0) + 1);
        }
      }
    }
  }
  return graph;
}

/**
 * Weighted greedy graph colouring: each muscle takes the shade with the smallest total contact weight
 * with neighbours of that shade. If shades run out, only the shortest borders share a shade.
 * @param {Map<string, Map<string, number>>} graph output of contactGraph
 * @param {{paletteSize?: number}} [opts]
 * @returns {Map<string, number>} muscle → shade index
 */
export function assignShades(graph, { paletteSize = MUSCLE_SHADES.length } = {}) {
  const total = (k) => [...graph.get(k).values()].reduce((a, b) => a + b, 0);
  const order = [...graph.keys()].sort((a, b) => total(b) - total(a) || (a < b ? -1 : 1));
  const shade = new Map();
  for (const key of order) {
    const cost = new Array(paletteSize).fill(0);
    for (const [n, w] of graph.get(key)) if (shade.has(n)) cost[shade.get(n)] += w;
    let best = 0;
    for (let s = 1; s < paletteSize; s++) if (cost[s] < cost[best]) best = s;
    shade.set(key, best);
  }
  return shade;
}
