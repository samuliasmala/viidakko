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
  /** Osuus kasveista, jotka piirretään (1 = kaikki). Kevyempi taso näyttää osan samoista kasveista. */
  vegetationDensity: number;
  /** Kerroin kasvien omalle piirtoetäisyydelle. */
  vegetationDistance: number;
  /** Kasvimallien tarkkuus 0–2. */
  plantDetail: number;
  /** Lehtien tekotapa. Valitaan mittaamalla, ks. `?leaves=solid|cutout`. */
  leafStyle: 'solid' | 'cutout';
  /** Pintakuvioiden suodatus viistossa kulmassa (1 = pois). */
  anisotropy: number;
  /** Maaston pintakuvion kerrokset: 1 = yksi näyte, 3 = myös lähikuvio. */
  surfaceDetail: 1 | 2 | 3;
  /** Valon väreily veden alla: 1 = kaksi näytettä (kasveissa vertekseittäin), 2 = lisäksi laaja vaihtelu, 3 = värien hajonta. */
  causticsDetail: 1 | 2 | 3;
  /** Vedenpinnan väreet ja kimallus: kerrosten määrä. */
  waterDetail: 1 | 2 | 3;
  /** Rantaviivan syvyyskartan koko pikseleinä. */
  shoreMapSize: number;
  /** Pilvien kerrokset: 1 = muoto yhdestä näytteestä, 2 = myös varjostus, 3 = myös hienot reunat. */
  cloudDetail: 1 | 2 | 3;
  /** Valonsäteet veden alla: kerrosten määrä (0 = ei säteitä). */
  lightShafts: 0 | 1 | 2;
  /** Vedessä leijuvien hiukkasten enimmäismäärä (0 = ei hiukkasia). */
  particleBudget: number;
  /** Hehku kirkkaiden kohtien ympärillä jälkikäsittelynä (0 = ei jälkikäsittelyä). */
  bloom: number;
  /** Kuvan reunojen tummennus jälkikäsittelynä. Vaikuttaa vain, kun `bloom` > 0. */
  vignette: number;
}

export const PROFILES: Record<QualityLevel, QualityProfile> = {
  low: {
    level: 'low', targetFps: 30, maxPixelRatio: 1.5, minRenderScale: 0.5, antialias: false,
    viewDistance: 220, minDistanceScale: 0.6, terrainSegments: 24, terrainLodSteps: [0.45],
    underwaterVisibility: 0.8, waterSegments: 24, shadows: false, shadowMapSize: 0, shadowRadius: 0,
    vegetationDensity: 0.3, vegetationDistance: 0.6, plantDetail: 0, leafStyle: 'solid',
    anisotropy: 1, surfaceDetail: 1, causticsDetail: 1, waterDetail: 1, shoreMapSize: 256, cloudDetail: 1,
    lightShafts: 0, particleBudget: 0, bloom: 0, vignette: 0,
  },
  medium: {
    level: 'medium', targetFps: 30, maxPixelRatio: 2, minRenderScale: 0.55, antialias: false,
    viewDistance: 320, minDistanceScale: 0.6, terrainSegments: 32, terrainLodSteps: [0.35, 0.7],
    underwaterVisibility: 0.9, waterSegments: 40, shadows: false, shadowMapSize: 0, shadowRadius: 0,
    vegetationDensity: 0.5, vegetationDistance: 0.8, plantDetail: 1, leafStyle: 'solid',
    anisotropy: 2, surfaceDetail: 2, causticsDetail: 1, waterDetail: 2, shoreMapSize: 256, cloudDetail: 2,
    lightShafts: 0, particleBudget: 200, bloom: 0, vignette: 0,
  },
  high: {
    level: 'high', targetFps: 60, maxPixelRatio: 2, minRenderScale: 0.6, antialias: true,
    viewDistance: 450, minDistanceScale: 0.6, terrainSegments: 48, terrainLodSteps: [0.25, 0.5],
    underwaterVisibility: 1, waterSegments: 64, shadows: true, shadowMapSize: 2048, shadowRadius: 40,
    vegetationDensity: 0.75, vegetationDistance: 1, plantDetail: 1, leafStyle: 'solid',
    anisotropy: 4, surfaceDetail: 2, causticsDetail: 2, waterDetail: 2, shoreMapSize: 512, cloudDetail: 2,
    lightShafts: 1, particleBudget: 600, bloom: 0.3, vignette: 0.25,
  },
  ultra: {
    level: 'ultra', targetFps: 60, maxPixelRatio: 2, minRenderScale: 0.7, antialias: true,
    viewDistance: 650, minDistanceScale: 0.6, terrainSegments: 64, terrainLodSteps: [0.15, 0.3, 0.6],
    underwaterVisibility: 1.25, waterSegments: 96, shadows: true, shadowMapSize: 4096, shadowRadius: 60,
    vegetationDensity: 1, vegetationDistance: 1.4, plantDetail: 2, leafStyle: 'solid',
    anisotropy: 8, surfaceDetail: 3, causticsDetail: 3, waterDetail: 3, shoreMapSize: 512, cloudDetail: 3,
    lightShafts: 2, particleBudget: 1600, bloom: 0.4, vignette: 0.3,
  },
};

export function isQualityLevel(value: string | null): value is QualityLevel {
  return value !== null && (QUALITY_LEVELS as readonly string[]).includes(value);
}
