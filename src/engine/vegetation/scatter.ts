import type { TerrainConfig } from '../content/schema.ts';
import type { PlantInstances, VegetationLayer } from '../world/chunk-protocol.ts';
import { hash2, rng, smoothstep, valueNoise } from '../world/noise.ts';
import { terrainHeight } from '../world/terrain.ts';

interface Candidate {
  rank: number;
  x: number; y: number; z: number;
  yaw: number; scale: number;
  r: number; g: number; b: number;
}

const SLOPE_STEP = 0.75;

/** Laskee kasvien paikat lohkolle säännöistä ja siemenluvusta. Sama syöte antaa aina saman tuloksen. */
export function scatterChunk(
  cx: number, cz: number, size: number, terrain: TerrainConfig, waterLevel: number, layers: VegetationLayer[],
): PlantInstances[] {
  const byPlant = new Map<string, Candidate[]>();
  const ox = cx * size;
  const oz = cz * size;

  for (const layer of layers) {
    const [rx, rz] = layer.center;
    const r2 = layer.radius * layer.radius;
    for (const rule of layer.rules) {
      const random = rng(Math.floor(hash2(rule.seed, cx, cz) * 4294967296));
      const expected = (size * size * rule.perHundred) / 100;
      const count = Math.floor(expected + random());
      const list = byPlant.get(rule.plant) ?? [];
      byPlant.set(rule.plant, list);

      for (let i = 0; i < count; i++) {
        // Kaikki satunnaisluvut otetaan aina, jotta hylätty ehdokas ei siirrä seuraavia.
        const lx = random() * size;
        const lz = random() * size;
        const rank = random();
        const keep = random();
        const yaw = random() * Math.PI * 2;
        const scaleT = random();
        const tint = random();
        const hue = random();

        const x = ox + lx;
        const z = oz + lz;
        const dx = x - rx;
        const dz = z - rz;
        const d2 = dx * dx + dz * dz;
        if (d2 > r2) continue;
        const edge = 1 - smoothstep(0.7, 1, Math.sqrt(d2) / layer.radius);
        const clump = rule.clustering > 0
          ? 1 - rule.clustering + rule.clustering * smoothstep(-0.15, 0.55, valueNoise(rule.seed, x / 14, z / 14))
          : 1;
        if (keep > edge * clump) continue;

        const h = terrainHeight(terrain, x, z);
        const rel = h - waterLevel;
        if (rel < rule.heightMin || rel > rule.heightMax) continue;
        const sx = terrainHeight(terrain, x + SLOPE_STEP, z) - h;
        const sz = terrainHeight(terrain, x, z + SLOPE_STEP) - h;
        if (Math.sqrt(sx * sx + sz * sz) / SLOPE_STEP > rule.maxSlope) continue;

        const scale = rule.scaleMin + (rule.scaleMax - rule.scaleMin) * scaleT;
        const v = rule.colorVariation;
        const bright = 1 + (tint - 0.5) * 2 * v;
        const shift = (hue - 0.5) * v;
        list.push({
          rank, x: lx, y: h - 0.1 * scale, z: lz, yaw, scale,
          r: bright * (1 + shift), g: bright, b: bright * (1 - shift),
        });
      }
    }
  }

  const out: PlantInstances[] = [];
  for (const [plant, list] of byPlant) {
    if (!list.length) continue;
    list.sort((a, b) => a.rank - b.rank);
    const matrices = new Float32Array(list.length * 16);
    const colors = new Float32Array(list.length * 3);
    let minY = Infinity;
    let maxY = -Infinity;
    let maxScale = 0;
    list.forEach((c, i) => {
      const cos = Math.cos(c.yaw) * c.scale;
      const sin = Math.sin(c.yaw) * c.scale;
      const m = i * 16;
      matrices[m] = cos; matrices[m + 2] = -sin;
      matrices[m + 5] = c.scale;
      matrices[m + 8] = sin; matrices[m + 10] = cos;
      matrices[m + 12] = c.x; matrices[m + 13] = c.y; matrices[m + 14] = c.z; matrices[m + 15] = 1;
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
      if (c.y < minY) minY = c.y;
      if (c.y > maxY) maxY = c.y;
      if (c.scale > maxScale) maxScale = c.scale;
    });
    out.push({ plant, matrices, colors, minY, maxY, maxScale });
  }
  return out;
}
