// Fast ray test: puts the triangles in a bounding volume hierarchy (BVH), so that hovering in the bind pose does not
// test 1.6 million triangles one by one on every mouse move.

const LEAF = 8;

/**
 * @param {Float32Array} pos vertex positions (x,y,z ...)
 * @param {ArrayLike<number>|null} index triangle vertex indices (consecutive triples if absent)
 * @returns {{ min: number[], max: number[], nodes: Float32Array, meta: Int32Array, tris: Float32Array }}
 */
export function buildBvh(pos, index) {
  const n = index ? Math.floor(index.length / 3) : Math.floor(pos.length / 9);
  // Triangle vertices in a flat array: [ax ay az bx by bz cx cy cz]
  const tri = new Float32Array(n * 9);
  for (let t = 0; t < n; t++) {
    for (let k = 0; k < 3; k++) {
      const vi = index ? index[t * 3 + k] : t * 3 + k;
      tri[t * 9 + k * 3] = pos[vi * 3];
      tri[t * 9 + k * 3 + 1] = pos[vi * 3 + 1];
      tri[t * 9 + k * 3 + 2] = pos[vi * 3 + 2];
    }
  }
  const cen = new Float32Array(n * 3);
  for (let t = 0; t < n; t++) {
    for (let a = 0; a < 3; a++) cen[t * 3 + a] = (tri[t * 9 + a] + tri[t * 9 + 3 + a] + tri[t * 9 + 6 + a]) / 3;
  }
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;

  // Node: box (6 floats) + meta [left child or -1, start, count]
  const boxes = [];
  const metas = [];
  function bounds(start, count) {
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = start; i < start + count; i++) {
      const o = order[i] * 9;
      for (let k = 0; k < 9; k++) {
        const a = k % 3, v = tri[o + k];
        if (v < b[a]) b[a] = v;
        if (v > b[a + 3]) b[a + 3] = v;
      }
    }
    return b;
  }
  function select(start, end, kth, axis) {
    // Quickselect: put the kth element of order[start..end) in place by centroid.
    let lo = start, hi = end - 1;
    while (lo < hi) {
      const pv = cen[order[(lo + hi) >> 1] * 3 + axis];
      let i = lo, j = hi;
      while (i <= j) {
        while (cen[order[i] * 3 + axis] < pv) i++;
        while (cen[order[j] * 3 + axis] > pv) j--;
        if (i <= j) { const t = order[i]; order[i] = order[j]; order[j] = t; i++; j--; }
      }
      if (kth <= j) hi = j; else if (kth >= i) lo = i; else break;
    }
  }
  function build(start, count) {
    const id = metas.length / 3;
    boxes.push(...bounds(start, count));
    metas.push(-1, start, count);
    if (count <= LEAF) return id;
    const cmin = [Infinity, Infinity, Infinity], cmax = [-Infinity, -Infinity, -Infinity];
    for (let i = start; i < start + count; i++) {
      for (let a = 0; a < 3; a++) { const c = cen[order[i] * 3 + a]; if (c < cmin[a]) cmin[a] = c; if (c > cmax[a]) cmax[a] = c; }
    }
    const ext = [cmax[0] - cmin[0], cmax[1] - cmin[1], cmax[2] - cmin[2]];
    const axis = ext[0] >= ext[1] && ext[0] >= ext[2] ? 0 : ext[1] >= ext[2] ? 1 : 2;
    if (ext[axis] === 0) return id;
    const half = count >> 1;
    select(start, start + count, start + half, axis);
    const l = build(start, half);
    const r = build(start + half, count - half);
    metas[id * 3] = l;
    metas[id * 3 + 1] = r;
    metas[id * 3 + 2] = 0; // inner node
    return id;
  }
  if (n > 0) build(0, n);
  // Reorder the triangles in tree order: leaf [start, start+count) is read directly.
  const tris = new Float32Array(n * 9);
  for (let i = 0; i < n; i++) tris.set(tri.subarray(order[i] * 9, order[i] * 9 + 9), i * 9);
  const nodes = new Float32Array(boxes);
  const all = n > 0 ? [nodes[0], nodes[1], nodes[2], nodes[3], nodes[4], nodes[5]] : [0, 0, 0, 0, 0, 0];
  return { min: all.slice(0, 3), max: all.slice(3), nodes, meta: new Int32Array(metas), tris };
}

/** Ray vs box: entry distance or Infinity. */
function boxHit(nodes, i, ox, oy, oz, ix, iy, iz, best) {
  const b = i * 6;
  let t1 = (nodes[b] - ox) * ix, t2 = (nodes[b + 3] - ox) * ix;
  let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
  t1 = (nodes[b + 1] - oy) * iy; t2 = (nodes[b + 4] - oy) * iy;
  tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
  t1 = (nodes[b + 2] - oz) * iz; t2 = (nodes[b + 5] - oz) * iz;
  tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
  if (tmax < Math.max(tmin, 0) || tmin > best) return Infinity;
  return tmin;
}

/**
 * Nearest positive hit distance (metres if d is a unit vector), otherwise Infinity. Double-sided.
 * @param {ReturnType<typeof buildBvh>} bvh
 * @param {number[]} o @param {number[]} d
 */
export function rayBvh(bvh, o, d) {
  const { nodes, meta, tris } = bvh;
  if (!meta.length) return Infinity;
  const [ox, oy, oz] = o, [dx, dy, dz] = d;
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
  let best = Infinity;
  const stack = [0];
  if (boxHit(nodes, 0, ox, oy, oz, ix, iy, iz, best) === Infinity) return Infinity;
  while (stack.length) {
    const i = stack.pop();
    const m = i * 3;
    if (meta[m] === -1) {
      const start = meta[m + 1], count = meta[m + 2];
      for (let t = start; t < start + count; t++) {
        const p = t * 9;
        const ax = tris[p], ay = tris[p + 1], az = tris[p + 2];
        const e1x = tris[p + 3] - ax, e1y = tris[p + 4] - ay, e1z = tris[p + 5] - az;
        const e2x = tris[p + 6] - ax, e2y = tris[p + 7] - ay, e2z = tris[p + 8] - az;
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (det > -1e-12 && det < 1e-12) continue;
        const inv = 1 / det;
        const sx = ox - ax, sy = oy - ay, sz = oz - az;
        const u = (sx * px + sy * py + sz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const dist = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (dist > 0 && dist < best) best = dist;
      }
      continue;
    }
    const l = meta[m], r = meta[m + 1];
    const tl = boxHit(nodes, l, ox, oy, oz, ix, iy, iz, best);
    const tr = boxHit(nodes, r, ox, oy, oz, ix, iy, iz, best);
    // Open the nearer one first (pushed onto the stack last).
    if (tl <= tr) { if (tr !== Infinity) stack.push(r); if (tl !== Infinity) stack.push(l); }
    else { if (tl !== Infinity) stack.push(l); if (tr !== Infinity) stack.push(r); }
  }
  return best;
}

/**
 * All intersections of the ray closer than `maxT` (distances, unsorted; metres if d is a unit vector). Double-sided. The cover table (cover.js)
 * counts layers along the ray: the nearest hit is not enough.
 * @param {ReturnType<typeof buildBvh>} bvh
 * @param {number[]} o @param {number[]} d @param {number} maxT
 * @param {number[]} [out]
 * @returns {number[]}
 */
export function rayHitsBvh(bvh, o, d, maxT, out = []) {
  const { nodes, meta, tris } = bvh;
  if (!meta.length) return out;
  const [ox, oy, oz] = o, [dx, dy, dz] = d;
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
  if (boxHit(nodes, 0, ox, oy, oz, ix, iy, iz, maxT) === Infinity) return out;
  const stack = [0];
  while (stack.length) {
    const i = stack.pop();
    const m = i * 3;
    if (meta[m] === -1) {
      const start = meta[m + 1], count = meta[m + 2];
      for (let t = start; t < start + count; t++) {
        const p = t * 9;
        const ax = tris[p], ay = tris[p + 1], az = tris[p + 2];
        const e1x = tris[p + 3] - ax, e1y = tris[p + 4] - ay, e1z = tris[p + 5] - az;
        const e2x = tris[p + 6] - ax, e2y = tris[p + 7] - ay, e2z = tris[p + 8] - az;
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (det > -1e-12 && det < 1e-12) continue;
        const inv = 1 / det;
        const sx = ox - ax, sy = oy - ay, sz = oz - az;
        const u = (sx * px + sy * py + sz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const dist = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (dist > 0 && dist < maxT) out.push(dist);
      }
      continue;
    }
    const l = meta[m], r = meta[m + 1];
    if (boxHit(nodes, l, ox, oy, oz, ix, iy, iz, maxT) !== Infinity) stack.push(l);
    if (boxHit(nodes, r, ox, oy, oz, ix, iy, iz, maxT) !== Infinity) stack.push(r);
  }
  return out;
}
