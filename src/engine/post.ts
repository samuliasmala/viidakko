import { RenderPipeline, type Camera, type Scene, type WebGPURenderer } from 'three/webgpu';
import { float, length, pass, screenUV, smoothstep } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import type { QualityProfile } from '../quality/profiles.ts';

/** Kirkkaus, jonka ylittävät kohdat (aurinko, kimallus, vaahto) alkavat hehkua. */
const BLOOM_THRESHOLD = 0.92;
const BLOOM_RADIUS = 0.45;

/**
 * Jälkikäsittely tasoille, joiden profiili sallii sen: hehku ja reunojen tummennus.
 * Palauttaa null, kun jälkikäsittelyä ei käytetä; silloin kuva piirretään suoraan ruudulle.
 */
export function createPostProcessing(
  renderer: WebGPURenderer, scene: Scene, camera: Camera, profile: QualityProfile,
): RenderPipeline | null {
  if (profile.bloom <= 0) return null;
  const color = pass(scene, camera).getTextureNode('output');
  const glow = bloom(color, profile.bloom, BLOOM_RADIUS, BLOOM_THRESHOLD);
  const vignette = float(1).sub(smoothstep(0.45, 1, length(screenUV.sub(0.5)).mul(1.35)).mul(profile.vignette));
  return new RenderPipeline(renderer, color.add(glow).mul(vignette));
}
