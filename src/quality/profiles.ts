export const QUALITY_LEVELS = ['low', 'medium', 'high', 'ultra'] as const;
export type QualityLevel = (typeof QUALITY_LEVELS)[number];

export interface QualityProfile {
  level: QualityLevel;
  /** Säädin pyrkii pitämään vähintään tämän kuvataajuuden. */
  targetFps: number;
  /** Pikselitiheyden yläraja (laitteen oma tiheys rajataan tähän). */
  maxPixelRatio: number;
  /** Säädin saa laskea resoluution tähän osuuteen. */
  minRenderScale: number;
  antialias: boolean;
  /** Piirtoetäisyys metreinä. Sumu peittää reunan. */
  viewDistance: number;
  /** Säädin saa lyhentää piirtoetäisyyttä tähän osuuteen. */
  minDistanceScale: number;
  /** Maastolohkon tarkkuus lähellä (ruutuja sivulla). */
  terrainSegments: number;
  /** Etäisyydet (osuutena piirtoetäisyydestä), joiden jälkeen maaston tarkkuus puolittuu. */
  terrainLodSteps: readonly number[];
  /** Kerroin veden alla näkyvyydelle (sisällön `water.visibility`). */
  underwaterVisibility: number;
  waterSegments: number;
  shadows: boolean;
  shadowMapSize: number;
  /** Varjojen alue kulkijan ympärillä metreinä. */
  shadowRadius: number;
}

export const PROFILES: Record<QualityLevel, QualityProfile> = {
  low: {
    level: 'low', targetFps: 30, maxPixelRatio: 1.5, minRenderScale: 0.5, antialias: false,
    viewDistance: 220, minDistanceScale: 0.6, terrainSegments: 24, terrainLodSteps: [0.45],
    underwaterVisibility: 0.8, waterSegments: 24, shadows: false, shadowMapSize: 0, shadowRadius: 0,
  },
  medium: {
    level: 'medium', targetFps: 30, maxPixelRatio: 2, minRenderScale: 0.55, antialias: false,
    viewDistance: 320, minDistanceScale: 0.6, terrainSegments: 32, terrainLodSteps: [0.35, 0.7],
    underwaterVisibility: 0.9, waterSegments: 40, shadows: false, shadowMapSize: 0, shadowRadius: 0,
  },
  high: {
    level: 'high', targetFps: 60, maxPixelRatio: 2, minRenderScale: 0.6, antialias: true,
    viewDistance: 450, minDistanceScale: 0.6, terrainSegments: 48, terrainLodSteps: [0.25, 0.5],
    underwaterVisibility: 1, waterSegments: 64, shadows: true, shadowMapSize: 2048, shadowRadius: 40,
  },
  ultra: {
    level: 'ultra', targetFps: 60, maxPixelRatio: 2, minRenderScale: 0.7, antialias: true,
    viewDistance: 650, minDistanceScale: 0.6, terrainSegments: 64, terrainLodSteps: [0.15, 0.3, 0.6],
    underwaterVisibility: 1.25, waterSegments: 96, shadows: true, shadowMapSize: 4096, shadowRadius: 60,
  },
};

export function isQualityLevel(value: string | null): value is QualityLevel {
  return value !== null && (QUALITY_LEVELS as readonly string[]).includes(value);
}
