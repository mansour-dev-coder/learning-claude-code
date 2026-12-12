// Loads the CC0 assets that ship beside the page (see ASSETS.md): the rigged court figure with its motion
// clips, Poly Haven PBR textures and the sky. Every loader resolves to null on failure, so the game falls
// back to its procedural figures and textures when the files are missing (e.g. opened from disk).
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** Where the assets live, relative to the page. */
let BASE = 'assets/';
export function setAssetBase(b: string) { BASE = b.endsWith('/') ? b : `${b}/`; }

export interface CourtRig { gltf: GLTF; clips: Map<string, THREE.AnimationClip> }

let court: Promise<CourtRig | null> | null = null;
export function loadCourt(): Promise<CourtRig | null> {
  court ??= new GLTFLoader().loadAsync(`${BASE}court.gltf.json`)
    .then((gltf) => ({ gltf, clips: new Map(gltf.animations.map((a) => [a.name, a])) }))
    .catch((e) => { console.warn('court figures unavailable, using procedural ones:', e?.message ?? e); return null; });
  return court;
}

export type PbrName = 'marble_01' | 'painted_plaster_wall' | 'large_sandstone_blocks' | 'leafy_grass' | 'clay_roof_tiles';
export interface Pbr { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture }

const pbrCache = new Map<PbrName, Promise<Pbr | null>>();
export function loadPbr(name: PbrName): Promise<Pbr | null> {
  if (!pbrCache.has(name)) {
    const tl = new THREE.TextureLoader();
    const one = (k: string, srgb: boolean) => tl.loadAsync(`${BASE}tex/${name}_${k}.jpg`).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    });
    pbrCache.set(name, Promise.all([one('Diffuse', true), one('nor_gl', false), one('Rough', false)])
      .then(([map, normalMap, roughnessMap]) => ({ map, normalMap, roughnessMap }))
      .catch(() => null));
  }
  return pbrCache.get(name)!;
}

/** A material from a PBR set, tiled `repeat` times. Textures are cloned so each surface keeps its own tiling. */
export function pbrMaterial(p: Pbr, repeat: [number, number], extra: THREE.MeshStandardMaterialParameters = {}) {
  const c = (t: THREE.Texture) => { const x = t.clone(); x.repeat.set(repeat[0], repeat[1]); x.needsUpdate = true; return x; };
  return new THREE.MeshStandardMaterial({ map: c(p.map), normalMap: c(p.normalMap), roughnessMap: c(p.roughnessMap), roughness: 1, ...extra });
}

// An 8-bit sRGB panorama tone-mapped from the Poly Haven HDR: artifact hosting serves no .hdr files, and the
// sun's direct light comes from the scene's directional light anyway.
let sky: Promise<THREE.Texture | null> | null = null;
export function loadSky(): Promise<THREE.Texture | null> {
  sky ??= new THREE.TextureLoader().loadAsync(`${BASE}sky_1k.jpg`).then((t) => { t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; return t; }).catch(() => null);
  return sky;
}

/** Image-based lighting and a real sky for a scene. Returns false when the sky is unavailable. */
export async function applySky(renderer: THREE.WebGLRenderer, scene: THREE.Scene, opts: { background?: boolean; intensity?: number } = {}) {
  const hdr = await loadSky();
  if (!hdr) return false;
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromEquirectangular(hdr).texture;
  scene.environmentIntensity = opts.intensity ?? 0.6;
  if (opts.background !== false) { scene.background = hdr; scene.backgroundIntensity = 0.9; }
  pm.dispose();
  return true;
}

/**
 * Adds world-space (triplanar) detail from a texture to a vertex-coloured material, for merged geometry
 * that has no UVs (the palace walls, columns and roofs). The vertex colour still sets the hue.
 */
export function addTriplanarDetail(material: THREE.MeshStandardMaterial, tex: THREE.Texture, scale: number, strength = 1, avg = 0.7) {
  material.onBeforeCompile = (sh) => {
    sh.uniforms.detailMap = { value: tex };
    sh.uniforms.detailScale = { value: scale };
    sh.uniforms.detailStrength = { value: strength };
    sh.uniforms.detailAvg = { value: avg };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWNrm = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D detailMap; uniform float detailScale; uniform float detailStrength; uniform float detailAvg; varying vec3 vWPos; varying vec3 vWNrm;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 bw = pow(abs(normalize(vWNrm)), vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
        vec3 dx = texture2D(detailMap, vWPos.zy * detailScale).rgb;
        vec3 dy = texture2D(detailMap, vWPos.xz * detailScale).rgb;
        vec3 dz = texture2D(detailMap, vWPos.xy * detailScale).rgb;
        vec3 det = dx * bw.x + dy * bw.y + dz * bw.z;
        float lum = dot(det, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb *= mix(1.0, lum / detailAvg, detailStrength);`);
  };
  material.customProgramCacheKey = () => `triplanar-${scale}-${strength}`;
  material.needsUpdate = true;
}
