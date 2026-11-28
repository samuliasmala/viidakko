import type { TerrainConfig } from '../content/schema.ts';
import { fbm, smoothstep } from './noise.ts';

/** Maaston korkeus metreinä (merenpinta = 0). Sama funktio maailmassa, workerissa ja kulkijalla. */
export function terrainHeight(t: TerrainConfig, x: number, z: number): number {
  const { island, hills, seaFloor, seed } = t;
  const dx = x - island.center[0];
  const dz = z - island.center[1];
  const coast = 1 + island.coastNoise * fbm(seed, x / 90, z / 90, 3);
  const distance = Math.sqrt(dx * dx + dz * dz) / coast;
  const inland = island.radius - distance;

  if (inland < 0) {
    const out = -inland;
    const dunes = fbm(seed + 7, x / seaFloor.duneScale, z / seaFloor.duneScale, 2) * seaFloor.duneHeight;
    return -seaFloor.depth * smoothstep(0, seaFloor.shelfWidth, out) + dunes * smoothstep(0, 12, out);
  }

  const beach = 1.2 * smoothstep(0, island.beachWidth, inland);
  const hillNoise = 0.5 + 0.5 * fbm(seed + 31, x / hills.scale, z / hills.scale, 4);
  const core = smoothstep(0, island.radius, inland);
  const uplands = (hills.height * hillNoise + island.height * core * core) *
    smoothstep(island.beachWidth * 0.6, island.beachWidth * 0.6 + 45, inland);
  return beach + uplands;
}

export interface Rgb { r: number; g: number; b: number }

/** Sisällön värit ovat sRGB:tä, varjostin laskee lineaarisilla arvoilla. */
export function hexToLinear(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return { r: srgbToLinear((n >> 16) & 255), g: srgbToLinear((n >> 8) & 255), b: srgbToLinear(n & 255) };
}

function srgbToLinear(byte: number): number {
  const c = byte / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export interface TerrainPalette { sand: Rgb; grass: Rgb; rock: Rgb; seabed: Rgb; deep: Rgb }

/** Alueen maan sävy valmiiksi laskettuna workerille. */
export interface GroundTint {
  center: [number, number];
  radius: number;
  color: Rgb;
  strength: number;
  dapple: number;
}

export function terrainPalette(t: TerrainConfig): TerrainPalette {
  const c = t.colors;
  return {
    sand: hexToLinear(c.sand), grass: hexToLinear(c.grass), rock: hexToLinear(c.rock),
    seabed: hexToLinear(c.seabed), deep: hexToLinear(c.deep),
  };
}

function mix(a: Rgb, b: Rgb, k: number, out: Rgb): Rgb {
  out.r = a.r + (b.r - a.r) * k;
  out.g = a.g + (b.g - a.g) * k;
  out.b = a.b + (b.b - a.b) * k;
  return out;
}

/** Korkeus, jonka alapuolella ranta on pelkkää hiekkaa, ja korkeus, jossa kasvillisuus on vallannut maan. */
export const SAND_TOP = 0.6;
export const GRASS_LINE = 1.5;

/**
 * Maaston pohjaväri: korkeus, jyrkkyys, laajat sävylaikut ja alueiden sävyt. Hiekan ja ruohon
 * tarkka raja sekä vesiraja piirretään varjostimessa, koska verteksit ovat siihen liian harvassa.
 * Palauttaa valoläikkien voimakkuuden (alueen `dapple`).
 */
export function terrainColor(
  p: TerrainPalette, t: TerrainConfig, tints: readonly GroundTint[], x: number, z: number, height: number, normalY: number, out: Rgb,
): number {
  const patches = fbm(t.seed + 211, x / 38, z / 38, 2) * t.detail.variation;
  if (height < 0) {
    mix(p.seabed, p.deep, smoothstep(3, t.seaFloor.depth * 1.5, -height) * 0.6, out);
    mix(out, p.deep, smoothstep(0.1, 0.5, patches) * 0.3 * smoothstep(1, 5, -height), out);
  } else {
    out.r = p.grass.r * (1 + patches * 0.75);
    out.g = p.grass.g * (1 + patches * 0.45);
    out.b = p.grass.b * (1 - patches * 0.3);
    const steep = smoothstep(0.88, 0.72, normalY);
    mix(out, p.rock, steep, out);
  }

  let dapple = 0;
  for (const tint of tints) {
    const dx = x - tint.center[0];
    const dz = z - tint.center[1];
    const d = Math.sqrt(dx * dx + dz * dz) / tint.radius;
    if (d > 1.2) continue;
    const inside = 1 - smoothstep(0.78, 1, d + patches * 0.25);
    mix(out, tint.color, tint.strength * inside, out);
    dapple = Math.max(dapple, tint.dapple * inside);
  }

  if (height >= 0) {
    const k = smoothstep(SAND_TOP, 1, height);
    const sandShade = 1 + patches * 0.12;
    out.r = p.sand.r * sandShade * (1 - k) + out.r * k;
    out.g = p.sand.g * sandShade * (1 - k) + out.g * k;
    out.b = p.sand.b * sandShade * (1 - k) + out.b * k;
  }
  return dapple;
}

/** Etäisyys saaren keskeltä, jonka takana meri on kaikkialla täydessä syvyydessään. */
export function shoreExtent(t: TerrainConfig): number {
  return t.island.radius * (1 + t.island.coastNoise) + t.seaFloor.shelfWidth;
}
