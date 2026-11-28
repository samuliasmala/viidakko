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

/** Maaston väri korkeuden ja jyrkkyyden (normaalin y-komponentti) mukaan. */
export function terrainColor(p: TerrainPalette, seaDepth: number, height: number, normalY: number, out: Rgb): Rgb {
  if (height < 0) return mix(p.seabed, p.deep, smoothstep(3, seaDepth * 1.5, -height) * 0.6, out);
  mix(p.sand, p.grass, smoothstep(1.0, 2.2, height), out);
  const steep = smoothstep(0.85, 0.7, normalY);
  return mix(out, p.rock, steep * smoothstep(0.5, 2.5, height), out);
}
