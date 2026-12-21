// Model sıkıştırılmış (KHR_mesh_quantization): her kasın köşeleri kendi kutusunda -1..1 arasında; gerçek
// boyut ve konum kemiklerin ters bağlama matrislerinde saklı. Bağlama duruşundayken bunu geri çözer.
import * as THREE from 'three';

/**
 * Köşe (sıkıştırılmış) → dünya (metre), bağlama duruşunda. Model henüz poz almadan çağrılmalı.
 * @param {THREE.SkinnedMesh} mesh
 * @returns {THREE.Matrix4}
 */
export function dequantMatrix(mesh) {
  const { bones, boneInverses } = mesh.skeleton;
  return new THREE.Matrix4()
    .multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse)
    .multiply(bones[0].matrixWorld)
    .multiply(boneInverses[0])
    .multiply(mesh.bindMatrix);
}
