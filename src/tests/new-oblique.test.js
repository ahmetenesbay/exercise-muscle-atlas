// New side abdominal movements (from research). The data is carried over from the JSON as is; the animation
// follows the description in the paper: side bend lying on the side (hips and legs on the floor), hip dip and lift in the side plank (elbow and
// feet stay put), torso rotation on a machine / with a band (hips fixed, torso left to right ≥ 60°).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { PATTERN_IDS } from '../catalog.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';
import { measure } from '../motion/anatomy.js';
import { gripFrom, palmNormal } from '../motion/hands.js';
import { createProp, placeProp } from '../motion/props.js';
import { MACHINE_OF } from '../motion/equipment.js';

const NEW = ['side_lying_lateral_crunch', 'lateral_hip_lift', 'machine_torso_rotation', 'band_torso_rotation'];
const data = JSON.parse(readFileSync('src/tests/fixtures/new-oblique.json', 'utf8'));
const cache = new Map();
const motionOf = (id) => cache.get(id) ?? cache.set(id, PATTERNS[catalog[id].pattern](catalog[id].params, id)).get(id);
const N = 24;
const framesOf = (id) => { const m = motionOf(id); return Array.from({ length: N }, (_, i) => fk(samplePose(m.keys, i / N))); };
const posesOf = (id) => { const m = motionOf(id); return Array.from({ length: N }, (_, i) => samplePose(m.keys, i / N)); };
const J = (F) => ({ pos: (j, o) => o.copy(F.pos[j]), quat: (j, o) => o.copy(F.quat[j]) });
const drift = (Fs, j) => Math.max(...Fs.map((F) => F.pos[j].distanceTo(Fs[0].pos[j])));
const span = (xs) => Math.max(...xs) - Math.min(...xs);

describe('the four new oblique exercises are in the catalogue', () => {
  for (const id of NEW) {
    it(`${id}: research data copied unchanged, with a known pattern`, () => {
      const e = catalog[id];
      expect(e, id).toBeTruthy();
      for (const k of ['en', 'tr', 'basis', 'sources', 'emg', 'targets']) expect(e[k], `${id}.${k}`).toEqual(data[id][k]);
      expect(e.aciklama).toBeUndefined();
      expect(PATTERN_IDS).toContain(e.pattern);
    });
  }
  it('feet-elevated side plank is not added (position not verified)', () => expect(catalog.feet_elevated_side_plank).toBeUndefined());
});

describe('side-lying lateral crunch', () => {
  const id = 'side_lying_lateral_crunch';
  it('hips and legs stay on the floor and do not move', () => {
    const Fs = framesOf(id);
    for (const j of ['pelvis', 'thigh_L', 'thigh_R', 'foot_L', 'foot_R']) expect(drift(Fs, j), j).toBeLessThan(0.02);
    for (const F of Fs) for (const s of ['L', 'R']) expect(F.pos[`foot_${s}`].y, `foot_${s} on the floor`).toBeLessThan(0.15);
  });
  it('the top foot is crossed in front of the bottom leg', () => {
    const F = framesOf(id)[0];
    expect(F.pos.foot_L.z - F.pos.foot_R.z).toBeGreaterThan(0.06);
    expect(F.pos.foot_L.y - F.pos.foot_R.y).toBeLessThan(0.08);
  });
  it('the trunk bends sideways about 30° and the upper body leaves the floor', () => {
    const Fs = framesOf(id), lat = posesOf(id).map((p) => measure(p).trunk_lat);
    expect(span(lat)).toBeGreaterThan(24);
    expect(span(lat)).toBeLessThan(40);
    // Angle of the upper body (pelvis → neck) with the floor: near the floor at the start, raised ~15°+ at the top; bottom elbow on the mat at the start.
    const ang = Fs.map((F) => { const d = F.pos.neck.clone().sub(F.pos.pelvis); return Math.asin(d.y / d.length()) * 180 / Math.PI; });
    expect(ang[0], 'starts with the upper body near the floor').toBeLessThan(18);
    expect(Math.max(...ang) - ang[0], 'the upper body rises').toBeGreaterThan(15);
    expect(Fs[0].pos.forearm_R.y, 'bottom elbow on the mat').toBeLessThan(0.09);
  });
});

describe('lateral hip lift (dynamic side bridge)', () => {
  const id = 'lateral_hip_lift';
  it('stays on the right forearm (level, elbow on the mat), the feet do not move', () => {
    const Fs = framesOf(id);
    for (const F of Fs) {
      const fore = F.pos.hand_R.clone().sub(F.pos.forearm_R).normalize();
      expect(Math.abs(fore.y), 'forearm level').toBeLessThan(Math.sin(12 * Math.PI / 180));
      expect(F.pos.forearm_R.y, 'elbow on the mat').toBeLessThan(0.09);
      expect(palmNormal(F, 'R', new THREE.Vector3()).y, 'palm down').toBeLessThan(-0.8);
    }
    expect(drift(Fs, 'forearm_R'), 'elbow').toBeLessThan(0.03);
    for (const s of ['L', 'R']) expect(drift(Fs, `foot_${s}`), `foot_${s}`).toBeLessThan(0.035);
  });
  it('the hip goes from low (near the mat, trunk bent ~30° to the legs) to a straight line', () => {
    const Fs = framesOf(id);
    const off = Fs.map((F) => {
      // Body midline: neck → midpoint of the two ankles (the bottom shoulder joint is ~15 cm below the midline).
      const a = F.pos.neck, b = F.pos.foot_L.clone().add(F.pos.foot_R).multiplyScalar(0.5), p = F.pos.pelvis;
      const ab = b.clone().sub(a);
      return a.clone().addScaledVector(ab, p.clone().sub(a).dot(ab) / ab.lengthSq()).y - p.y; // + = hip below the line
    });
    expect(Math.min(...off), 'top: straight line (hip within 6 cm)').toBeLessThan(0.06);
    expect(Math.max(...off), 'bottom: the hip sags well below the line').toBeGreaterThan(0.12);
    // Lying on the side the pelvis joint is ~19 cm above the floor (SIDE_Y): at the bottom the hip is a few cm above the mat.
    expect(Math.min(...Fs.map((F) => F.pos.pelvis.y)), 'bottom: hip near the mat').toBeLessThan(0.25);
    const lat = posesOf(id).map((p) => Math.abs(measure(p).trunk_lat));
    expect(Math.max(...lat)).toBeGreaterThan(25);
    expect(Math.max(...lat)).toBeLessThan(40);
  });
});

describe('torso rotation (machine and band)', () => {
  for (const id of ['machine_torso_rotation', 'band_torso_rotation']) {
    it(`${id}: the hips and feet stay put, the trunk turns from left to right by 60–100°`, () => {
      const Fs = framesOf(id), rot = posesOf(id).map((p) => measure(p).trunk_rot);
      expect(drift(Fs, 'pelvis')).toBeLessThan(0.01);
      for (const s of ['L', 'R']) expect(drift(Fs, `foot_${s}`), `foot_${s}`).toBeLessThan(0.02);
      expect(span(rot)).toBeGreaterThan(60);
      expect(span(rot)).toBeLessThan(100);
      // Turned left at the start (phase 0), right at phase 0.5: the chest faces left (+x), then right (-x).
      const fwd = (F) => new THREE.Vector3(0, 0, 1).applyQuaternion(F.quat.chest);
      expect(fwd(Fs[0]).x).toBeGreaterThan(0.4);
      expect(fwd(Fs[N / 2]).x).toBeLessThan(-0.4);
    });
  }
  it('machine: seated on its own machine, hands on its handles at shoulder height all rep', () => {
    const id = 'machine_torso_rotation';
    const m = motionOf(id);
    expect(MACHINE_OF[id]).toBe('torso_rot');
    const spec = m.props.find((p) => p.type === 'machine');
    expect(spec?.kind).toBe('torso_rot');
    expect(m.props.some((p) => p.type === 'bench')).toBe(false);
    const obj = createProp(spec);
    for (const F of framesOf(id)) {
      placeProp(obj, J(F));
      for (const s of ['L', 'R']) {
        const g = gripFrom(J(F), s, new THREE.Vector3());
        const h = obj.getObjectByName(`handle_${s}`);
        expect(h.position.distanceTo(g), `${s} handle in the palm`).toBeLessThan(0.01);
        expect(Math.abs(g.y - F.pos[`upperarm_${s}`].y), `${s} hand at shoulder height`).toBeLessThan(0.12);
      }
    }
  });
  it('band: standing side-on to the anchor, arms long and level, both hands on the band', () => {
    const id = 'band_torso_rotation';
    const m = motionOf(id);
    const band = m.props.find((p) => p.type === 'band');
    expect(band?.attach).toBe('hands');
    const Fs = framesOf(id);
    const sh = Fs[0].pos.upperarm_L.clone().add(Fs[0].pos.upperarm_R).multiplyScalar(0.5);
    expect(band.anchor[0] - sh.x, 'anchor to the left').toBeGreaterThan(0.8);
    expect(Math.abs(band.anchor[1] - sh.y), 'anchor at shoulder height').toBeLessThan(0.15);
    for (const [i, p] of posesOf(id).entries()) {
      const a = measure(p), F = Fs[i];
      for (const s of ['L', 'R']) {
        expect(a[`elbow_flex_${s}`], `${s} elbow straight`).toBeLessThan(20);
        expect(Math.abs(gripFrom(J(F), s, new THREE.Vector3()).y - sh.y), `${s} hand at shoulder height`).toBeLessThan(0.12);
      }
      expect(gripFrom(J(F), 'L', new THREE.Vector3()).distanceTo(gripFrom(J(F), 'R', new THREE.Vector3())), 'hands together').toBeLessThan(0.12);
    }
  });
});
