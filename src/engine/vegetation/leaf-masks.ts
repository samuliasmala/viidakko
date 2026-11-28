import { DataTexture, LinearFilter, RGBAFormat } from 'three/webgpu';

const SIZE = 128;

/**
 * Lehtien muotokuvat cutout-tilaan. Piirretään koodissa, joten tiedostoja ei tarvita.
 * Kuvan keskikohta on aina näkyvä: rungot ja varret käyttävät sitä.
 */
export function createLeafMask(kind: 'leaf' | 'cluster'): DataTexture {
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = (x + 0.5) / SIZE;
      const v = (y + 0.5) / SIZE;
      const inside = kind === 'leaf' ? leaf(u, v) : cluster(u, v);
      const i = (y * SIZE + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = inside ? 255 : 0;
    }
  }
  const texture = new DataTexture(data, SIZE, SIZE, RGBAFormat);
  texture.magFilter = LinearFilter;
  // Ei mipmappeja: keskiarvoistettu läpinäkyvyys ohentaisi kaukaiset lehdet olemattomiin.
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** Suikeahko lehti: leveys kasvaa tyvestä keskelle ja kapenee kärkeen. */
function leaf(u: number, v: number): boolean {
  const half = 0.5 * Math.sqrt(Math.max(0, 4 * v * (1 - v))) * (1 - 0.25 * v);
  const serration = 0.03 * Math.abs(Math.sin(v * 40));
  return Math.abs(u - 0.5) < half - serration;
}

/** Lehtimöykky: monen pyöreän lehtiryppään yhdistelmä. */
const BLOBS: [number, number, number][] = [
  [0.5, 0.5, 0.3], [0.28, 0.38, 0.2], [0.72, 0.36, 0.2], [0.32, 0.7, 0.19],
  [0.68, 0.7, 0.2], [0.5, 0.2, 0.17], [0.5, 0.82, 0.15], [0.16, 0.56, 0.13], [0.84, 0.54, 0.13],
];

function cluster(u: number, v: number): boolean {
  return BLOBS.some(([cx, cy, r]) => (u - cx) ** 2 + (v - cy) ** 2 < r * r);
}
