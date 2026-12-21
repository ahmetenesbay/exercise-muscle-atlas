// Superficial muscles covering a deep muscle. While an exercise plays, a resting muscle (e.g. latissimus) on top of a working
// deep muscle (e.g. erector spinae) is drawn semi-transparent so the coloured muscle below shows. "Covering" is defined from
// inside the body outwards, not by view direction, and is derived once from the model (tools/cover-table.mjs →
// src/data/cover.json); the scene only reads the table.
// Measure (bind pose, metres): rays are cast outwards from the deep muscle's vertices (at most `samples`). "Outwards" = the direction
// from the nearest skeleton axis (joint → child joint segment) to the vertex. The ray leaves the muscle itself and passes through the
// stacked layers; it stops at a gap larger than `gap` (so it does not reach an arm resting beside the body). Every other muscle
// (or sheet, e.g. iliotibial band) the ray passes through covers that vertex. Share = covered vertices / tested vertices. Rays of a
// left muscle ignore muscles on the right (inner thighs, midline). The table is per key: the mean of left and right.
import { buildBvh, rayHitsBvh } from './pick-bvh.js';
import { BIND_POS, PARENT } from './motion/fk.js';

/**
 * share: minimum share to enter the table. deep: minimum activation of the covered muscle (0..1). low: a covering muscle working less than this turns transparent.
 * backing: minimum share of a covering muscle's inner face that has muscle/sheet behind it (coverBacking). Mostly muscle should
 *   show behind a muscle that turns transparent; otherwise skeleton, organs or empty space would appear instead of the working
 *   deep muscle (rectus abdominis in the side plank: the internal oblique is only at its edge, behind it are the abdominal cavity and spine).
 * gap: largest gap between layers along the ray (m). reach: maximum ray length (m). samples: maximum vertices per muscle.
 */
export const COVER = { share: 0.15, deep: 0.3, low: 0.2, backing: 0.5, gap: 0.02, reach: 0.12, samples: 300 };

/** Skeleton axes in the bind pose; end bones (head, fingers, foot) get a short extension. */
function skeletonSegments() {
  const P = (j) => BIND_POS[j];
  const segs = Object.entries(PARENT).map(([j, p]) => [P(p), P(j)]);
  segs.push([P('head'), [P('head')[0], P('head')[1] + 0.15, P('head')[2]]]);
  for (const s of ['L', 'R']) {
    const h = P(`hand_${s}`), f = P(`fingers_${s}`);
    segs.push([f, [2 * f[0] - h[0], 2 * f[1] - h[1], 2 * f[2] - h[2]]]);
    const a = P(`foot_${s}`);
    segs.push([a, [a[0], a[1] - 0.03, a[2] + 0.15]]);
  }
  return segs;
}

/** Outward direction: unit vector to (x, y, z) from the nearest skeleton axis point (null if on the axis). */
function outward(segs, x, y, z) {
  let best = Infinity, bx = 0, by = 0, bz = 0;
  for (const [a, b] of segs) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const L = ux * ux + uy * uy + uz * uz;
    let t = L > 0 ? ((x - a[0]) * ux + (y - a[1]) * uy + (z - a[2]) * uz) / L : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = a[0] + ux * t, qy = a[1] + uy * t, qz = a[2] + uz * t;
    const d = (x - qx) ** 2 + (y - qy) ** 2 + (z - qz) ** 2;
    if (d < best) { best = d; bx = qx; by = qy; bz = qz; }
  }
  const dx = x - bx, dy = y - by, dz = z - bz, n = Math.hypot(dx, dy, dz);
  return n < 1e-4 ? null : [dx / n, dy / n, dz / n];
}

/**
 * @param {{ kind: 'muscle'|'tendon', key: string, side: string, positions: Float32Array, index: ArrayLike<number> }[]} meshes
 *   muscle and sheet meshes, in metres in the bind pose
 * @returns {Map<string, Map<string, number>>} deep muscle mesh (key__side) → (covering muscle key → share 0..1)
 */
export function coverShares(meshes, { gap = COVER.gap, reach = COVER.reach, samples = COVER.samples } = {}) {
  const segs = skeletonSegments();
  const parts = meshes.map((m) => ({ m, bvh: buildBvh(m.positions, m.index) }));
  const out = new Map();
  const hits = [], t0 = [];
  for (const D of parts) {
    if (D.m.kind !== 'muscle') continue;
    const p = D.m.positions, n = p.length / 3;
    const stride = Math.max(1, Math.floor(n / samples));
    const counts = new Map();
    let total = 0;
    // Meshes the ray can hit: those on the other side don't count.
    const others = parts.filter((C) => !(D.m.side !== 'C' && C.m.side !== 'C' && C.m.side !== D.m.side));
    for (let v = 0; v < n; v += stride) {
      const x = p[v * 3], y = p[v * 3 + 1], z = p[v * 3 + 2];
      const d = outward(segs, x, y, z);
      if (!d) continue;
      total++;
      hits.length = 0;
      for (const C of others) {
        t0.length = 0;
        rayHitsBvh(C.bvh, [x, y, z], d, reach, t0);
        for (const t of t0) if (t > 1e-5) hits.push([t, C]);
      }
      hits.sort((a, b) => a[0] - b[0]);
      let last = 0;
      const seen = new Set();
      for (const [t, C] of hits) {
        if (t - last > gap) break;
        last = t;
        if (C !== D && C.m.key !== D.m.key) seen.add(C.m.key);
      }
      for (const k of seen) counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    out.set(`${D.m.key}__${D.m.side}`, new Map([...counts].map(([k, c]) => [k, total ? c / total : 0])));
  }
  return out;
}

/**
 * How much of each muscle's (and sheet's) back is muscle: a ray is cast inwards (opposite of outwards) from its vertices; after the
 * ray has passed the muscle's own thickness, if it hits another muscle/sheet within `gap`, that vertex is backed by muscle. Bone and
 * organ meshes are not in the list: a ray reaching them or empty space counts as "not backed". Left muscle rays ignore the right side.
 * @param {{ kind: 'muscle'|'tendon', key: string, side: string, positions: Float32Array, index: ArrayLike<number> }[]} meshes
 * @returns {Map<string, number>} muscle key → share 0..1 (mean of the key's meshes)
 */
export function coverBacking(meshes, { gap = COVER.gap, reach = COVER.reach, samples = COVER.samples } = {}) {
  const segs = skeletonSegments();
  const parts = meshes.map((m) => ({ m, bvh: buildBvh(m.positions, m.index) }));
  const byKey = new Map();
  const t0 = [];
  for (const C of parts) {
    const p = C.m.positions, n = p.length / 3;
    const stride = Math.max(1, Math.floor(n / samples));
    const others = parts.filter((X) => X.m.key !== C.m.key && !(C.m.side !== 'C' && X.m.side !== 'C' && X.m.side !== C.m.side));
    let total = 0, backed = 0;
    for (let v = 0; v < n; v += stride) {
      const o = [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]];
      const d = outward(segs, o[0], o[1], o[2]);
      if (!d) continue;
      d[0] = -d[0]; d[1] = -d[1]; d[2] = -d[2];
      total++;
      let first = Infinity;
      for (const X of others) {
        t0.length = 0;
        rayHitsBvh(X.bvh, o, d, reach, t0);
        for (const t of t0) if (t > 1e-5 && t < first) first = t;
      }
      // The muscle's own thickness: up to the last exit from its own surface before the first other muscle.
      t0.length = 0;
      rayHitsBvh(C.bvh, o, d, reach, t0);
      let exit = 0;
      for (const t of t0) if (t > 1e-5 && t < first && t > exit) exit = t;
      if (first - exit <= gap) backed++;
    }
    if (!byKey.has(C.m.key)) byKey.set(C.m.key, []);
    byKey.get(C.m.key).push(total ? backed / total : 0);
  }
  return new Map([...byKey].map(([k, v]) => [k, Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100]));
}

/**
 * Mean of left and right; shares below `share` are dropped and rounded to two digits. If `backing` is given, covering muscles
 * without enough muscle behind them (coverBacking < COVER.backing) do not enter the table.
 * @param {Map<string, Map<string, number>>} shares output of coverShares
 * @param {{ share?: number, backing?: Map<string, number> | null }} [opts]
 * @returns {Record<string, Record<string, number>>} deep muscle → (covering muscle → share)
 */
export function coverTable(shares, { share = COVER.share, backing = null } = {}) {
  const byKey = new Map();
  for (const [id, row] of shares) {
    const key = id.replace(/__[LRC]$/, '');
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(row);
  }
  const table = {};
  for (const key of [...byKey.keys()].sort()) {
    const rows = byKey.get(key);
    const covers = [...new Set(rows.flatMap((r) => [...r.keys()]))].sort();
    const row = {};
    for (const c of covers) {
      const s = rows.reduce((a, r) => a + (r.get(c) ?? 0), 0) / rows.length;
      if (s >= share && (!backing || (backing.get(c) ?? 0) >= COVER.backing)) row[c] = Math.round(s * 100) / 100;
    }
    if (Object.keys(row).length) table[key] = row;
  }
  return table;
}

/** The scene splits the rectus abdominis into upper and lower at the navel (split-abs.js): the table gives both parts the same share. */
const SPLIT = { rectus_abdominis: ['rectus_abdominis_upper', 'rectus_abdominis_lower'] };
export function withSplitAbs(table) {
  const out = {};
  const keys = (k) => SPLIT[k] ?? [k];
  for (const [deep, row] of Object.entries(table)) {
    const r = {};
    for (const [c, s] of Object.entries(row)) for (const k of keys(c)) r[k] = s;
    for (const k of keys(deep)) out[k] = { ...r };
  }
  return out;
}

/**
 * Meshes that turn transparent in the playing exercise: every muscle/sheet mesh that, per the table, covers a working deep muscle
 * (activation ≥ deep, not a resting side) and itself works little (< low and less than half of the deep one), on the same side
 * (a midline muscle counts for both). Only with "Show deep muscles" on (deep); off by default, and empty when nothing plays.
 * An unmeasured muscle (activation 0) counts as resting; but the exercise's unmeasured primary muscle (timing in the profile, not a resting side) is working: it does not turn transparent.
 * @param {Record<string, Record<string, number>>} table
 * @param {{ id: string, key: string, side: string }[]} meshes muscle and sheet meshes in the scene
 * @param {Record<string, number>} activation muscle → 0..1
 * @param {Map<string, { kind: string, timing?: boolean }> | null} profile output of strainProfile (mesh id → profile)
 * @param {{ only?: Set<string> | null, deep?: boolean }} [opts] only: only these deep muscles count (the selected muscle when
 *   "Working muscles" is off). deep: the "Show deep muscles" switch.
 * @returns {Set<string>} mesh ids (key__side)
 */
export function coverFades(table, meshes, activation, profile, { only = null, deep = false } = {}) {
  const out = new Set();
  if (!profile || !deep) return out;
  const act = (k) => activation?.[k] ?? 0;
  const working = [];
  for (const [id, p] of profile) {
    if (p.kind === 'rest') continue;
    const key = id.replace(/__[LRC]$/, '');
    if (act(key) < COVER.deep || !table[key] || (only && !only.has(key))) continue;
    working.push({ key, side: id.slice(-1) });
  }
  if (!working.length) return out;
  for (const { id, key, side } of meshes) {
    if (act(key) >= COVER.low) continue;
    const own = profile.get(id);
    if (own?.timing && own.kind !== 'rest') continue;
    const a = act(key);
    if (working.some((w) => table[w.key][key] && a < act(w.key) / 2 && (side === 'C' || w.side === 'C' || side === w.side))) out.add(id);
  }
  return out;
}
