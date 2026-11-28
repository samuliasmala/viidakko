import { ClampToEdgeWrapping, DataTexture, DataUtils, HalfFloatType, LinearFilter, RGFormat, Vector2, type Node } from 'three/webgpu';
import { texture, uniform } from 'three/tsl';
import type { TerrainConfig } from '../content/schema.ts';
import { shoreExtent, terrainHeight } from '../world/terrain.ts';

const MARGIN = 12;
const MAX_HEIGHT = 60;
const MAX_DISTANCE = 200;
/** Lähes tasaisella pohjalla etäisyys rantaan ei saa kasvaa äärettömäksi. */
const MIN_SLOPE = 0.02;

/**
 * Rannikon ympäristö pienenä kuvana: R = maaston korkeus, G = arvio etäisyydestä rantaviivaan.
 * Vedenpinta lukee niistä syvyyden ja vaahdon paikan, joten syvyyspuskuria ei tarvitse lukea.
 */
export class ShoreMap {
  private readonly size: number;
  private readonly heights: Float32Array;
  private readonly data: Uint16Array;
  private readonly texture: DataTexture;
  private readonly origin = uniform(new Vector2());
  private readonly invExtent = uniform(1);
  private key = '';

  constructor(size: number) {
    this.size = size;
    this.heights = new Float32Array(size * size);
    this.data = new Uint16Array(size * size * 2);
    this.texture = new DataTexture(this.data, size, size, RGFormat, HalfFloatType);
    this.texture.wrapS = this.texture.wrapT = ClampToEdgeWrapping;
    this.texture.magFilter = this.texture.minFilter = LinearFilter;
  }

  update(terrain: TerrainConfig, waterLevel: number): void {
    const key = JSON.stringify([terrain, waterLevel]);
    if (key === this.key) return;
    this.key = key;
    const half = shoreExtent(terrain) + MARGIN;
    const [cx, cz] = terrain.island.center;
    const step = (half * 2) / this.size;
    const n = this.size;
    const heights = this.heights;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) heights[j * n + i] = terrainHeight(terrain, cx - half + (i + 0.5) * step, cz - half + (j + 0.5) * step);
    }
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const h = heights[j * n + i];
        const gx = (heights[j * n + Math.min(n - 1, i + 1)] - heights[j * n + Math.max(0, i - 1)]) / (2 * step);
        const gz = (heights[Math.min(n - 1, j + 1) * n + i] - heights[Math.max(0, j - 1) * n + i]) / (2 * step);
        // Syvyys jaettuna pohjan kaltevuudella on lähellä rantaa hyvä arvio vaakaetäisyydestä rantaviivaan.
        const distance = (waterLevel - h) / Math.max(MIN_SLOPE, Math.hypot(gx, gz));
        this.data[(j * n + i) * 2] = DataUtils.toHalfFloat(Math.max(-MAX_HEIGHT, Math.min(MAX_HEIGHT, h)));
        this.data[(j * n + i) * 2 + 1] = DataUtils.toHalfFloat(Math.max(-MAX_DISTANCE, Math.min(MAX_DISTANCE, distance)));
      }
    }
    this.origin.value.set(cx - half, cz - half);
    this.invExtent.value = 1 / (half * 2);
    this.texture.needsUpdate = true;
  }

  /** x = maaston korkeus metreinä, y = etäisyys rantaviivaan metreinä. Kartan ulkopuolella reunan arvo eli syvä meri. */
  sample(xz: Node<'vec2'>): Node<'vec2'> {
    return texture(this.texture, xz.sub(this.origin).mul(this.invExtent)).rg;
  }
}
