import { z } from 'zod';

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Väri pitää antaa muodossa #rrggbb, esim. #4fa3e0');
const vec2 = z.tuple([z.number(), z.number()]);
const vec3 = z.tuple([z.number(), z.number(), z.number()]);
const positive = z.number().positive();
const fraction = z.number().min(0).max(1);

const terrainSchema = z.strictObject({
  seed: z.number().int(),
  island: z.strictObject({
    center: vec2,
    radius: positive,
    height: positive,
    coastNoise: fraction,
    beachWidth: positive,
  }),
  hills: z.strictObject({ scale: positive, height: z.number().min(0) }),
  seaFloor: z.strictObject({
    depth: positive,
    shelfWidth: positive,
    duneScale: positive,
    duneHeight: z.number().min(0),
  }),
  colors: z.strictObject({
    sand: hexColor,
    /** Kostea hiekka vesirajassa. */
    wetSand: hexColor.default('#c2a468'),
    grass: hexColor,
    rock: hexColor,
    seabed: hexColor,
    deep: hexColor,
  }),
  /** Maan pintakuvio: laikkujen koko metreinä ja voimakkuus (0 = tasainen väri). */
  detail: z.strictObject({
    scale: positive.default(9),
    contrast: fraction.default(0.14),
    /** Laajojen sävyvaihteluiden voimakkuus. */
    variation: fraction.default(0.5),
  }).prefault({}),
});

const viewpointSchema = z.strictObject({
  name: z.string().min(1),
  position: vec3,
  heading: z.number(),
  pitch: z.number().min(-90).max(90).default(0),
});

const regionRefSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/, 'Alueen nimessä saa olla vain pieniä kirjaimia a–z, numeroita ja viivoja'),
  center: vec2,
  radius: positive,
});

export const worldSchema = z.strictObject({
  chunkSize: z.number().min(16).max(256),
  bounds: z.strictObject({ radius: positive }),
  spawn: z.strictObject({ position: vec2, heading: z.number() }),
  terrain: terrainSchema,
  sky: z.strictObject({
    zenith: hexColor,
    horizon: hexColor,
    sun: z.strictObject({
      direction: vec3.refine(([x, y, z]) => x * x + y * y + z * z > 0, 'Suunta ei voi olla [0, 0, 0]'),
      color: hexColor,
      intensity: z.number().min(0),
      /** Auringon kehrän koko asteina ja sitä ympäröivän hehkun voimakkuus. */
      size: z.number().min(0).max(20).default(2.2),
      glow: z.number().min(0).max(2).default(0.5),
    }),
    ambient: z.strictObject({ sky: hexColor, ground: hexColor, intensity: z.number().min(0) }),
    clouds: z.strictObject({
      color: hexColor.default('#ffffff'),
      shade: hexColor.default('#b9cfe6'),
      /** Kuinka suuren osan taivaasta pilvet peittävät (0 = pilvetön). */
      cover: fraction.default(0.35),
      /** Pilvien koko: suurempi luku = isommat pilvet. */
      scale: positive.default(1),
      speed: z.number().min(0).default(1),
    }).prefault({}),
  }),
  water: z.strictObject({
    level: z.number(),
    shallowColor: hexColor,
    deepColor: hexColor,
    surfaceFromBelow: hexColor,
    underwaterFog: hexColor,
    visibility: positive,
    waveHeight: z.number().min(0).max(2),
    foamColor: hexColor.default('#ffffff'),
    /** Syvyys metreinä, jossa matalan veden väri on vaihtunut syvän väriksi. */
    depthFade: positive.default(9),
    /** Syvyys metreinä, jossa pohja ei enää näy pinnan läpi. */
    clarity: positive.default(5),
    /** Rantavaahdon vyöhykkeen leveys rantaviivasta metreinä (0 = ei vaahtoa). */
    foamWidth: z.number().min(0).max(30).default(5),
    /** Valon väreily pohjassa. `scale` on kuvion koko metreinä, `depth` syvyys, johon se yltää. */
    caustics: z.strictObject({
      strength: z.number().min(0).max(4).default(1),
      scale: positive.default(12),
      speed: z.number().min(0).default(1),
      depth: positive.default(30),
    }).prefault({}),
    /** Vedessä leijuvat hiukkaset: suhteellinen määrä (profiili antaa enimmäismäärän) ja väri. */
    particles: z.strictObject({
      amount: fraction.default(0.7),
      color: hexColor.default('#dff6ff'),
    }).prefault({}),
    /** Veden alla näkyvien valonsäteiden voimakkuus (näkyvät vain tasoilla, joiden profiili sallii ne). */
    lightShafts: z.number().min(0).max(3).default(1),
  }),
  viewpoints: z.array(viewpointSchema).max(9),
  regions: z.array(regionRefSchema),
  bench: z.strictObject({
    duration: positive,
    route: z.array(vec3).min(2),
  }),
});

const range = (min: number) => z.tuple([z.number().min(min), z.number().min(min)])
  .refine(([a, b]) => a <= b, 'Ensimmäinen luku ei saa olla suurempi kuin toinen');

const vegetationRuleSchema = z.strictObject({
  plant: z.string().min(1),
  /** Suhteellinen tiheys: 1 = kasvin oma perustiheys. */
  density: z.number().min(0).max(10),
  /** Sallittu korkeus merenpinnasta metreinä (negatiivinen = veden alla). */
  height: range(-1000),
  /** Suurin sallittu jyrkkyys: nousua metreinä yhtä vaakametriä kohden. */
  maxSlope: z.number().min(0).default(1),
  scale: range(0.01),
  /** 0 = tasaisesti, 1 = selviä ryhmiä ja aukkoja. */
  clustering: fraction.default(0),
});

export const regionSchema = z.strictObject({
  name: z.string().min(1),
  seed: z.number().int(),
  /** Maan sävy alueen sisällä, esim. tumma ja sammaleinen latvuston alla. */
  ground: z.strictObject({
    color: hexColor,
    strength: fraction.default(0.8),
    /** Valoläikät maassa (0 = ei läikkiä). Korvaa varjot tasoilla, joilla niitä ei lasketa. */
    dapple: fraction.default(0),
  }).optional(),
  vegetation: z.array(vegetationRuleSchema).default([]),
});

const plantBase = {
  name: z.string().min(1),
  colors: z.strictObject({ stem: hexColor, leaf: hexColor, tip: hexColor }),
  /** Vaihtelu yksilöiden välillä (0 = kaikki samanvärisiä). */
  colorVariation: fraction.default(0.1),
  sway: z.strictObject({ amount: z.number().min(0), speed: z.number().min(0) }),
  /** Kasveja sataa neliömetriä kohden täydellä tiheydellä. */
  baseDensity: z.number().positive().max(2000),
  /** Etäisyys metreinä, jonka jälkeen kasvi häviää (profiili antaa kertoimen). */
  drawDistance: positive,
  castShadow: z.boolean().default(false),
  /** Kuinka paljon valo kuultaa lehden läpi, kun aurinko on sen takana. */
  translucency: fraction.default(0.5),
  /** Vesikasvi: saa veden värin ja valon väreilyn eikä nouse pinnan yläpuolelle, vaan taipuu pintaa pitkin. */
  aquatic: z.boolean().default(false),
};

export const plantSchema = z.discriminatedUnion('shape', [
  z.strictObject({
    ...plantBase,
    shape: z.literal('kelp'),
    height: positive,
    blades: z.number().int().min(0).max(40),
    bladeLength: positive,
    bladeWidth: positive,
  }),
  z.strictObject({
    ...plantBase,
    shape: z.literal('rosette'),
    leaves: z.number().int().min(1).max(40),
    leafLength: positive,
    leafWidth: positive,
    /** Lehtien nousukulma asteina vaakatasosta. */
    lift: z.number().min(-30).max(90),
    /** Kuinka paljon lehden kärki painuu alas (osuutena lehden pituudesta). */
    droop: z.number().min(0).max(2),
  }),
  z.strictObject({
    ...plantBase,
    shape: z.literal('tree'),
    trunkHeight: positive,
    trunkRadius: positive,
    canopyRadius: positive,
    canopyHeight: z.number().min(0),
    clusters: z.number().int().min(1).max(80),
    clusterSize: positive,
  }),
]);

export type WorldConfig = z.infer<typeof worldSchema>;
export type TerrainConfig = z.infer<typeof terrainSchema>;
export type RegionConfig = z.infer<typeof regionSchema>;
export type VegetationRule = z.infer<typeof vegetationRuleSchema>;
export type PlantConfig = z.infer<typeof plantSchema>;
export type Viewpoint = z.infer<typeof viewpointSchema>;
