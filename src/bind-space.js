// The model is compressed (KHR_mesh_quantization): each muscle's vertices lie in -1..1 within their own box; the real
// size and position are stored in the inverse bind matrices of the bones. This undoes it in the bind pose.
import * as THREE from 'three';

/**
 * Vertex (compressed) → world (metres), in the bind pose. Call before the model has been posed.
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
