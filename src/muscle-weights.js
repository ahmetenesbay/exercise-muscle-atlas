// Restricts muscle vertex skin weights to the muscle's own bones (muscle-joints.js table).
// Weight on a disallowed bone is moved to the allowed bone segment nearest to the vertex.

/** If a segment has no end point, it is extended from the joint in this direction (m). */
const TIP = {
  head: [0, 0.2, 0.02],
  fingers_L: [0.004, -0.09, 0.02], fingers_R: [-0.004, -0.09, 0.02],
  foot_L: [0, -0.04, 0.16], foot_R: [0, -0.04, 0.16],
};
/** Joint → joint at the other end of the segment. */
const NEXT = {
  pelvis: 'spine', spine: 'chest', chest: 'neck', neck: 'head',
  clavicle_L: 'upperarm_L', upperarm_L: 'forearm_L', forearm_L: 'hand_L', hand_L: 'fingers_L',
  clavicle_R: 'upperarm_R', upperarm_R: 'forearm_R', forearm_R: 'hand_R', hand_R: 'fingers_R',
  thigh_L: 'shin_L', shin_L: 'foot_L', thigh_R: 'shin_R', shin_R: 'foot_R',
};

/**
 * Shoulder blade points (bind pose, m; measured from the clavicle_L vertices of the skeleton mesh, the right side is the x mirror).
 * The shoulder girdle joint (clavicle_S) rotates the shoulder blade along with the clavicle; but the single clavicle segment did not
 * represent the shoulder blade: the chest (rib) share of rotator cuff and teres major vertices on the blade went to the humerus as
 * "nearest allowed segment", so when the arm rose the muscle's end on the blade flew along with the arm.
 */
const SCAPULA_L = {
  superiorAngle: [0.082, 1.401, -0.09], spineRoot: [0.061, 1.359, -0.112], inferiorAngle: [0.094, 1.245, -0.113],
  acromion: [0.174, 1.403, -0.057],
};
export const SCAPULA = {
  L: SCAPULA_L,
  R: Object.fromEntries(Object.entries(SCAPULA_L).map(([k, [x, y, z]]) => [k, [-x, y, z]])),
};
/**
 * Segments that draw the shoulder blade: medial border (superior angle → root of spine → inferior angle) and spine (root → acromion).
 * No lateral border: triceps long head vertices in the armpit, closer to the humerus, were pulled to it and tore when the arm rose.
 */
const scapulaSegments = (s) => [
  [s.superiorAngle, s.spineRoot], [s.spineRoot, s.inferiorAngle], [s.spineRoot, s.acromion],
];

/**
 * Bone segment of each joint in the bind pose (joint centre to the next joint). The shoulder girdle (clavicle_S) also
 * carries the shoulder blade segments besides the clavicle: a value is a single segment [a, b] or a list of segments.
 * @param {Record<string, number[]>} bindPos
 * @returns {Record<string, [number[], number[]] | [number[], number[]][]>}
 */
export function boneSegments(bindPos) {
  const out = {};
  for (const [j, a] of Object.entries(bindPos)) {
    const b = NEXT[j] ? bindPos[NEXT[j]] : a.map((v, k) => v + (TIP[j]?.[k] ?? 0));
    const side = /^clavicle_([LR])$/.exec(j)?.[1];
    out[j] = side ? [[a, b], ...scapulaSegments(SCAPULA[side])] : [a, b];
  }
  return out;
}

/** Single segment or segment list → segment list. */
const segList = (s) => (typeof s[0][0] === 'number' ? [s] : s);

function segDist2(x, y, z, [a, b]) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const L = dx * dx + dy * dy + dz * dz;
  let t = L ? ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / L : 0;
  t = Math.max(0, Math.min(1, t));
  const px = a[0] + t * dx - x, py = a[1] + t * dy - y, pz = a[2] + t * dz - z;
  return px * px + py * py + pz * pz;
}

/**
 * On a vertex with no allowed share, the forbidden weight is shared among the nearest allowed bone segment and segments at most
 * this much farther, with falloff (m): a hard "nearest" decision gave neighbouring vertices almost equidistant from two bones to different bones.
 */
export const RESTRICT_BLEND = 0.03;
/**
 * If the vertex's allowed share is at least this fraction (of the total), the forbidden share is spread in proportion to the
 * allowed shares: raw weights are given by closeness to bones, so this is like transferring with allowed bones only, and neighbouring
 * vertices get the same ratio. With a smaller allowed share it blends linearly with the nearest-segment rule.
 */
export const RESTRICT_OWN = 0.5;

/**
 * Fixes vertex weights in place: weight on a disallowed joint is spread in proportion to the vertex's allowed shares
 * (RESTRICT_OWN), or, if the allowed share is small, onto the nearest allowed bone segments (RESTRICT_BLEND). The total is unchanged.
 * @param {ArrayLike<number>} positions bind pose, metres
 * @param {Uint16Array|number[]} skinIndex 4 per vertex
 * @param {Float32Array|number[]} skinWeight 4 per vertex
 * @param {(string|null)[]} jointOf bone index → joint name
 * @param {string[]} allowed allowed joint names
 * @param {ReturnType<typeof boneSegments>} segments output of boneSegments
 * @returns {number} number of changed vertices
 */
export function restrictWeights(positions, skinIndex, skinWeight, jointOf, allowed, segments) {
  const okList = [...new Set(allowed.map((j) => jointOf.indexOf(j)).filter((i) => i >= 0))];
  if (!okList.length) return 0;
  const isOk = new Uint8Array(jointOf.length);
  for (const i of okList) isOk[i] = 1;
  const segs = okList.map((i) => segList(segments[jointOf[i]]));
  /** joint index → weight: the vertex's allowed shares + the shared forbidden share */
  const acc = new Float64Array(jointOf.length), dist = new Float64Array(okList.length);
  let changed = 0;
  for (let v = 0; v < skinWeight.length / 4; v++) {
    let bad = 0, own = 0;
    for (let c = 0; c < 4; c++) {
      const w = skinWeight[v * 4 + c];
      if (w) { if (isOk[skinIndex[v * 4 + c]]) own += w; else bad += w; }
    }
    if (!bad) continue;
    changed++;
    for (const i of okList) acc[i] = 0;
    const keep = Math.min(1, own / (own + bad) / RESTRICT_OWN);
    for (let c = 0; c < 4; c++) {
      const w = skinWeight[v * 4 + c], j = skinIndex[v * 4 + c];
      if (w && isOk[j]) acc[j] += w * (1 + (bad * keep) / own);
    }
    if (keep < 1) {
      const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
      let dmin = Infinity;
      for (let k = 0; k < okList.length; k++) {
        let d = Infinity;
        for (const seg of segs[k]) d = Math.min(d, segDist2(x, y, z, seg));
        dist[k] = Math.sqrt(d);
        if (dist[k] < dmin) dmin = dist[k];
      }
      let sum = 0;
      for (let k = 0; k < okList.length; k++) { dist[k] = Math.max(0, 1 - (dist[k] - dmin) / RESTRICT_BLEND); sum += dist[k]; }
      for (let k = 0; k < okList.length; k++) acc[okList[k]] += (bad * (1 - keep) * dist[k]) / sum;
    }
    const all = okList.filter((i) => acc[i] > 1e-6).map((i) => [i, acc[i]]).sort((p, q) => q[1] - p[1]);
    // The lightest shares that don't fit in 4 slots are added to the heaviest.
    while (all.length > 4) { const [, w] = all.pop(); all[0][1] += w; }
    for (let c = 0; c < 4; c++) { skinIndex[v * 4 + c] = all[c]?.[0] ?? 0; skinWeight[v * 4 + c] = all[c]?.[1] ?? 0; }
  }
  return changed;
}

/**
 * Smooths weights over mesh adjacency (in place): each vertex moves towards the mean of its neighbours.
 * The transition from one bone to the other over a joint spreads over part of the muscle instead of a few vertices, so
 * bending the joint doesn't crush and stretch the muscle in a single fold. The 4 heaviest joints per vertex remain.
 * @param {ArrayLike<number>} index triangle vertex indices
 * @param {Uint16Array|number[]} skinIndex
 * @param {Float32Array|number[]} skinWeight
 * @param {number} iterations
 * @param {number} [alpha] fraction moved towards the neighbour mean each step
 */
export function smoothWeights(index, skinIndex, skinWeight, iterations, alpha = 0.5) {
  const n = skinWeight.length / 4;
  if (!iterations || !n) return;
  // Adjacency (CSR).
  const deg = new Uint32Array(n);
  for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) { deg[index[t + k]] += 2; }
  const start = new Uint32Array(n + 1);
  for (let i = 0; i < n; i++) start[i + 1] = start[i] + deg[i];
  const nb = new Uint32Array(start[n]), fill = start.slice(0, n);
  for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = index[t + k], b = index[t + (k + 1) % 3], c = index[t + (k + 2) % 3];
    nb[fill[a]++] = b; nb[fill[a]++] = c;
  }
  // Dense weights: over the joints that occur in this mesh.
  const used = [...new Set(Array.from(skinIndex).filter((_, i) => skinWeight[i] > 0))];
  const col = new Map(used.map((j, c) => [j, c]));
  const J = used.length;
  if (J < 2) return;
  let W = new Float32Array(n * J), next = new Float32Array(n * J);
  for (let v = 0; v < n; v++) for (let c = 0; c < 4; c++) {
    const w = skinWeight[v * 4 + c];
    if (w) W[v * J + col.get(skinIndex[v * 4 + c])] += w;
  }
  for (let it = 0; it < iterations; it++) {
    for (let v = 0; v < n; v++) {
      const s = start[v], e = start[v + 1];
      for (let j = 0; j < J; j++) {
        let acc = 0;
        for (let k = s; k < e; k++) acc += W[nb[k] * J + j];
        const avg = e > s ? acc / (e - s) : W[v * J + j];
        next[v * J + j] = W[v * J + j] + alpha * (avg - W[v * J + j]);
      }
    }
    [W, next] = [next, W];
  }
  for (let v = 0; v < n; v++) {
    const top = used.map((j, c) => [j, W[v * J + c]]).sort((a, b) => b[1] - a[1]).slice(0, 4).filter((x) => x[1] > 1e-4);
    const sum = top.reduce((a, x) => a + x[1], 0) || 1;
    for (let c = 0; c < 4; c++) {
      skinIndex[v * 4 + c] = top[c]?.[0] ?? 0;
      skinWeight[v * 4 + c] = top[c] ? top[c][1] / sum : 0;
    }
  }
}

/** Back-of-neck muscles: their spine-bound shares are spread by height over chest → neck → head bone. true: attaches to the skull. */
export const CERVICAL = { semispinalis: true, splenius: true, trapezius_upper: true, levator_scapulae: false };
const smooth01 = (x) => Math.min(1, Math.max(0, x));

/**
 * When the model was built, most of the back-of-neck muscles' weight (semispinalis 85%, upper trapezius 73%) stayed on the rib cage:
 * when the head tilted forward or back these muscles stayed put and separated from the neck. The vertex's spine share (chest + neck + head)
 * is redistributed by its height in the bind pose: below C7 chest, above it neck, at skull level head.
 * The shoulder girdle (clavicle) share stays as is; the total is unchanged.
 * @param {ArrayLike<number>} positions @param {Uint16Array|number[]} skinIndex @param {Float32Array|number[]} skinWeight
 * @param {(string|null)[]} jointOf @param {{ neck: number, head: number }} Y height of the neck and head joints
 * @param {boolean} skull whether the muscle reaches the skull
 */
export function cervicalWeights(positions, skinIndex, skinWeight, jointOf, Y, skull) {
  const J = { chest: jointOf.indexOf('chest'), neck: jointOf.indexOf('neck'), head: jointOf.indexOf('head') };
  if (J.chest < 0 || J.neck < 0 || (skull && J.head < 0)) return 0;
  const axial = new Set([J.chest, J.neck, J.head]);
  let changed = 0;
  for (let v = 0; v < skinWeight.length / 4; v++) {
    let a = 0;
    for (let c = 0; c < 4; c++) if (skinWeight[v * 4 + c] && axial.has(skinIndex[v * 4 + c])) a += skinWeight[v * 4 + c];
    if (!a) continue;
    const y = positions[v * 3 + 1];
    const toNeck = smooth01((y - (Y.neck - 0.02)) / 0.06);
    const toHead = skull ? smooth01((y - (Y.head - 0.01)) / 0.05) : 0;
    const want = [[J.chest, a * (1 - toNeck)], [J.neck, a * toNeck * (1 - toHead)], [J.head, a * toNeck * toHead]].filter(([, w]) => w > 1e-4);
    const others = [];
    for (let c = 0; c < 4; c++) {
      const w = skinWeight[v * 4 + c];
      if (w && !axial.has(skinIndex[v * 4 + c])) others.push([skinIndex[v * 4 + c], w]);
    }
    const all = [...others, ...want].sort((p, q) => q[1] - p[1]);
    // The lightest shares that don't fit in 4 slots are added to the heaviest.
    while (all.length > 4) { const [, w] = all.pop(); all[0][1] += w; }
    for (let c = 0; c < 4; c++) { skinIndex[v * 4 + c] = all[c]?.[0] ?? 0; skinWeight[v * 4 + c] = all[c]?.[1] ?? 0; }
    changed++;
  }
  return changed;
}

/** Abdominal wall muscles: they bridge ribs and pelvis and bend with the lumbar vertebrae in between. */
export const TRUNK = new Set(['rectus_abdominis', 'rectus_abdominis_upper', 'rectus_abdominis_lower', 'external_oblique', 'internal_oblique', 'transversus_abdominis']);

/**
 * The front and sides of the abdominal wall are far from the lumbar vertebrae: the "nearest bone" transfer had bound waist-level
 * vertices 100% either to the lower rib (chest) or to the pelvis. With two neighbouring vertices rotating one with the chest and one with
 * the pelvis, the belly tore 5-12 cm at navel level in sit-ups, rotation and side bends. The vertex's trunk share (pelvis + spine + chest)
 * is redistributed by height: below the iliac crest pelvis, waist level lumbar vertebrae, from the lower ribs
 * up chest; transitions are smooth (TRUNK_BANDS).
 * Non-trunk shares such as thigh stay as is; the total is unchanged.
 * @param {ArrayLike<number>} positions @param {Uint16Array|number[]} skinIndex @param {Float32Array|number[]} skinWeight
 * @param {(string|null)[]} jointOf @param {{ spine: number, chest: number }} Y height of the lumbar (L5/S1) and chest (T12/L1) joints
 */
/**
 * Transition bands (m), relative to the height of the lumbar (L5/S1) and chest (T12/L1) joints: pelvis → spine, from 1 cm above L5/S1
 * over 4 cm (vertices touching the iliac crest stay on the pelvis); spine → chest, from 10 cm below T12/L1 over 5 cm
 * (at the sides the lowest ribs reach that level; vertices touching them stay on the chest).
 */
export const TRUNK_BANDS = { spine: [0.01, 0.04], chest: [-0.1, 0.05] };
export function trunkWeights(positions, skinIndex, skinWeight, jointOf, Y) {
  const J = { pelvis: jointOf.indexOf('pelvis'), spine: jointOf.indexOf('spine'), chest: jointOf.indexOf('chest') };
  if (J.pelvis < 0 || J.spine < 0 || J.chest < 0) return 0;
  const axial = new Set([J.pelvis, J.spine, J.chest]);
  let changed = 0;
  for (let v = 0; v < skinWeight.length / 4; v++) {
    let a = 0;
    for (let c = 0; c < 4; c++) if (skinWeight[v * 4 + c] && axial.has(skinIndex[v * 4 + c])) a += skinWeight[v * 4 + c];
    if (!a) continue;
    const y = positions[v * 3 + 1];
    const toSpine = smooth01((y - (Y.spine + TRUNK_BANDS.spine[0])) / TRUNK_BANDS.spine[1]);
    const toChest = smooth01((y - (Y.chest + TRUNK_BANDS.chest[0])) / TRUNK_BANDS.chest[1]);
    const want = [[J.pelvis, a * (1 - toSpine)], [J.spine, a * toSpine * (1 - toChest)], [J.chest, a * toSpine * toChest]].filter(([, w]) => w > 1e-4);
    const others = [];
    for (let c = 0; c < 4; c++) {
      const w = skinWeight[v * 4 + c];
      if (w && !axial.has(skinIndex[v * 4 + c])) others.push([skinIndex[v * 4 + c], w]);
    }
    const all = [...others, ...want].sort((p, q) => q[1] - p[1]);
    while (all.length > 4) { const [, w] = all.pop(); all[0][1] += w; }
    for (let c = 0; c < 4; c++) { skinIndex[v * 4 + c] = all[c]?.[0] ?? 0; skinWeight[v * 4 + c] = all[c]?.[1] ?? 0; }
    changed++;
  }
  return changed;
}

/**
 * Inner elbow (2026-12-19 elbow pit). When the model was built, muscle weights were transferred to bone points by inverse square distance within
 * a 6 cm radius (tools/lib/rig.mjs transferWeights). At the elbow the lower end of the humerus and the radius/ulna heads are both in this radius,
 * so the muscles' humerus → forearm transition spread over ±6–8 cm around the joint: forearm share 30% at joint level, 18% 3 cm above (biceps,
 * brachialis, brachioradialis, pronator teres, wrist flexors). But bone is rigid. When the elbow bent, tissue lying in front of the humerus
 * partly rotated with the forearm and slid off the humerus front, and tissue at the top of the forearm lagged behind: a gap opened
 * between muscles in the elbow pit, showing epicondyles and trochlea (at 90°); at 130° the first visible surface sank 2 cm below the straight-elbow muscle cover.
 * On the inner (front) side of the bend the transition is narrowed to the middle of the old one: forearm share g goes 0 → 1 (smoothstep) over [0.5 − k, 0.5 + k]:
 * tissue resting on the humerus stays with the humerus, tissue on the forearm with the forearm, and on the inner side the two press against each other.
 * The back (triceps stretched over the olecranon, anconeus) keeps the wide transition: the outer side stretches when bent, a narrow transition there tears the muscle.
 * At the common flexor origin on the medial epicondyle (FCR, palmaris, FDS, FCU) the narrowing fades out medially: this tendinous sheet is stuck
 * to the epicondyle, and with a narrow transition at 130° it tore off its origin and showed the inside.
 */
export const ELBOW = {
  /** narrowing: the 0.5 ± k range of g is spread to 0 → 1 */
  k: 0.2,
  /** front side: narrowing goes 0 → 1 if the vertex is this far (m) in front of the arm axis (bind pose) */
  front: [-0.005, 0.01],
  /** medial: narrowing goes 1 → 0 if the vertex is this far (m) medial of the elbow centre */
  medial: [0, 0.015],
  /** distance from the elbow centre (m): beyond this nothing is touched (g is already 0 or 1 there) */
  reach: 0.12,
};
const sstep = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

/**
 * Narrows the humerus / forearm shares of a muscle crossing the elbow on the inner side of the bend (in place). Only the two joints'
 * (upperarm_S, forearm_S) own shares change; the total is unchanged. Must be called before the helper (twist) bones are distributed.
 * @param {ArrayLike<number>} positions bind pose, m @param {Uint16Array|number[]} skinIndex @param {Float32Array|number[]} skinWeight
 * @param {(string|null)[]} jointOf @param {'L'|'R'} side
 * @param {Record<string, number[]>} bindPos joint centres (BIND_POS)
 * @returns {number} number of changed vertices
 */
export function elbowWeights(positions, skinIndex, skinWeight, jointOf, side, bindPos) {
  const { k, front, medial, reach } = ELBOW;
  return foldWeights(positions, skinIndex, skinWeight, jointOf.indexOf(`upperarm_${side}`), jointOf.indexOf(`forearm_${side}`),
    [bindPos[`upperarm_${side}`], bindPos[`forearm_${side}`], bindPos[`hand_${side}`]],
    { k, reach, inner: 1, band: front, medial, inward: side === 'R' ? 1 : -1 }); // +x is the body's left: on the right arm medial is +x
}

/**
 * Back of the knee (2026-12-19 knee back). The elbow transfer error also existed at the knee: the thigh → shin transition of muscles crossing the back
 * of the knee (hamstrings, both gastrocnemius heads, plantaris, popliteus, gracilis/sartorius ends) spread over ±4–6 cm around the joint (shin share
 * ~50% at knee level, 20% 2 cm above, 80% 2 cm below). With the knee bent, femur and tibia condyles stuck out 1.2 cm beyond the muscle
 * surface at the back-inner side (90–120°: leg press, hack squat, leg curls, nordic, lunge).
 * Here the inner side of the bend is the back: the transition there is narrowed to the middle of the old one (same k as the elbow). Tissue on the thigh
 * (including the gastrocnemius head origins on the femoral condyles) stays with the femur, tissue on the shin (hamstring insertions) with the shin.
 * The front (quadriceps over the patella) keeps the wide transition: it stretches when bent, a narrow transition tears the muscle there.
 * No fading sideways: the sides of the condyles and the fibula head are outside the back narrowing; no tearing was seen medially/laterally.
 */
export const KNEE = {
  /** narrowing: the 0.5 ± k range of g is spread to 0 → 1 */
  k: 0.2,
  /** back side: narrowing goes 0 → 1 if the vertex is this far (m) behind the leg axis (bind pose) */
  back: [-0.005, 0.01],
  /** distance from the knee centre (m): beyond this nothing is touched (g is already 0 or 1 there) */
  reach: 0.15,
};

/**
 * Narrows the thigh / shin shares of a muscle crossing the knee on the inner (back) side of the bend (in place). Only thigh_S and shin_S shares change;
 * the total is unchanged.
 * @param {ArrayLike<number>} positions bind pose, m @param {Uint16Array|number[]} skinIndex @param {Float32Array|number[]} skinWeight
 * @param {(string|null)[]} jointOf @param {'L'|'R'} side @param {Record<string, number[]>} bindPos joint centres (BIND_POS)
 * @returns {number} number of changed vertices
 */
export function kneeWeights(positions, skinIndex, skinWeight, jointOf, side, bindPos) {
  const { k, back, reach } = KNEE;
  return foldWeights(positions, skinIndex, skinWeight, jointOf.indexOf(`thigh_${side}`), jointOf.indexOf(`shin_${side}`),
    [bindPos[`thigh_${side}`], bindPos[`shin_${side}`], bindPos[`foot_${side}`]], { k, reach, inner: -1, band: back });
}

/**
 * Common rule that narrows upper / lower bone shares on the inner side of a hinge joint's (elbow, knee) bend (in place).
 * @param {number} ju upper bone joint index @param {number} jf lower bone joint index
 * @param {number[][]} pts [upper joint, hinge centre, end of lower bone] (bind pose)
 * @param {{ k: number, reach: number, inner: 1|-1, band: number[], medial?: number[], inward?: number }} o
 *   inner: the inner side of the bend is +z (elbow: front) or −z (knee: back); band: narrowing 0 → 1 over the vertex's distance from the axis to the inner side;
 *   medial/inward: if given, narrowing fades 1 → 0 towards medial (inward·x).
 */
function foldWeights(positions, skinIndex, skinWeight, ju, jf, [S, E, H], o) {
  if (ju < 0 || jf < 0) return 0;
  const { k, reach, inner, band, medial, inward } = o;
  let changed = 0;
  for (let v = 0; v < skinWeight.length / 4; v++) {
    let a = 0, b = 0, ca = -1, cb = -1;
    for (let c = 0; c < 4; c++) {
      const w = skinWeight[v * 4 + c];
      if (!w) continue;
      if (skinIndex[v * 4 + c] === ju) { a += w; ca = c; } else if (skinIndex[v * 4 + c] === jf) { b += w; cb = c; }
    }
    if (!a || !b) continue;
    const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    if (Math.hypot(x - E[0], y - E[1], z - E[2]) > reach) continue;
    // z of the limb axis (upper bone above the centre, lower bone below) at this height; how close the vertex is to the inner side.
    const T = y > E[1] ? S : H, axz = E[2] + ((y - E[1]) / (T[1] - E[1])) * (T[2] - E[2]);
    let f = sstep(((z - axz) * inner - band[0]) / (band[1] - band[0]));
    if (medial) f *= 1 - sstep(((x - E[0]) * inward - medial[0]) / (medial[1] - medial[0]));
    if (!f) continue;
    const g = b / (a + b), g2 = g + f * (sstep((g - (0.5 - k)) / (2 * k)) - g);
    skinWeight[v * 4 + ca] = (a + b) * (1 - g2);
    skinWeight[v * 4 + cb] = (a + b) * g2;
    changed++;
  }
  return changed;
}
