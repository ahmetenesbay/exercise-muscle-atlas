// Glute-ham raise: standard GHR (on a GHD machine, feet fixed on the plate and under the ankle roller, knees on the pad). The movement
// comes from the knee: torso and thigh stay in a straight line, the body rises about the knee joint from parallel to the floor (bottom) to upright (top);
// the main work is knee flexion by the hamstring (targets[0] in the catalog is hamstring). The old model was only a hip hinge with straight knees
// (like a back extension; visual review glute_ham_raise #1). Source: StrengthLog, NSCA "glute-ham raise" descriptions.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import catalog from '../data/exercises.json';
import { PATTERNS } from '../motion/patterns.js';
import { samplePose } from '../motion/pose.js';
import { fk } from '../motion/fk.js';

const R2D = 180 / Math.PI;
const id = 'glute_ham_raise';
const m = PATTERNS[catalog[id].pattern](catalog[id].params, id);
const N = 24;
const F = Array.from({ length: N }, (_, i) => fk(samplePose(m.keys, i / N)));
const mid = (f, j) => f.pos[`${j}_L`].clone().add(f.pos[`${j}_R`]).multiplyScalar(0.5);
/** Knee flexion: between the directions of the thigh (hip → knee) and the shin (knee → ankle). */
const kneeFlex = (f, s) => f.pos[`shin_${s}`].clone().sub(f.pos[`thigh_${s}`]).angleTo(f.pos[`foot_${s}`].clone().sub(f.pos[`shin_${s}`])) * R2D;
/** Deviation from the torso–thigh line: between knee → hip and pelvis → neck. */
const hipBend = (f) => mid(f, 'thigh').sub(mid(f, 'shin')).angleTo(f.pos.neck.clone().sub(f.pos.pelvis)) * R2D;
/** Angle of the line from knee to neck with the horizontal (+ up). */
const elevation = (f) => { const d = f.pos.neck.clone().sub(mid(f, 'shin')); return Math.atan2(d.y, Math.hypot(d.x, d.z)) * R2D; };

describe('glute-ham raise: knee-flexion GHR on a glute-ham developer', () => {
  it('the knees bend through ≥ 60° from the bottom (phase 0) to the top (phase 0.5)', () => {
    for (const s of ['L', 'R']) {
      const d = kneeFlex(F[N / 2], s) - kneeFlex(F[0], s);
      expect(d, `${s} knee flexion change ${d.toFixed(0)}°`).toBeGreaterThanOrEqual(60);
    }
  });

  it('the torso stays in line with the thighs (hip bent ≤ 20°) in every phase', () => {
    const worst = Math.max(...F.map(hipBend));
    expect(worst, `worst hip bend ${worst.toFixed(0)}°`).toBeLessThanOrEqual(20);
  });

  it('at the bottom the body is parallel to the floor or a little below; at the top it is upright', () => {
    const lo = elevation(F[0]), hi = elevation(F[N / 2]);
    expect(lo, `bottom ${lo.toFixed(0)}°`).toBeLessThanOrEqual(5);
    expect(lo).toBeGreaterThanOrEqual(-20);
    expect(hi, `top ${hi.toFixed(0)}°`).toBeGreaterThanOrEqual(60);
  });

  it('the feet stay fixed on the foot plate (ankles move < 1 cm), toes down, ankles behind the knees', () => {
    for (const s of ['L', 'R']) {
      const a0 = F[0].pos[`foot_${s}`];
      const drift = Math.max(...F.map((f) => f.pos[`foot_${s}`].distanceTo(a0)));
      expect(drift, `${s} ankle drift ${(drift * 100).toFixed(1)} cm`).toBeLessThan(0.01);
      for (const f of F) {
        const toes = new THREE.Vector3(0, 0, 1).applyQuaternion(f.quat[`foot_${s}`]);
        expect(toes.y, `${s} toes point down`).toBeLessThan(-0.7);
        expect(f.pos[`foot_${s}`].z, `${s} ankle behind the knee`).toBeLessThan(f.pos[`shin_${s}`].z - 0.25);
      }
    }
  });

  it('the knees stay on the pad (they move < 1.5 cm, the pad is under them) and an ankle roller locks the feet', () => {
    const k0 = mid(F[0], 'shin');
    const drift = Math.max(...F.map((f) => mid(f, 'shin').distanceTo(k0)));
    expect(drift, `knee drift ${(drift * 100).toFixed(1)} cm`).toBeLessThan(0.015);
    const ghd = m.props.find((p) => p.type === 'machine' && p.kind === 'ghd');
    expect(ghd, 'GHD machine').toBeTruthy();
    const pad = new THREE.Vector3(...ghd.thighPad);
    for (const f of F) {
      const k = mid(f, 'shin');
      expect(k.y - pad.y, 'knee above the pad').toBeGreaterThan(0.03);
      // The pad centre rests against the thighs (equipment.js seatGhd, hull): ~17.5 cm from the knee joint (pad 10 cm thick, thigh radius ~7 cm).
      expect(k.distanceTo(pad), 'knee on the pad').toBeLessThan(0.185);
    }
    expect(m.props.some((p) => p.type === 'roller' && p.attach === 'ankles'), 'ankle roller').toBe(true);
  });
});
