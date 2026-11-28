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
    grass: hexColor,
    rock: hexColor,
    seabed: hexColor,
    deep: hexColor,
  }),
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
    }),
    ambient: z.strictObject({ sky: hexColor, ground: hexColor, intensity: z.number().min(0) }),
  }),
  water: z.strictObject({
    level: z.number(),
    shallowColor: hexColor,
    deepColor: hexColor,
    surfaceFromBelow: hexColor,
    underwaterFog: hexColor,
    visibility: positive,
    waveHeight: z.number().min(0).max(2),
  }),
  viewpoints: z.array(viewpointSchema).max(9),
  regions: z.array(regionRefSchema),
  bench: z.strictObject({
    duration: positive,
    route: z.array(vec3).min(2),
  }),
});

export const regionSchema = z.strictObject({
  name: z.string().min(1),
  seed: z.number().int(),
});

export type WorldConfig = z.infer<typeof worldSchema>;
export type TerrainConfig = z.infer<typeof terrainSchema>;
export type RegionConfig = z.infer<typeof regionSchema>;
export type Viewpoint = z.infer<typeof viewpointSchema>;
