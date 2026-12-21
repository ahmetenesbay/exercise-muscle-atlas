// Ray and inside/outside tests for tests (joint fossa tests: elbow-fossa, knee-fossa).

/** Möller–Trumbore: all hit distances of the ray (o, d) with the mesh triangles (tris: the triangle's first position in index). */
export function hits(o, d, P, I, tris, out) {
  for (const t of tris) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2];
    const e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
    const px = d.y * e2z - d.z * e2y, py = d.z * e2x - d.x * e2z, pz = d.x * e2y - d.y * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-14) continue;
    const inv = 1 / det, sx = o.x - P[a], sy = o.y - P[a + 1], sz = o.z - P[a + 2];
    const u = (sx * px + sy * py + sz * pz) * inv;
    if (u < 0 || u > 1) continue;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
    const v = (d.x * qx + d.y * qy + d.z * qz) * inv;
    if (v < 0 || u + v > 1) continue;
    const tt = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (tt > 0) out.push(tt);
  }
}

/** Is the point inside the mesh: how many times the ray in +x crosses the surface (odd: inside). */
export function inside(x, y, z, P, I) {
  let n = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    if (Math.max(P[a + 1], P[b + 1], P[c + 1]) < y || Math.min(P[a + 1], P[b + 1], P[c + 1]) > y) continue;
    if (Math.max(P[a + 2], P[b + 2], P[c + 2]) < z || Math.min(P[a + 2], P[b + 2], P[c + 2]) > z) continue;
    const e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
    const det = e1y * e2z - e1z * e2y;
    if (Math.abs(det) < 1e-14) continue;
    const sy = y - P[a + 1], sz = z - P[a + 2], u = (sy * e2z - sz * e2y) / det, v = (e1y * sz - e1z * sy) / det;
    if (u < 0 || v < 0 || u + v > 1) continue;
    if (P[a] + u * (P[b] - P[a]) + v * (P[c] - P[a]) > x) n++;
  }
  return n % 2 === 1;
}

/** Triangles whose vertices are at this distance (by the first vertex). */
export const trisNear = (P, I, E, R) => {
  const t = [];
  for (let k = 0; k < I.length; k += 3) { const a = I[k] * 3; if (Math.hypot(P[a] - E.x, P[a + 1] - E.y, P[a + 2] - E.z) < R) t.push(k); }
  return t;
};
