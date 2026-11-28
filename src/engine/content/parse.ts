import { z } from 'zod';
import { plantSchema, regionSchema, worldSchema, type PlantConfig, type RegionConfig, type WorldConfig } from './schema.ts';

z.config(z.locales.fi());
z.config({
  customError: (issue) => {
    if (issue.code !== 'invalid_type') return undefined;
    const got = issue.input === undefined ? 'puuttuu' : `nyt ${typeName(issue.input)}`;
    return `Pitäisi olla ${TYPE_NAMES[issue.expected] ?? issue.expected} (${got})`;
  },
});

const TYPE_NAMES: Record<string, string> = {
  number: 'luku', string: 'teksti', boolean: 'true tai false', array: 'lista [ ]', object: 'ryhmä { }', tuple: 'lista [ ]',
};

function typeName(value: unknown): string {
  if (Array.isArray(value)) return 'lista';
  if (value === null) return 'null';
  const t = typeof value;
  return t === 'number' ? 'luku' : t === 'string' ? 'teksti' : t === 'boolean' ? 'true/false' : t === 'object' ? 'ryhmä' : t;
}

export interface Content {
  world: WorldConfig;
  regions: Map<string, RegionConfig>;
  plants: Map<string, PlantConfig>;
}

export interface ContentError {
  file: string;
  field: string;
  message: string;
}

export type ParseResult = { ok: true; content: Content } | { ok: false; errors: ContentError[] };

const WORLD_FILE = 'content/world.json';

function issuesToErrors(file: string, error: z.ZodError): ContentError[] {
  return error.issues.map((issue) => ({
    file,
    field: issue.path.length ? issue.path.join('.') : '(koko tiedosto)',
    message: issue.message,
  }));
}

/** files: polku (esim. "content/regions/ranta.json") → tiedoston JSON-sisältö */
export function parseContent(files: Record<string, unknown>): ParseResult {
  const errors: ContentError[] = [];

  const worldResult = worldSchema.safeParse(files[WORLD_FILE]);
  if (files[WORLD_FILE] === undefined) {
    return { ok: false, errors: [{ file: WORLD_FILE, field: '(koko tiedosto)', message: 'Tiedosto puuttuu' }] };
  }
  if (!worldResult.success) errors.push(...issuesToErrors(WORLD_FILE, worldResult.error));

  const regions = parseFolder(files, 'regions', regionSchema, errors);
  const plants = parseFolder(files, 'plants', plantSchema, errors);

  for (const [id, region] of regions) {
    region.vegetation.forEach((rule, i) => {
      if (plants.has(rule.plant)) return;
      errors.push({
        file: `content/regions/${id}.json`,
        field: `vegetation.${i}.plant`,
        message: `Kasvia "${rule.plant}" ei löydy. Luo tiedosto content/plants/${rule.plant}.json tai korjaa nimi.`,
      });
    });
  }

  if (worldResult.success) {
    const seen = new Set<string>();
    worldResult.data.regions.forEach((ref, i) => {
      if (seen.has(ref.id)) {
        errors.push({ file: WORLD_FILE, field: `regions.${i}.id`, message: `Alue "${ref.id}" on listassa kahdesti.` });
      }
      seen.add(ref.id);
      if (!regions.has(ref.id) && !errors.some((e) => e.file === `content/regions/${ref.id}.json`)) {
        errors.push({
          file: WORLD_FILE,
          field: `regions.${i}.id`,
          message: `Aluetta "${ref.id}" ei löydy. Luo tiedosto content/regions/${ref.id}.json tai korjaa nimi.`,
        });
      }
    });
  }

  if (errors.length || !worldResult.success) return { ok: false, errors };
  return { ok: true, content: { world: worldResult.data, regions, plants } };
}

function parseFolder<T>(files: Record<string, unknown>, folder: string, schema: z.ZodType<T>, errors: ContentError[]): Map<string, T> {
  const out = new Map<string, T>();
  const pattern = new RegExp(`^content/${folder}/([^/]+)\\.json$`);
  for (const [path, data] of Object.entries(files)) {
    const match = pattern.exec(path);
    if (!match) continue;
    const result = schema.safeParse(data);
    if (result.success) out.set(match[1], result.data);
    else errors.push(...issuesToErrors(path, result.error));
  }
  return out;
}

export function formatErrors(errors: ContentError[]): string {
  const byFile = new Map<string, string[]>();
  for (const e of errors) byFile.set(e.file, [...(byFile.get(e.file) ?? []), `  kenttä ${e.field}: ${e.message}`]);
  return [...byFile].map(([file, lines]) => `${file}\n${lines.join('\n')}`).join('\n\n');
}
