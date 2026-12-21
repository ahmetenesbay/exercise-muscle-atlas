import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { dequantMatrix } from '../bind-space.js';

describe('dequantMatrix', () => {
  it('recovers the metre scale and offset a quantized skinned mesh hides in its inverse bind matrices', () => {
    const bone = new THREE.Bone();
    bone.position.set(0.2, 1.1, 0);
    bone.updateMatrixWorld(true);
    // Vertices are -1..1 in the box; real size 0.05 m, centre (0.25, 0.9, 0.02).
    const dequant = new THREE.Matrix4().compose(new THREE.Vector3(0.25, 0.9, 0.02), new THREE.Quaternion(), new THREE.Vector3(0.05, 0.05, 0.05));
    const inv = bone.matrixWorld.clone().invert().multiply(dequant);
    const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    mesh.add(bone);
    mesh.bind(new THREE.Skeleton([bone], [inv]), new THREE.Matrix4());
    mesh.updateMatrixWorld(true);
    const M = dequantMatrix(mesh);
    const p = new THREE.Vector3(1, -1, 0).applyMatrix4(M);
    expect(p.x).toBeCloseTo(0.3, 6);
    expect(p.y).toBeCloseTo(0.85, 6);
    expect(new THREE.Vector3().setFromMatrixScale(M).x).toBeCloseTo(0.05, 6);
  });
});
