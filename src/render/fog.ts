import * as THREE from 'three';

/**
 * Aerial-perspective fog (plan §4.2 item 3): exponential distance fog that is denser in low
 * ground (height falloff) and tinted towards the sun colour when looking towards the sun.
 * Patched into each material with onBeforeCompile; all share these uniform objects, so
 * updating them once a frame updates every material.
 */
export const FOG_UNIFORMS = {
  fogSunDir: { value: new THREE.Vector3(0, 1, 0) },
  fogSunColor: { value: new THREE.Color(1, 1, 1) },
  /** 0..1: how much the fog takes the sun colour when looking straight at the sun. */
  fogSunAmount: { value: 0 },
  fogBaseHeight: { value: 0 },
  fogHeightFalloff: { value: 0 },
};

const PARS_VERTEX = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorld;
#endif`;

const VERTEX = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  // World position from the view-space one, so it works for every material (instanced too).
  vFogWorld = (inverse(viewMatrix) * mvPosition).xyz;
#endif`;

const PARS_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorld;
  uniform float fogDensity;
  uniform vec3 fogSunDir;
  uniform vec3 fogSunColor;
  uniform float fogSunAmount;
  uniform float fogBaseHeight;
  uniform float fogHeightFalloff;
#endif`;

/** Exp² fog with density scaled by the ray's mean height above fogBaseHeight. */
const FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  vec3 fogRay = vFogWorld - cameraPosition;
  float fogDist = length(fogRay);
  float fogMeanH = 0.5 * (cameraPosition.y + vFogWorld.y) - fogBaseHeight;
  float fogD = fogDensity * fogDist * clamp(exp(-fogHeightFalloff * fogMeanH), 0.25, 3.0);
  float fogFactor = 1.0 - exp(-fogD * fogD);
  float fogSun = pow(max(dot(fogRay / max(fogDist, 1e-4), fogSunDir), 0.0), 8.0) * fogSunAmount;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(fogColor, fogSunColor, fogSun), fogFactor);
#endif`;

/** Give a material the aerial-perspective fog (idempotent). */
export function patchFog(material: THREE.Material): void {
  if (material.userData.fogPatched || !(material as { fog?: boolean }).fog) return;
  material.userData.fogPatched = true;
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prev.call(material, shader, renderer);
    Object.assign(shader.uniforms, FOG_UNIFORMS);
    shader.vertexShader = shader.vertexShader.replace('#include <fog_pars_vertex>', PARS_VERTEX).replace('#include <fog_vertex>', VERTEX);
    shader.fragmentShader = shader.fragmentShader.replace('#include <fog_pars_fragment>', PARS_FRAGMENT).replace('#include <fog_fragment>', FRAGMENT);
  };
  // three keys compiled programs by the onBeforeCompile text, which is now the same for
  // every patched material; keep the previous hook's key in it (review NIT 10).
  const prevKey = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `fog|${prevKey()}|${prev.toString()}`;
  material.needsUpdate = true;
}

/** Patch every material in a scene graph. */
export function patchFogIn(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) patchFog(mat);
  });
}
