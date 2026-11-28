import type { TerrainConfig } from '../content/schema.ts';
import type { GroundTint } from './terrain.ts';

/** Yhden alueen kasvisäännöt valmiiksi laskettuina workerille. */
export interface VegetationLayer {
  center: [number, number];
  radius: number;
  rules: {
    plant: string;
    /** Säännön oma siemen: kasvin nimestä ja järjestysnumerosta, ei paikasta listassa. */
    seed: number;
    /** Kasveja sataa neliömetriä kohden täydellä tiheydellä (säännön tiheys × kasvin perustiheys). */
    perHundred: number;
    heightMin: number;
    heightMax: number;
    maxSlope: number;
    scaleMin: number;
    scaleMax: number;
    clustering: number;
    colorVariation: number;
  }[];
}

export interface ChunkRequest {
  id: number;
  cx: number;
  cz: number;
  size: number;
  segments: number;
  terrain: TerrainConfig;
  waterLevel: number;
  /** Lohkoon osuvien alueiden maan sävyt. */
  ground: GroundTint[];
  /** null = kasvit ovat jo ajan tasalla, lasketaan vain maasto. */
  vegetation: VegetationLayer[] | null;
}

/**
 * Yhden kasvilajin yksilöt lohkossa. Järjestetty satunnaisen sijaluvun mukaan, joten
 * mikä tahansa alkuosa on tasainen otos: kevyempi taso näyttää alusta osan, samoilla paikoilla.
 */
export interface PlantInstances {
  plant: string;
  matrices: Float32Array;
  colors: Float32Array;
  minY: number;
  maxY: number;
  maxScale: number;
}

export interface ChunkResult {
  id: number;
  positions: Float32Array;
  normals: Float32Array;
  /** Neljä lukua verteksiä kohden: väri ja valoläikkien voimakkuus. */
  colors: Float32Array;
  indices: Uint16Array | Uint32Array;
  minY: number;
  maxY: number;
  /** Maanpinnan matalin kohta ilman lohkon helmoja. */
  surfaceMinY: number;
  plants: PlantInstances[] | null;
}
