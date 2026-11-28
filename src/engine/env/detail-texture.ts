import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from 'three/webgpu';
import { hash2 } from '../world/noise.ts';

const SIZE = 256;
const TAU = Math.PI * 2;

/** Arvokohina, joka toistuu saumattomasti `period` ruudun välein. */
function tileNoise(seed: number, x: number, y: number, period: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const x0 = ix % period;
  const y0 = iy % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const top = hash2(seed, x0, y0) * (1 - ux) + hash2(seed, x1, y0) * ux;
  const bottom = hash2(seed, x0, y1) * (1 - ux) + hash2(seed, x1, y1) * ux;
  return top * (1 - uy) + bottom * uy;
}

function tileFbm(seed: number, u: number, v: number, cells: number, octaves: number): number {
  let sum = 0;
  let amplitude = 0.5;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(seed + i * 131, u * cells, v * cells, cells) * amplitude;
    norm += amplitude;
    amplitude *= 0.5;
    cells *= 2;
  }
  return sum / norm;
}

/** Veden pohjaan heijastama valoverkko. Jaksollinen, koska kaikki termit ovat 2π-jaksoisia. */
function caustic(u: number, v: number): number {
  const px = u * TAU;
  const py = v * TAU;
  let ix = px;
  let iy = py;
  let c = 0;
  for (let n = 1; n <= 5; n++) {
    const t = 23 * (1 - 3.5 / n);
    const nx = px + Math.cos(t - ix) + Math.sin(t + iy);
    const ny = py + Math.sin(t - iy) + Math.cos(t + ix);
    ix = nx;
    iy = ny;
    const s = Math.sin(ix + t);
    const k = Math.cos(iy + t);
    c += Math.abs(s * k) / (1.25 * Math.sqrt(s * s + k * k) + 1e-4);
  }
  return Math.abs(1.17 - (c / 5) ** 1.4) ** 8;
}

/** Venyttää kanavan niin, että keskiarvo on 0,5 ja `spread` keskihajontaa mahtuu välille 0–1. */
function normalize(values: Float32Array, spread: number): void {
  let mean = 0;
  for (const v of values) mean += v;
  mean /= values.length;
  let variance = 0;
  for (const v of values) variance += (v - mean) ** 2;
  const scale = 0.5 / (spread * Math.sqrt(variance / values.length));
  for (let i = 0; i < values.length; i++) values[i] = Math.min(1, Math.max(0, 0.5 + (values[i] - mean) * scale));
}

/**
 * Yksi pieni saumaton kuva kaikille pintakuvioille, jotta varjostimet selviävät muutamalla näytteellä.
 * R = laikut, G = hieno rae, B = valoverkko, A = pilvimäinen kohina.
 */
export function createDetailTexture(): DataTexture {
  const count = SIZE * SIZE;
  const channels = [new Float32Array(count), new Float32Array(count), new Float32Array(count), new Float32Array(count)];
  let brightest = 0;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const v = y / SIZE;
      const i = y * SIZE + x;
      channels[0][i] = tileFbm(11, u, v, 6, 4);
      channels[1][i] = tileFbm(47, u, v, 16, 3);
      channels[2][i] = caustic(u, v);
      channels[3][i] = tileFbm(83, u, v, 3, 5);
      brightest = Math.max(brightest, channels[2][i]);
    }
  }
  normalize(channels[0], 2.2);
  normalize(channels[1], 2.2);
  normalize(channels[3], 2.2);
  const data = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < 4; c++) data[i * 4 + c] = 255 * (c === 2 ? channels[2][i] / brightest : channels[c][i]);
  }
  const texture = new DataTexture(data, SIZE, SIZE, RGBAFormat);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
