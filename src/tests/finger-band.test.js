// Finger band (band_finger_extension, user report 2026-12-19: the bands look very odd): the band was a stiff round ring floating past the
// fingertips; it did not wrap the fingers, its axis was not along the fingers and its size did not change between phases. In reality a single loop
// wraps the middle–distal joints of the fingers and stretches as they open. Also the torso was lying on the thighs (46° from vertical).
// Measurements come from the posed vertices of the model's finger muscles / bones (those whose heaviest joint is fingers_X).
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { createProp, placeProp } from '../motion/props.js';
import { eachVertex } from './helpers/body-verts.js';

const id = 'band_finger_extension';
const m = PATTERNS[catalog[id].pattern](catalog[id].params, id);
const J = (F) => ({ pos: (j, out) => out.copy(F.pos[j]), quat: (j, out) => out.copy(F.quat[j]) });
const PHASES = [0, 0.125, 0.25, 0.375, 0.5];
/** Tube radius of the band (m). */
const BAND_R = 0.004;

/** At one phase: finger vertices (world) and the band centreline of both hands (world). */
async function frame(t) {
  const F = fk(samplePose(m.keys, t));
  const fingers = { L: [], R: [] };
  await eachVertex(F, (x, y, z, mesh, j) => {
    if (j === 'fingers_L' || j === 'fingers_R') fingers[j.slice(-1)].push(new THREE.Vector3(x, y, z));
  });
  const spec = m.props.find((p) => p.type === 'finger_band');
  const obj = spec ? createProp(spec) : null;
  const band = {};
  if (obj) {
    placeProp(obj, J(F));
    obj.updateMatrixWorld(true);
    for (const s of ['L', 'R']) {
      const ring = obj.getObjectByName(`ring_${s}`);
      band[s] = (ring.userData.path ?? []).map((p) => p.clone().applyMatrix4(ring.matrixWorld));
    }
  }
  return { F, fingers, band };
}
const centreOf = (P) => P.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / P.length);
/** Normal of the plane of a closed curve. */
function normalOf(P) {
  const c = centreOf(P), n = new THREE.Vector3();
  P.forEach((p, i) => n.add(new THREE.Vector3().crossVectors(p.clone().sub(c), P[(i + 1) % P.length].clone().sub(c))));
  return n.normalize();
}
const perimeter = (P) => P.reduce((a, p, i) => a + p.distanceTo(P[(i + 1) % P.length]), 0);
/**
 * Direction of the fingers at band level: finger vertices are split in the finger joint's frame into 4 slices along the thumb axis (4 fingers);
 * for each slice the finger tangent from the centroids of the sections 1 cm behind and 1 cm beyond band level; then averaged.
 */
function fingerDir(F, s, P, at) {
  const q = F.quat[`fingers_${s}`], inv = q.clone().invert(), O = F.pos[`fingers_${s}`];
  const L = P.map((p) => p.clone().sub(O).applyQuaternion(inv));
  const y0 = at.clone().sub(O).applyQuaternion(inv).y;
  const xs = L.map((p) => p.x), x0 = Math.min(...xs), x1 = Math.max(...xs);
  const d = new THREE.Vector3();
  for (let b = 0; b < 4; b++) {
    const W = L.filter((p) => p.x >= x0 + ((x1 - x0) * b) / 4 && p.x <= x0 + ((x1 - x0) * (b + 1)) / 4);
    const slab = (y) => { const S = W.filter((p) => Math.abs(p.y - y) < 0.003); return S.length ? centreOf(S) : null; };
    const a = slab(y0 + 0.01), c = slab(y0 - 0.01);
    if (a && c) d.add(c.sub(a).normalize());
  }
  return d.normalize().applyQuaternion(q);
}
const nearest = (p, P) => Math.sqrt(P.reduce((a, q) => Math.min(a, p.distanceToSquared(q)), Infinity));

describe('band finger extension: one rubber band round the fingers, stretched as they open', async () => {
  const frames = [];
  for (const t of PHASES) frames.push(await frame(t));

  it('the band sits round the middle of the fingers, at least 1 cm in from the fingertips', () => {
    for (const [i, { F, fingers, band }] of frames.entries()) for (const s of ['L', 'R']) {
      expect(band[s].length, `${s}: band path`).toBeGreaterThan(8);
      const c = centreOf(band[s]), dir = fingerDir(F, s, fingers[s], c);
      // Section: finger vertices within ±3 mm of the band plane; the band's centre is in the middle of the section.
      const n = normalOf(band[s]);
      const cut = fingers[s].filter((p) => Math.abs(p.clone().sub(c).dot(n)) < 0.003);
      expect(cut.length, `phase ${PHASES[i]} ${s}: fingers inside the band`).toBeGreaterThan(50);
      expect(centreOf(cut).distanceTo(c), `phase ${PHASES[i]} ${s}: band centre → finger section centre (m)`).toBeLessThan(0.01);
      const ahead = Math.max(...fingers[s].map((p) => p.clone().sub(c).dot(dir)));
      expect(ahead, `phase ${PHASES[i]} ${s}: fingertips beyond the band (m)`).toBeGreaterThanOrEqual(0.01);
    }
  });

  it('the band axis follows the fingers (≤ 20°)', () => {
    for (const [i, { F, fingers, band }] of frames.entries()) for (const s of ['L', 'R']) {
      const c = centreOf(band[s]), a = normalOf(band[s]), dir = fingerDir(F, s, fingers[s], c);
      const deg = (Math.acos(Math.min(1, Math.abs(a.dot(dir)))) * 180) / Math.PI;
      expect(deg, `phase ${PHASES[i]} ${s}: band axis vs finger direction (°)`).toBeLessThanOrEqual(20);
    }
  });

  it('the band lies on the fingers (gap ≤ 1 cm, never inside them)', () => {
    for (const [i, { fingers, band }] of frames.entries()) for (const s of ['L', 'R']) {
      const c = centreOf(band[s]), n = normalOf(band[s]);
      const cut = fingers[s].filter((p) => Math.abs(p.clone().sub(c).dot(n)) < 0.003);
      // As the fingers open the band stretches sideways (the model's fingers cannot spread): the side parts outside the outer fingers are the
      // stretched section; the rest touches the fingers.
      const across = new THREE.Vector3().subVectors(cut.reduce((a, p) => (p.clone().sub(c).length() > a.clone().sub(c).length() ? p : a)), c);
      across.addScaledVector(n, -across.dot(n)).normalize();
      const half = Math.max(...cut.map((p) => Math.abs(p.clone().sub(c).dot(across))));
      for (const p of band[s]) {
        const d = nearest(p, fingers[s]);
        expect(d, `phase ${PHASES[i]} ${s}: band inside the fingers (m from the band centre line)`).toBeGreaterThanOrEqual(BAND_R - 0.0015);
        const over = Math.abs(p.clone().sub(c).dot(across)) <= half;
        if (i === 0 || over) expect(d - BAND_R, `phase ${PHASES[i]} ${s}: band → finger surface gap (m)`).toBeLessThanOrEqual(0.01);
      }
    }
  });

  it('opening the fingers stretches the band: ≥ 20 % longer at full extension', () => {
    for (const s of ['L', 'R']) {
      const p0 = perimeter(frames[0].band[s]), p1 = perimeter(frames[frames.length - 1].band[s]);
      expect(p1 / p0, `${s}: perimeter open / closed (${p0.toFixed(3)} → ${p1.toFixed(3)} m)`).toBeGreaterThanOrEqual(1.2);
    }
  });

  it('sits upright: trunk (pelvis → neck) ≤ 30° from vertical', () => {
    for (const { F } of frames) {
      const up = F.pos.neck.clone().sub(F.pos.pelvis).normalize();
      expect((Math.acos(up.y) * 180) / Math.PI, 'trunk lean (°)').toBeLessThanOrEqual(30);
    }
  });
});
