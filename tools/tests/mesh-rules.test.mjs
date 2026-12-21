import { describe, it, expect } from 'vitest';
import { resolveSide, isSkeletonMesh, muscleMeshName, splitAdductorMagnus } from '../lib/mesh-rules.mjs';

describe('resolveSide', () => {
  it('keeps explicit sides', () => {
    expect(resolveSide('L', -10)).toBe('L');
    expect(resolveSide('R', 10)).toBe('R');
  });
  it('derives an unsuffixed side from centroid x (body left is +x)', () => {
    expect(resolveSide('C', 7.5)).toBe('L');
    expect(resolveSide('C', -7.5)).toBe('R');
  });
  it('keeps midline meshes central', () => {
    expect(resolveSide('C', 0.3)).toBe('C');
  });
});

describe('isSkeletonMesh', () => {
  it('accepts a real bone under a bone group', () => {
    expect(isSkeletonMesh('Femurl', 'Bones_of_free_part_of_lower_limbg', 11382)).toBe(true);
  });
  it('rejects muscle attachment markers under a bone', () => {
    expect(isSkeletonMesh('Vastus_lateralis_muscleor', 'Femurr', 5988)).toBe(false);
  });
  it('rejects empty group helpers, ossicles and cartilages of larynx and nose', () => {
    expect(isSkeletonMesh('Ribsj', 'Ribsg', 36)).toBe(false);
    expect(isSkeletonMesh('Stapesl', 'Auditory_ossiclesg', 13026)).toBe(false);
    expect(isSkeletonMesh('Thyroid_cartilage', 'Laryngeal_cartilagesg', 13464)).toBe(false);
    expect(isSkeletonMesh('Major_alar_cartilagel', 'Nasal_cartilagesg', 1032)).toBe(false);
  });
});

describe('muscleMeshName', () => {
  it('formats m__<key>__<side>', () => {
    expect(muscleMeshName('deltoid_anterior', 'L')).toBe('m__deltoid_anterior__L');
  });
});

import { flipTriangleWinding } from '../lib/mesh-rules.mjs';

describe('flipTriangleWinding', () => {
  it('swaps the 2nd and 3rd vertex of every triangle in place', () => {
    const a = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 5, 5, 5, 6, 5, 5, 5, 6, 5]);
    flipTriangleWinding(a);
    expect([...a]).toEqual([0, 0, 0, 0, 1, 0, 1, 0, 0, 5, 5, 5, 5, 6, 5, 6, 5, 5]);
  });
});

import { dropTriangles } from '../lib/mesh-rules.mjs';

describe('dropTriangles', () => {
  it('removes triangles whose centroid matches the predicate', () => {
    const a = new Float32Array([
      0, 0, 0, 1, 0, 0, 0, 1, 0, // centre x≈0.33 → removed
      9, 0, 0, 10, 0, 0, 9, 1, 0, // centre x≈9.33 → kept
    ]);
    const out = dropTriangles(a, (x) => Math.abs(x) < 2);
    expect([...out]).toEqual([9, 0, 0, 10, 0, 0, 9, 1, 0]);
  });
});

describe('splitAdductorMagnus', () => {
  // Keep the triangle small around the given centre: splitting is by triangle centre.
  const tri = (x, y, z) => [x, y, z, x + 0.1, y, z, x, y + 0.1, z];
  it('the narrow tendon above the knee and the posterior band from the sit bone, including the medial border, are the hamstring part', () => {
    const pos = new Float32Array([...tri(4.6, 48, -2), ...tri(5.3, 72, -2), ...tri(9.5, 72, -1), ...tri(2.0, 76, 0.8), ...tri(-5.3, 72, -2), ...tri(1.8, 65, -1.5)]);
    const { adductor, hamstring } = splitAdductorMagnus(pos);
    expect(hamstring.length / 9).toBe(4); // tendon above the knee, left back strip, right (mirrored) back strip, inner edge at the back
    expect(adductor.length / 9).toBe(2); // outer part attaching to the thigh bone, front-inner fibres from the pubic bone
    expect(Array.from(adductor.slice(0, 3))).toEqual([9.5, 72, -1].map(Math.fround));
  });
});
