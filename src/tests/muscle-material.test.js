import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createMuscleMaterial } from '../muscle-material.js';

describe('createMuscleMaterial', () => {
  it('injects fibre bump, tendon colour and contraction glow into the real three.js shader chunks', () => {
    const mat = createMuscleMaterial(new THREE.Color('#a8352a'));
    const shader = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.physical.vertexShader,
      fragmentShader: THREE.ShaderLib.physical.fragmentShader,
    };
    mat.onBeforeCompile(shader, null);
    expect(shader.vertexShader).toContain('attribute vec3 fiber');
    expect(shader.vertexShader).toContain('vBindPos = position * uScale');
    expect(shader.fragmentShader).toContain('fibH');
    expect(shader.fragmentShader).toContain('roughnessFactor = mix(roughnessFactor');
    expect(shader.fragmentShader).toContain('normal = normalize(abs(det) * normal - grad)');
    expect(shader.fragmentShader).toContain('uContract');
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance *= 1.0 - vTendon');
    expect(shader.uniforms.uContract.value).toBe(0);
    mat.userData.contract = 0.7;
    expect(shader.uniforms.uContract.value).toBe(0.7);
    // The model is compressed: each muscle's vertices are -1..1 in its own box; a scale uniform keeps the texture in metres.
    expect(shader.uniforms.uScale.value).toBe(1);
    mat.userData.scale = 0.2;
    expect(shader.uniforms.uScale.value).toBe(0.2);
  });

  it('is a physical material whose colour and glow the page can still set', () => {
    const mat = createMuscleMaterial(new THREE.Color('#a8352a'));
    expect(mat.isMeshPhysicalMaterial).toBe(true);
    mat.color.set('#35d07f');
    mat.emissive.set('#0b3a22');
    expect(mat.color.getHexString()).toBe('35d07f');
  });
});
