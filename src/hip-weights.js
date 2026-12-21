// Muscle vertices below the hip belong to the thigh. When the model was built, weights were transferred from the "nearest bone";
// the ischium hangs into the thigh muscles, so the upper part of the hamstrings, adductors and gracilis stayed bound to the pelvis
// down to ~17 cm below the hip joint. When the torso leaned forward (quadruped, deadlift, good morning) that part rotated with
// the torso and stuck out behind the hip.

/** Pelvis weight is kept down to this far below the hip joint (lower end of the ischium) (m). */
export const PELVIS_REACH = 0.07;
/** Below that, pelvis weight blends smoothly into the thigh over this distance (m). */
export const PELVIS_FADE = 0.05;
/** On a mesh of unknown side, midline vertices (pelvic floor) are left alone (|x|, m). */
const MIDLINE = 0.03;

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * Fixes the vertex weights in place.
 * @param {ArrayLike<number>} positions vertices (bind pose, metres), xyz
 * @param {Uint16Array|number[]} skinIndex 4 bone indices per vertex (modified)
 * @param {Float32Array|number[]} skinWeight 4 weights per vertex (modified)
 * @param {(string|null)[]} jointOf bone index → joint name
 * @param {number} hipY height of the hip joint (bind pose)
 * @param {'L'|'R'} [side] side of the mesh (if known, inner thigh vertices near the midline also go to that side)
 * @returns {number} number of changed vertices
 */
export function thighOwnsBelowHip(positions, skinIndex, skinWeight, jointOf, hipY, side) {
  const pelvis = jointOf.indexOf('pelvis');
  const thigh = { L: jointOf.indexOf('thigh_L'), R: jointOf.indexOf('thigh_R') };
  if (pelvis < 0) return 0;
  let changed = 0;
  for (let v = 0; v < positions.length / 3; v++) {
    const x = positions[v * 3], y = positions[v * 3 + 1];
    if (!side && Math.abs(x) < MIDLINE) continue;
    const move = smooth((hipY - y - PELVIS_REACH) / PELVIS_FADE);
    if (move === 0) continue;
    const t = thigh[side ?? (x > 0 ? 'L' : 'R')]; // +x is the body's left
    if (t < 0) continue;
    let pc = -1, tc = -1;
    for (let c = 0; c < 4; c++) {
      if (!skinWeight[v * 4 + c]) continue;
      if (skinIndex[v * 4 + c] === pelvis) pc = c;
      else if (skinIndex[v * 4 + c] === t) tc = c;
    }
    if (pc < 0) continue;
    const shift = skinWeight[v * 4 + pc] * move;
    if (move === 1) {
      // The pelvis slot turns entirely into thigh (added to the thigh slot if there is one).
      if (tc >= 0) { skinWeight[v * 4 + tc] += shift; skinWeight[v * 4 + pc] = 0; }
      else skinIndex[v * 4 + pc] = t;
    } else {
      skinWeight[v * 4 + pc] -= shift;
      if (tc < 0) {
        // Without a thigh slot, write into the lightest (or empty) slot.
        tc = [0, 1, 2, 3].filter((c) => c !== pc).reduce((a, b) => (skinWeight[v * 4 + b] < skinWeight[v * 4 + a] ? b : a));
        const lost = skinWeight[v * 4 + tc];
        skinIndex[v * 4 + tc] = t;
        skinWeight[v * 4 + tc] = 0;
        skinWeight[v * 4 + pc] += lost; // the dropped small weight goes back to the pelvis: the total stays 1
      }
      skinWeight[v * 4 + tc] += shift;
    }
    changed++;
  }
  return changed;
}

const LEG = /^(thigh|shin|foot|toes?)_([LR])$/;

/**
 * Moves weights that a muscle of known side gave to the opposite leg onto its own leg (modifies in place).
 * The inner faces of the two thighs are very close, so the "nearest bone" transfer had partly bound the inner thigh muscles
 * (gracilis, semimembranosus, adductors) to the other thigh: when one knee was raised, the other leg pulled those vertices
 * down and made a bulge under the thigh.
 * @param {Uint16Array|number[]} skinIndex
 * @param {Float32Array|number[]} skinWeight
 * @param {(string|null)[]} jointOf
 * @param {'L'|'R'|undefined} side
 * @returns {number} number of changed vertices
 */
export function ownSideLeg(skinIndex, skinWeight, jointOf, side) {
  if (side !== 'L' && side !== 'R') return 0;
  const other = side === 'L' ? 'R' : 'L';
  /** opposite-leg bone index → its counterpart on the own side */
  const swap = new Map();
  jointOf.forEach((name, i) => {
    const m = name && LEG.exec(name);
    if (!m || m[2] !== other) return;
    const own = jointOf.indexOf(`${m[1]}_${side}`);
    if (own >= 0) swap.set(i, own);
  });
  if (!swap.size) return 0;
  let changed = 0;
  for (let v = 0; v < skinWeight.length / 4; v++) {
    let hit = false;
    for (let c = 0; c < 4; c++) {
      const w = skinWeight[v * 4 + c];
      const own = swap.get(skinIndex[v * 4 + c]);
      if (!w || own === undefined) continue;
      hit = true;
      const oc = [0, 1, 2, 3].find((k) => k !== c && skinWeight[v * 4 + k] && skinIndex[v * 4 + k] === own);
      if (oc === undefined) skinIndex[v * 4 + c] = own;
      else { skinWeight[v * 4 + oc] += w; skinWeight[v * 4 + c] = 0; }
    }
    if (hit) changed++;
  }
  return changed;
}
