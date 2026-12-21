// Komşu kaslara farklı ton: kaslar tek bir kırmızı kütle gibi görünmesin.

// Gerçek kas kırmızısının tonları; komşu kaslar açık/koyu farkıyla ayrılır.
export const MUSCLE_SHADES = ['#a8352a', '#7a2320', '#c4503f', '#8f2a30', '#b2442e', '#651d1d', '#cf6250', '#94372a'];

/**
 * Hangi kasların yüzeyi birbirine değiyor, ne kadar uzun bir sınır boyunca?
 * Köşe noktaları `cell` boyutlu ızgaraya (ve yarım hücre kaydırılmış ikinci ızgaraya) dağıtılır;
 * aynı hücreyi paylaşan her kas çifti için ağırlık 1 artar.
 * @param {Array<{key: string, positions: ArrayLike<number>}>} meshes dünya koordinatında (metre)
 * @param {number} cell metre
 * @returns {Map<string, Map<string, number>>} kas → (komşu kas → temas ağırlığı)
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
 * Ağırlıklı açgözlü graf boyama: her kas, aynı tonu taşıyan komşularıyla toplam temas
 * ağırlığı en küçük olan tonu alır. Ton yetmezse yalnızca en kısa sınırlar aynı tonu paylaşır.
 * @param {Map<string, Map<string, number>>} graph contactGraph çıktısı
 * @param {{paletteSize?: number}} [opts]
 * @returns {Map<string, number>} kas → ton indeksi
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
