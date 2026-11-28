import type { TerrainConfig } from '../content/schema.ts';

export interface ChunkRequest {
  id: number;
  cx: number;
  cz: number;
  size: number;
  segments: number;
  terrain: TerrainConfig;
}

export interface ChunkResult {
  id: number;
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint16Array | Uint32Array;
  minY: number;
  maxY: number;
}
