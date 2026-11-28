import type { ChunkRequest, ChunkResult } from './chunk-protocol.ts';
import { terrainColor, terrainHeight, terrainPalette, type Rgb } from './terrain.ts';
import { scatterChunk } from '../vegetation/scatter.ts';

const SKIRT_DEPTH = 3;

function buildChunk(req: ChunkRequest): ChunkResult {
  const { cx, cz, size, segments: n, terrain } = req;
  const palette = terrainPalette(terrain);
  const step = size / n;
  const ox = cx * size;
  const oz = cz * size;
  const gridVerts = (n + 1) * (n + 1);
  const skirtVerts = 4 * n;
  const vertexCount = gridVerts + skirtVerts;

  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 4);
  const color: Rgb = { r: 0, g: 0, b: 0 };
  const eps = Math.max(0.5, step * 0.5);
  let minY = Infinity;
  let maxY = -Infinity;

  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const lx = i * step;
      const lz = j * step;
      const wx = ox + lx;
      const wz = oz + lz;
      const h = terrainHeight(terrain, wx, wz);
      const hx = terrainHeight(terrain, wx + eps, wz) - terrainHeight(terrain, wx - eps, wz);
      const hz = terrainHeight(terrain, wx, wz + eps) - terrainHeight(terrain, wx, wz - eps);
      let nx = -hx, ny = 2 * eps, nz = -hz;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx /= len; ny /= len; nz /= len;

      const v = (j * (n + 1) + i) * 3;
      positions[v] = lx; positions[v + 1] = h; positions[v + 2] = lz;
      normals[v] = nx; normals[v + 1] = ny; normals[v + 2] = nz;
      const c = (j * (n + 1) + i) * 4;
      colors[c + 3] = terrainColor(palette, terrain, req.ground, wx, wz, h - req.waterLevel, ny, color);
      colors[c] = color.r; colors[c + 1] = color.g; colors[c + 2] = color.b;
      if (h < minY) minY = h;
      if (h > maxY) maxY = h;
    }
  }

  // Helmat (skirt) piilottavat raot eri tarkkuuksilla piirrettyjen lohkojen välissä.
  const perimeter: number[] = [];
  for (let i = 0; i < n; i++) perimeter.push(i);
  for (let j = 0; j < n; j++) perimeter.push(j * (n + 1) + n);
  for (let i = n; i > 0; i--) perimeter.push(n * (n + 1) + i);
  for (let j = n; j > 0; j--) perimeter.push(j * (n + 1));
  perimeter.forEach((src, k) => {
    const s = src * 3;
    const d = (gridVerts + k) * 3;
    positions[d] = positions[s]; positions[d + 1] = positions[s + 1] - SKIRT_DEPTH; positions[d + 2] = positions[s + 2];
    for (let c = 0; c < 3; c++) normals[d + c] = normals[s + c];
    for (let c = 0; c < 4; c++) colors[(gridVerts + k) * 4 + c] = colors[src * 4 + c];
  });

  const indexCount = n * n * 6 + perimeter.length * 12;
  const indices = vertexCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
  let p = 0;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      const b = a + n + 1;
      const c = a + 1;
      const d = b + 1;
      indices[p++] = a; indices[p++] = b; indices[p++] = c;
      indices[p++] = c; indices[p++] = b; indices[p++] = d;
    }
  }
  for (let k = 0; k < perimeter.length; k++) {
    const a = perimeter[k];
    const b = perimeter[(k + 1) % perimeter.length];
    const sa = gridVerts + k;
    const sb = gridVerts + ((k + 1) % perimeter.length);
    // Molemmat kiertosuunnat, jotta helma näkyy kummalta puolelta tahansa.
    indices[p++] = a; indices[p++] = sa; indices[p++] = b;
    indices[p++] = b; indices[p++] = sa; indices[p++] = sb;
    indices[p++] = a; indices[p++] = b; indices[p++] = sa;
    indices[p++] = b; indices[p++] = sb; indices[p++] = sa;
  }

  const plants = req.vegetation ? scatterChunk(cx, cz, size, terrain, req.waterLevel, req.vegetation) : null;
  return { id: req.id, positions, normals, colors, indices, minY: minY - SKIRT_DEPTH, maxY, surfaceMinY: minY, plants };
}

const scope = self as unknown as {
  onmessage: (event: MessageEvent<ChunkRequest>) => void;
  postMessage(message: ChunkResult, transfer: Transferable[]): void;
};

scope.onmessage = (event) => {
  const result = buildChunk(event.data);
  const transfer: Transferable[] = [result.positions.buffer, result.normals.buffer, result.colors.buffer, result.indices.buffer];
  for (const p of result.plants ?? []) transfer.push(p.matrices.buffer, p.colors.buffer);
  scope.postMessage(result, transfer);
};
