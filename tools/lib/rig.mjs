// Skeleton so the model can be bent at its joints: joints, bone → body part mapping,
// joint centres and weight transfer from bones to muscle vertices.

/** Joints; a joint rotates its own part (e.g. thigh_L = thigh). L = the body's left = +x. */
export const JOINTS = [
  { name: 'pelvis', parent: null },
  { name: 'spine', parent: 'pelvis' },
  { name: 'chest', parent: 'spine' },
  { name: 'neck', parent: 'chest' },
  { name: 'head', parent: 'neck' },
  ...['L', 'R'].flatMap((s) => [
    { name: `clavicle_${s}`, parent: 'chest' },
    { name: `upperarm_${s}`, parent: `clavicle_${s}` },
    { name: `forearm_${s}`, parent: `upperarm_${s}` },
    { name: `hand_${s}`, parent: `forearm_${s}` },
    // Four fingers bend together (gripping a bar, dumbbell, handle); the thumb goes with the hand.
    { name: `fingers_${s}`, parent: `hand_${s}` },
  ]),
  ...['L', 'R'].flatMap((s) => [
    { name: `thigh_${s}`, parent: 'pelvis' },
    { name: `shin_${s}`, parent: `thigh_${s}` },
    { name: `foot_${s}`, parent: `shin_${s}` },
  ]),
];

const sideOf = (name) => (/l$/.test(name) ? 'L' : /r$/.test(name) ? 'R' : null);

/**
 * The joint a Z-Anatomy bone mesh is attached to.
 * @param {string} name mesh name (e.g. "Femurl")
 * @param {string} parent parent group name (e.g. "Bones_of_free_part_of_lower_limbg")
 * @returns {string|null}
 */
export function boneSegment(name, parent) {
  const s = sideOf(name);
  const sided = (base) => (s ? `${base}_${s}` : null);
  switch (parent) {
    case 'Bones_of_free_part_of_lower_limbg':
      return /^Femur/.test(name) ? sided('thigh') : sided('shin');
    case 'Bones_of_footg': case 'Phalanges_of_footg': case 'Metatarsal_bonesg': case 'Tarsal_bonesg':
      return sided('foot');
    case 'Bones_of_free_part_of_upper_limbg':
      if (/^Humerus/.test(name)) return sided('upperarm');
      if (/^(Radius|Ulna)/.test(name)) return sided('forearm');
      if (/phalanx_of_(second|third|fourth|fifth)_finger_of_hand/.test(name)) return sided('fingers');
      return sided('hand');
    case 'Bones_of_pectoral_girdleg':
      return sided('clavicle');
    case 'Bones_of_pelvic_girdleg': case 'Vertebral_columng':
      return 'pelvis';
    case 'Lumbar_vertebraeg':
      return 'spine';
    case 'Thoracic_vertebraeg': case 'True_ribsg': case 'False_ribsg': case 'Floating_ribsg': case 'Costal_cartilagesg': case 'Sternumg':
      return 'chest';
    case 'Cervical_vertebraeg':
      return 'neck';
    case 'Extracranial_bones_of_headg':
      return /^Hyoid/.test(name) ? 'neck' : 'head';
    case 'Bones_of_craniumg': case 'Anterior_teethg': case 'Posterior_teethg':
      return 'head';
    default:
      return null;
  }
}

/** Centroid of the points at the top (top=true) or bottom end along y. medial: the half with smaller |x|. */
function endCentroid(pos, frac, top, medial = false) {
  const n = pos.length / 3;
  const ys = [];
  for (let i = 0; i < n; i++) ys.push(pos[i * 3 + 1]);
  ys.sort((a, b) => a - b);
  const cut = top ? ys[Math.floor((n - 1) * (1 - frac))] : ys[Math.ceil((n - 1) * frac)];
  let pts = [];
  for (let i = 0; i < n; i++) {
    const y = pos[i * 3 + 1];
    if (top ? y >= cut : y <= cut) pts.push(i);
  }
  if (medial && pts.length > 2) {
    const ax = pts.map((i) => Math.abs(pos[i * 3])).sort((a, b) => a - b);
    const med = ax[Math.floor(ax.length / 2)];
    pts = pts.filter((i) => Math.abs(pos[i * 3]) <= med);
  }
  const c = [0, 0, 0];
  for (const i of pts) for (let k = 0; k < 3; k++) c[k] += pos[i * 3 + k];
  return c.map((v) => v / pts.length);
}

function centroid(pos) {
  const c = [0, 0, 0];
  const n = pos.length / 3;
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) c[k] += pos[i * 3 + k];
  return c.map((v) => v / n);
}

/** Centre of the points at the end nearest the midline along x (inner end of the clavicle). */
function medialEnd(pos, frac) {
  const n = pos.length / 3;
  const idx = [...Array(n).keys()].sort((a, b) => Math.abs(pos[a * 3]) - Math.abs(pos[b * 3])).slice(0, Math.max(1, Math.floor(n * frac)));
  const c = [0, 0, 0];
  for (const i of idx) for (let k = 0; k < 3; k++) c[k] += pos[i * 3 + k];
  return c.map((v) => v / idx.length);
}

const mid = (a, b) => a.map((v, i) => (v + b[i]) / 2);

/**
 * Joint centres (metres, in the model's final coordinates).
 * @param {Map<string, Float32Array>} bones bone mesh name → vertex positions
 * @returns {Map<string, number[]>} joint name → [x, y, z]; joints without a bone are omitted
 */
export function jointCenters(bones) {
  const out = new Map();
  const b = (n) => bones.get(n);
  for (const [S, s] of [['L', 'l'], ['R', 'r']]) {
    if (b(`Femur${s}`)) out.set(`thigh_${S}`, endCentroid(b(`Femur${s}`), 0.1, true, true));
    if (b(`Femur${s}`) && b(`Tibia${s}`)) out.set(`shin_${S}`, mid(endCentroid(b(`Femur${s}`), 0.04, false), endCentroid(b(`Tibia${s}`), 0.04, true)));
    if (b(`Talus${s}`)) out.set(`foot_${S}`, centroid(b(`Talus${s}`)));
    if (b(`Humerus${s}`)) out.set(`upperarm_${S}`, endCentroid(b(`Humerus${s}`), 0.1, true, true));
    if (b(`Humerus${s}`) && b(`Ulna${s}`)) out.set(`forearm_${S}`, mid(endCentroid(b(`Humerus${s}`), 0.04, false), endCentroid(b(`Ulna${s}`), 0.04, true)));
    if (b(`Radius${s}`) && b(`Ulna${s}`)) out.set(`hand_${S}`, mid(endCentroid(b(`Radius${s}`), 0.04, false), endCentroid(b(`Ulna${s}`), 0.04, false)));
    if (b(`Clavicle${s}`)) out.set(`clavicle_${S}`, medialEnd(b(`Clavicle${s}`), 0.1));
    // Finger joint: middle of the upper (wrist side) ends of the four proximal phalanges = finger root joints.
    const knuckles = ['second', 'third', 'fourth', 'fifth'].map((f) => b(`Proximal_phalanx_of_${f}_finger_of_hand${s}`)).filter(Boolean);
    if (knuckles.length) {
      const ends = knuckles.map((p) => endCentroid(p, 0.1, true));
      out.set(`fingers_${S}`, [0, 1, 2].map((k) => ends.reduce((a, e) => a + e[k], 0) / ends.length));
    }
  }
  if (out.has('thigh_L') && out.has('thigh_R')) out.set('pelvis', mid(out.get('thigh_L'), out.get('thigh_R')));
  if (b('Vertebra_L5') && b('Sacrum')) out.set('spine', mid(endCentroid(b('Vertebra_L5'), 0.15, false), endCentroid(b('Sacrum'), 0.1, true)));
  if (b('Vertebra_T12') && b('Vertebra_L1')) out.set('chest', mid(endCentroid(b('Vertebra_T12'), 0.15, false), endCentroid(b('Vertebra_L1'), 0.15, true)));
  if (b('Vertebra_C7') && b('Vertebra_T1')) out.set('neck', mid(endCentroid(b('Vertebra_C7'), 0.15, false), endCentroid(b('Vertebra_T1'), 0.15, true)));
  if (b('Atlas_(C1)')) out.set('head', endCentroid(b('Atlas_(C1)'), 0.15, true));
  return out;
}

/** Thins bone points by averaging them on a `cell` grid per joint. */
function decimate(pos, jointOf, cell) {
  const acc = new Map();
  for (let i = 0; i < jointOf.length; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const key = `${jointOf[i]}|${Math.floor(x / cell)}|${Math.floor(y / cell)}|${Math.floor(z / cell)}`;
    let a = acc.get(key);
    if (!a) acc.set(key, (a = [0, 0, 0, 0, jointOf[i]]));
    a[0] += x; a[1] += y; a[2] += z; a[3]++;
  }
  const p = new Float32Array(acc.size * 3), j = new Uint8Array(acc.size);
  let k = 0;
  for (const a of acc.values()) {
    p[k * 3] = a[0] / a[3]; p[k * 3 + 1] = a[1] / a[3]; p[k * 3 + 2] = a[2] / a[3]; j[k] = a[4]; k++;
  }
  return { p, j };
}

/**
 * Transfers weights to muscle vertices from the joints of nearby bone points.
 * @param {Float32Array} positions muscle vertices
 * @param {Float32Array} bonePositions bone vertices
 * @param {Uint8Array} boneJoint joint index of each bone vertex
 * @returns {{joints: Uint8Array, weights: Float32Array}} 4 each per vertex
 */
export function transferWeights(positions, bonePositions, boneJoint, { radius = 0.06, power = 2, maxInfluences = 4, cell = 0.01 } = {}) {
  const { p, j } = decimate(bonePositions, boneJoint, cell);
  const nb = j.length;
  const grid = new Map();
  const ck = (x, y, z) => `${x}|${y}|${z}`;
  for (let i = 0; i < nb; i++) {
    const k = ck(Math.floor(p[i * 3] / radius), Math.floor(p[i * 3 + 1] / radius), Math.floor(p[i * 3 + 2] / radius));
    let list = grid.get(k);
    if (!list) grid.set(k, (list = []));
    list.push(i);
  }
  const n = positions.length / 3;
  const joints = new Uint8Array(n * maxInfluences);
  const weights = new Float32Array(n * maxInfluences);
  const sum = new Map();

  for (let v = 0; v < n; v++) {
    const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    sum.clear();
    for (let r = radius, tries = 0; tries < 4 && sum.size === 0; r *= 2, tries++) {
      const span = Math.ceil(r / radius);
      const cx = Math.floor(x / radius), cy = Math.floor(y / radius), cz = Math.floor(z / radius);
      for (let a = -span; a <= span; a++) for (let b = -span; b <= span; b++) for (let c = -span; c <= span; c++) {
        const list = grid.get(ck(cx + a, cy + b, cz + c));
        if (!list) continue;
        for (const i of list) {
          const dx = p[i * 3] - x, dy = p[i * 3 + 1] - y, dz = p[i * 3 + 2] - z;
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d > r) continue;
          sum.set(j[i], (sum.get(j[i]) ?? 0) + 1 / (d ** power + 1e-6));
        }
      }
    }
    if (sum.size === 0) {
      let best = 0, bd = Infinity;
      for (let i = 0; i < nb; i++) {
        const d = (p[i * 3] - x) ** 2 + (p[i * 3 + 1] - y) ** 2 + (p[i * 3 + 2] - z) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
      sum.set(j[best], 1);
    }
    const top = [...sum.entries()].sort((a, b) => b[1] - a[1]).slice(0, maxInfluences);
    const total = top.reduce((s, e) => s + e[1], 0);
    top.forEach(([jt, w], i) => { joints[v * maxInfluences + i] = jt; weights[v * maxInfluences + i] = w / total; });
  }
  return { joints, weights };
}
