// Forearm rotation in the skin (2026-12-18 wrist rotation). In reality pronation is spread along the forearm: the radius turns in place at the elbow,
// its wrist end crosses over the ulna; the hand turns with the radius. In the model the forearm is a single bone and the rotation is at the hand joint: the vertices of the forearm muscles
// at the wrist end (mixed forearm + hand) collapsed onto the axis when the hand turned nearly 180° (candy wrapper), while the forearm did not turn at all
// (user report: the wrist is broken strangely).
// Measure: compared with the same pose with the hand's forearm rotation removed ("untwisted hand pose": same wrist flexion and deviation).
// The decomposition here is the test's own computation (first rotation about the forearm axis, then deviation + flexion at the wrist): independent of production code.
import { describe, it, expect, beforeAll } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose, quat, euler } from '../motion/pose.js';
import { fk, BIND_POS } from '../motion/fk.js';
import { fixMuscleWeights } from '../skin-weights.js';
import { baseJoint } from '../twist-bones.js';
import { loadBody, skinMatrices, skin, edges, volume } from './helpers/body-model.js';

const R2D = 180 / Math.PI;
const AXIS = Object.fromEntries(['L', 'R'].map((s) => [s, new THREE.Vector3(...BIND_POS[`hand_${s}`]).sub(new THREE.Vector3(...BIND_POS[`forearm_${s}`])).normalize()]));
const BASIS = Object.fromEntries(['L', 'R'].map((s) => [s, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), AXIS[s])]));
const _e = new THREE.Euler();

/** Local rotation of the hand (relative to the forearm) → forearm rotation (°, about the unsigned axis) and the wrist remainder (deviation + flexion). */
function split(e, s) {
  const B = BASIS[s], q = B.clone().invert().multiply(quat(e)).multiply(B);
  _e.setFromQuaternion(q, 'YZX');
  const wrist = B.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(_e.x, 0, _e.z, 'YZX'))).multiply(B.clone().invert());
  return { twist: _e.y * R2D, wrist };
}
/** Same pose, the hand bent only at the wrist (zero forearm rotation). */
function untwisted(pose) {
  const joints = { ...pose.joints };
  for (const s of ['L', 'R']) joints[`hand_${s}`] = euler(split(pose.joints[`hand_${s}`], s).wrist);
  return { ...pose, joints };
}
/** Pronation from the bind pose (+ value = supination; same sign left/right). */
const pronation = (pose, s) => { let t = split(pose.joints[`hand_${s}`], s).twist * (s === 'L' ? 1 : -1); if (t > 100) t -= 360; return t; };

const LIMIT = { compress: 0.85, volume: 0.92 };
/**
 * Separate from the edge shortening criterion: pronator teres is the main muscle of pronation, it shortens in pronation and unwraps over the radius. Measurement
 * (barbell_shrug, 180° pronation): 99.3% of volume is preserved, origin–insertion length shortens 3%, the most shortened edges run along the muscle
 * (|cos| with the axis 0.80): not a cross-section collapse. The volume criterion applies to this muscle too.
 */
const SHORTENS = new Set(['pronator_teres']);
const q = (arr, p) => { const a = Float64Array.from(arr).sort(); return a[Math.min(a.length - 1, Math.floor(p * a.length))]; };

let jointOf, fore;
beforeAll(async () => {
  const body = await loadBody();
  jointOf = body.jointOf;
  // Forearm muscles: mean forearm share of their vertices ≥ 30% (with the scene weights).
  fore = body.meshes.filter((m) => m.kind === 'muscle' && (m.side === 'L' || m.side === 'R')).map((m) => {
    const c = { ...m, skinIndex: m.skinIndex.slice(), skinWeight: m.skinWeight.slice() };
    fixMuscleWeights(c.name, c.positions, c.skinIndex, c.skinWeight, jointOf);
    return c;
  }).filter((c) => {
    let w = 0;
    for (let k = 0; k < c.skinWeight.length; k++) if (baseJoint(jointOf[c.skinIndex[k]]) === `forearm_${c.side}`) w += c.skinWeight[k];
    return w / (c.skinWeight.length / 4) >= 0.3;
  }).map((c) => {
    const E = edges(c.index), keep = [];
    for (let k = 0; k < E.length; k += 2) {
      const a = E[k] * 3, b = E[k + 1] * 3, p = c.positions;
      const l0 = Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]);
      if (l0 >= 0.003) keep.push([a, b, l0]);
    }
    // position of the vertex along the forearm (elbow 0, wrist 1).
    const e = BIND_POS[`forearm_${c.side}`], A = AXIS[c.side], L = new THREE.Vector3(...BIND_POS[`hand_${c.side}`]).distanceTo(new THREE.Vector3(...e));
    const t = new Float32Array(c.positions.length / 3);
    for (let v = 0; v < t.length; v++) t[v] = ((c.positions[v * 3] - e[0]) * A.x + (c.positions[v * 3 + 1] - e[1]) * A.y + (c.positions[v * 3 + 2] - e[2]) * A.z) / L;
    return { ...c, E: keep, t, v0: volume(c.positions, c.index) };
  });
}, 120000);

function shape(m, mats) {
  const p = skin(m, mats), r = m.E.map(([a, b, l0]) => Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]) / l0);
  return { compress: q(r, 0.02), volume: volume(p, m.index) / m.v0, p };
}
const motionOf = (id) => PATTERNS[catalog[id].pattern](catalog[id].params, id);

describe('forearm muscles in pronation', () => {
  it('finds the forearm muscles (flexors, extensors, brachioradialis, pronators, supinator)', () => {
    const keys = new Set(fore.map((m) => m.key));
    for (const k of ['brachioradialis', 'flexor_digitorum_superficialis', 'extensor_digitorum', 'flexor_carpi_ulnaris', 'pronator_teres', 'palmaris_longus']) expect(keys.has(k), k).toBe(true);
  });

  it('every catalog phase pronated > 60° keeps the forearm muscles (volume ≥ 92%, shortest edges ≥ 85% of the untwisted hand pose)', () => {
    const bad = [];
    let n = 0;
    for (const id of Object.keys(catalog)) {
      const m = motionOf(id);
      for (let i = 0; i < 8; i++) {
        const pose = samplePose(m.keys, i / 8);
        const sides = ['L', 'R'].filter((s) => Math.abs(pronation(pose, s)) > 60);
        if (!sides.length) continue;
        n++;
        const mats = skinMatrices(fk(pose), jointOf), mats0 = skinMatrices(fk(untwisted(pose)), jointOf);
        for (const c of fore.filter((x) => sides.includes(x.side))) {
          const a = shape(c, mats), b = shape(c, mats0);
          if (a.volume < LIMIT.volume * b.volume) bad.push(`${id} t=${i / 8} ${c.name}: volume ${a.volume.toFixed(2)} < ${(LIMIT.volume * b.volume).toFixed(2)}`);
          if (!SHORTENS.has(c.key) && a.compress < LIMIT.compress * b.compress) bad.push(`${id} t=${i / 8} ${c.name}: compress ${a.compress.toFixed(2)} < ${(LIMIT.compress * b.compress).toFixed(2)}`);
        }
      }
    }
    expect(n, 'pronated phases found').toBeGreaterThan(100);
    expect(bad.slice(0, 40)).toEqual([]);
  }, 300000);

  it('the forearm turns with the hand along its length: mid-forearm muscle turns 35–95% of the hand at t = 0.55–0.8', () => {
    // Phases with strong pronation: deadlift (palms back), pull-up, bench press.
    const cases = [['conventional_deadlift', 0], ['pull_up', 0], ['barbell_bench_press', 0], ['barbell_bent_over_row', 0]];
    for (const [id, t] of cases) {
      const pose = samplePose(motionOf(id).keys, t), pose0 = untwisted(pose);
      const F = fk(pose), mats = skinMatrices(F, jointOf), mats0 = skinMatrices(fk(pose0), jointOf);
      for (const s of ['L', 'R']) {
        const r = pronation(pose, s);
        expect(Math.abs(r), `${id} ${s} strongly pronated`).toBeGreaterThan(120);
        const elbow = F.pos[`forearm_${s}`], axis = F.pos[`hand_${s}`].clone().sub(elbow).normalize();
        for (const key of ['flexor_digitorum_superficialis', 'extensor_digitorum', 'flexor_carpi_ulnaris']) {
          const c = fore.find((x) => x.key === key && x.side === s);
          const p = skin(c, mats), p0 = skin(c, mats0);
          const mid = (arr) => { const o = new THREE.Vector3(); let k = 0; for (let v = 0; v < c.t.length; v++) if (c.t[v] >= 0.55 && c.t[v] <= 0.8) { o.x += arr[v * 3]; o.y += arr[v * 3 + 1]; o.z += arr[v * 3 + 2]; k++; } return o.divideScalar(k).sub(elbow); };
          const a = mid(p), b = mid(p0);
          a.addScaledVector(axis, -a.dot(axis)); b.addScaledVector(axis, -b.dot(axis));
          const turn = Math.abs(Math.atan2(new THREE.Vector3().crossVectors(b, a).dot(axis), b.dot(a)) * R2D);
          const share = turn / Math.abs(r);
          expect(share, `${id} ${s} ${key}: turned ${turn.toFixed(0)}° of ${Math.abs(r).toFixed(0)}°`).toBeGreaterThan(0.35);
          expect(share, `${id} ${s} ${key}`).toBeLessThan(0.95);
        }
      }
    }
  });
});
