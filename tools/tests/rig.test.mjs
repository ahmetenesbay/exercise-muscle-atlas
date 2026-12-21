import { describe, it, expect } from 'vitest';
import { JOINTS, boneSegment, jointCenters, transferWeights } from '../lib/rig.mjs';

describe('JOINTS', () => {
  it('has 21 joints with pelvis as the only root and parents declared before children', () => {
    expect(JOINTS).toHaveLength(21);
    expect(JOINTS.find((j) => j.name === 'fingers_L').parent).toBe('hand_L');
    expect(JOINTS.filter((j) => j.parent === null).map((j) => j.name)).toEqual(['pelvis']);
    const seen = new Set();
    for (const j of JOINTS) {
      if (j.parent) expect(seen.has(j.parent)).toBe(true);
      seen.add(j.name);
    }
  });
});

describe('boneSegment', () => {
  const cases = [
    ['Femurl', 'Bones_of_free_part_of_lower_limbg', 'thigh_L'],
    ['Humerusr', 'Bones_of_free_part_of_upper_limbg', 'upperarm_R'],
    ['Tibial', 'Bones_of_free_part_of_lower_limbg', 'shin_L'],
    ['Radiusr', 'Bones_of_free_part_of_upper_limbg', 'forearm_R'],
    ['Fifth_metacarpal_bonel', 'Bones_of_free_part_of_upper_limbg', 'hand_L'],
    ['Proximal_phalanx_of_second_finger_of_handl', 'Bones_of_free_part_of_upper_limbg', 'fingers_L'],
    ['Distal_phalanx_of_fifth_finger_of_handr', 'Bones_of_free_part_of_upper_limbg', 'fingers_R'],
    ['Proximal_phalanx_of_first_finger_of_handl', 'Bones_of_free_part_of_upper_limbg', 'hand_L'], // the thumb does not wrap
    ['Claviclel', 'Bones_of_pectoral_girdleg', 'clavicle_L'],
    ['Fifth_ribr', 'True_ribsg', 'chest'],
    ['Vertebra_C5', 'Cervical_vertebraeg', 'neck'],
    ['Vertebra_L3', 'Lumbar_vertebraeg', 'spine'],
    ['Sacrum', 'Vertebral_columng', 'pelvis'],
    ['Hip_boner', 'Bones_of_pelvic_girdleg', 'pelvis'],
    ['Occipital_bone', 'Bones_of_craniumg', 'head'],
    ['Calcaneusl', 'Tarsal_bonesg', 'foot_L'],
    ['Lower_caninel', 'Anterior_teethg', 'head'],
  ];
  for (const [name, parent, want] of cases) it(`${name} → ${want}`, () => expect(boneSegment(name, parent)).toBe(want));
  it('returns null for an unknown group', () => expect(boneSegment('Something', 'Unknowng')).toBeNull());
});

/** Regular points inside the box rather than on its surface. */
function box(x0, y0, z0, x1, y1, z1, n = 6) {
  const out = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n * 4; j++) for (let k = 0; k <= n; k++)
    out.push(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * j) / (n * 4), z0 + ((z1 - z0) * k) / n);
  return new Float32Array(out);
}

describe('jointCenters', () => {
  it('puts the knee midway between the femur bottom and the tibia top', () => {
    const bones = new Map([
      ['Femurl', box(0.08, 0.5, -0.02, 0.12, 0.9, 0.02)],
      ['Tibial', box(0.08, 0.1, -0.02, 0.12, 0.48, 0.02)],
    ]);
    const knee = jointCenters(bones).get('shin_L');
    expect(knee[0]).toBeCloseTo(0.1, 6);
    expect(knee[1]).toBeGreaterThan(0.48);
    expect(knee[1]).toBeLessThan(0.5);
    expect(knee[2]).toBeCloseTo(0, 6);
  });
});

describe('jointCenters (fingers)', () => {
  it('puts the finger joint at the knuckles: the top ends of the proximal phalanges', () => {
    const bones = new Map(['second', 'third', 'fourth', 'fifth'].map((f, i) => [
      `Proximal_phalanx_of_${f}_finger_of_handl`, box(0.30 - i * 0.02, 0.72, 0.04, 0.31 - i * 0.02, 0.77, 0.05),
    ]));
    const k = jointCenters(bones).get('fingers_L');
    expect(k[0]).toBeCloseTo(0.275, 2);
    expect(k[1]).toBeGreaterThan(0.76);
    expect(k[1]).toBeLessThanOrEqual(0.77);
  });
});

describe('transferWeights', () => {
  // Bone A: line x=0, bone B: line x=0.1 (along y).
  const bonePos = new Float32Array([0, 0, 0, 0, 0.01, 0, 0, 0.02, 0, 0.1, 0, 0, 0.1, 0.01, 0, 0.1, 0.02, 0]);
  const boneJoint = new Uint8Array([3, 3, 3, 7, 7, 7]);
  const w = (x, y = 0.01, z = 0) => transferWeights(new Float32Array([x, y, z]), bonePos, boneJoint, { radius: 0.06 });

  it('binds a vertex next to one bone only to that bone', () => {
    const r = transferWeights(new Float32Array([-0.01, 0.01, 0]), bonePos, boneJoint, { radius: 0.06 });
    expect(r.joints[0]).toBe(3);
    expect(r.weights[0]).toBeGreaterThan(0.9);
  });
  it('splits a vertex halfway between two bones evenly', () => {
    const r = w(0.05);
    const byJoint = {};
    for (let i = 0; i < 4; i++) byJoint[r.joints[i]] = (byJoint[r.joints[i]] ?? 0) + r.weights[i];
    expect(byJoint[3]).toBeCloseTo(0.5, 3);
    expect(byJoint[7]).toBeCloseTo(0.5, 3);
  });
  it('makes every vertex weights sum to 1', () => {
    const pos = new Float32Array([-0.01, 0.01, 0, 0.03, 0.01, 0, 0.05, 0.01, 0.02, 0.2, 0.3, 0.1]);
    const r = transferWeights(pos, bonePos, boneJoint, { radius: 0.06 });
    for (let v = 0; v < 4; v++) {
      let s = 0;
      for (let i = 0; i < 4; i++) s += r.weights[v * 4 + i];
      expect(s).toBeCloseTo(1, 6);
    }
  });
  it('binds a far vertex fully to the nearest bone', () => {
    const r = w(0.6, 0.01, 0);
    expect(r.joints[0]).toBe(7);
    expect(r.weights[0]).toBeCloseTo(1, 6);
  });
});
