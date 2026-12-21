// Muscle material: fiber texture (bump), tendon colour and contraction glow.
// Fiber direction and tendon-ness come as vertex attributes (muscle-fibers.js); the pattern is computed at the bind-pose
// position, so the texture moves with the muscle.
import * as THREE from 'three';

// Ashima 3D simplex noise (MIT)
const NOISE = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+10.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
  vec4 m=max(0.5-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 105.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;

/** Settings shared by all muscles: fiber frequency (1/m), bump height (m), tendon whiteness. */
export const FIBER_LOOK = { freq: 180, bump: 0.00045, tendonMix: 0.85 };
const TENDON_COLOR = 'vec3(0.86, 0.83, 0.77)';

/**
 * @param {THREE.Color} color
 * `material.userData.contract` (0..1): current contraction; fibers become more distinct and the glow gathers in the muscle belly.
 */
export function createMuscleMaterial(color) {
  const mat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.5, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.4 });
  mat.userData.contract = 0;
  mat.userData.scale = 1; // compressed vertex unit → metre (scene.js fills it from the bind pose)
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFreq = { get value() { return FIBER_LOOK.freq; } };
    shader.uniforms.uBump = { get value() { return FIBER_LOOK.bump; } };
    shader.uniforms.uTendonMix = { get value() { return FIBER_LOOK.tendonMix; } };
    shader.uniforms.uContract = { get value() { return mat.userData.contract; } };
    shader.uniforms.uScale = { get value() { return mat.userData.scale; } };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec3 fiber; attribute float tendon;
uniform float uScale; varying vec3 vBindPos; varying vec3 vFiber; varying float vTendon;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vBindPos = position * uScale; vFiber = fiber; vTendon = tendon;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uFreq; uniform float uBump; uniform float uTendonMix; uniform float uContract;
varying vec3 vBindPos; varying vec3 vFiber; varying float vTendon;
${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 fibF = normalize(vFiber);
vec3 fibP = vBindPos * uFreq;
vec3 fibQ = fibP - fibF * dot(fibP, fibF) * 0.985; // noise stretched along the fiber
float fibAA = clamp(1.4 - length(fwidth(fibQ)) * 1.2, 0.0, 1.0); // keep sub-pixel patterns from flickering
float fibH = (snoise(fibQ) * 0.75 + snoise(fibQ * 2.1 + 13.1) * 0.25) * fibAA * (1.0 - vTendon * 0.85);
diffuseColor.rgb *= 1.0 + fibH * 0.12;
diffuseColor.rgb = mix(diffuseColor.rgb, ${TENDON_COLOR}, vTendon * uTendonMix);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.28, vTendon);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec3 sp = -vViewPosition;
  vec3 sx = dFdx(sp), sy = dFdy(sp);
  vec3 R1 = cross(sy, normal), R2 = cross(normal, sx);
  float det = dot(sx, R1) * faceDirection;
  float bump = uBump * (1.0 + uContract * 1.5); // fibers become more distinct on contraction
  float dhx = dFdx(fibH) * bump, dhy = dFdy(fibH) * bump;
  vec3 grad = sign(det) * (dhx * R1 + dhy * R2);
  normal = normalize(abs(det) * normal - grad);
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance *= 1.0 - vTendon * 0.85; // no glow on the tendon, it is in the muscle belly`);
  };
  mat.customProgramCacheKey = () => 'muscle-v1';
  return mat;
}
