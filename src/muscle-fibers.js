// Muscle fiber direction and tendon-ness: per vertex, from the muscle's own shape.
// Fibers run towards the muscle's narrow end (usually the attachment): parallel to the axis in a spindle-shaped muscle,
// converging on the narrow end in a fan-shaped one (chest, shoulder). Thin cord-like ends count as tendon.

const BINS = 24;

const smoothstep = (x, a, b) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Muscles whose direction can't be estimated from shape: direction for the left side (model's left is +x); x is mirrored on the right. */
const OVERRIDES = {
  external_oblique: [-0.5, -0.7, 0.5], // down-in-forward ("hands in pockets")
  internal_oblique: [-0.5, 0.7, 0.5], // up-in
  transversus_abdominis: [-1, 0, 0.35], // horizontal, the belt around the belly
};

/** @returns {[number, number, number] | null} */
export function fiberOverride(key, side) {
  const o = OVERRIDES[key];
  if (!o) return null;
  return side === 'R' ? [-o[0], o[1], o[2]] : [o[0], o[1], o[2]];
}

/** Largest eigenvector of the covariance (power iteration). */
function principalAxis(pos, n, c) {
  let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3] - c[0], y = pos[i * 3 + 1] - c[1], z = pos[i * 3 + 2] - c[2];
    xx += x * x; xy += x * y; xz += x * z; yy += y * y; yz += y * z; zz += z * z;
  }
  let a = [0.3, 1, 0.2];
  for (let k = 0; k < 50; k++) {
    const v = [xx * a[0] + xy * a[1] + xz * a[2], xy * a[0] + yy * a[1] + yz * a[2], xz * a[0] + yz * a[1] + zz * a[2]];
    const l = Math.hypot(...v) || 1;
    a = v.map((x) => x / l);
  }
  return a;
}

/**
 * @param {ArrayLike<number>} pos vertex positions (x,y,z,...) in the bind pose
 * @param {{override?: number[] | null}} [opts]
 * @returns {{fiber: Float32Array, tendon: Float32Array}} fiber: unit direction (3/vertex), tendon: 0..1 (1/vertex)
 */
export function fiberAttributes(pos, { override = null } = {}) {
  const n = Math.floor(pos.length / 3);
  const fiber = new Float32Array(n * 3), tendon = new Float32Array(n);
  if (n === 0) return { fiber, tendon };
  const c = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) c[k] += pos[i * 3 + k] / n;
  const a = principalAxis(pos, n, c);

  const t = new Float64Array(n), r = new Float64Array(n);
  let tmin = Infinity, tmax = -Infinity;
  for (let i = 0; i < n; i++) {
    const d = [pos[i * 3] - c[0], pos[i * 3 + 1] - c[1], pos[i * 3 + 2] - c[2]];
    const ti = d[0] * a[0] + d[1] * a[1] + d[2] * a[2];
    t[i] = ti;
    r[i] = Math.hypot(d[0] - a[0] * ti, d[1] - a[1] * ti, d[2] - a[2] * ti);
    if (ti < tmin) tmin = ti;
    if (ti > tmax) tmax = ti;
  }
  const length = tmax - tmin || 1;
  const bin = (ti) => Math.min(BINS - 1, Math.max(0, Math.floor(((ti - tmin) / length) * BINS)));
  const rmaxBin = new Float32Array(BINS);
  const ends = [[0, 0, 0, 0], [0, 0, 0, 0]]; // x, y, z, count
  for (let i = 0; i < n; i++) {
    const b = bin(t[i]);
    if (r[i] > rmaxBin[b]) rmaxBin[b] = r[i];
    const e = b === 0 ? ends[0] : b === BINS - 1 ? ends[1] : null;
    if (e) { e[0] += pos[i * 3]; e[1] += pos[i * 3 + 1]; e[2] += pos[i * 3 + 2]; e[3]++; }
  }
  const rmax = Math.max(...rmaxBin) || 1;

  // Narrow end: fibers converge there. The convergence point is pushed out along the axis so it doesn't stay inside the muscle.
  const narrowIs1 = (rmaxBin[BINS - 1] + rmaxBin[BINS - 2]) < (rmaxBin[0] + rmaxBin[1]);
  const e = ends[narrowIs1 ? 1 : 0], cnt = Math.max(1, e[3]), sign = narrowIs1 ? 1 : -1;
  const target = [0, 1, 2].map((k) => e[k] / cnt + a[k] * sign * length * 0.25);
  const fixed = override ? (() => { const l = Math.hypot(...override) || 1; return override.map((x) => x / l); })() : null;

  for (let i = 0; i < n; i++) {
    let d;
    if (fixed) d = fixed;
    else {
      d = [target[0] - pos[i * 3], target[1] - pos[i * 3 + 1], target[2] - pos[i * 3 + 2]];
      const l = Math.hypot(...d) || 1;
      d = d.map((x) => x / l);
    }
    fiber[i * 3] = d[0]; fiber[i * 3 + 1] = d[1]; fiber[i * 3 + 2] = d[2];
    const u = (t[i] - tmin) / length;
    const nearEnd = 1 - smoothstep(Math.min(u, 1 - u), 0.12, 0.3);
    const thin = 1 - smoothstep(rmaxBin[bin(t[i])] / rmax, 0.18, 0.4);
    tendon[i] = nearEnd * thin;
  }
  return { fiber, tendon };
}
