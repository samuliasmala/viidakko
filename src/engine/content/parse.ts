import { z } from 'zod';
import { regionSchema, worldSchema, type RegionConfig, type WorldConfig } from './schema.ts';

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

  const regions = new Map<string, RegionConfig>();
  for (const [path, data] of Object.entries(files)) {
    const match = /^content\/regions\/([^/]+)\.json$/.exec(path);
    if (!match) continue;
    const result = regionSchema.safeParse(data);
    if (result.success) regions.set(match[1], result.data);
    else errors.push(...issuesToErrors(path, result.error));
  }

  if (worldResult.success) {
    worldResult.data.regions.forEach((ref, i) => {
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
  return { ok: true, content: { world: worldResult.data, regions } };
}

export function formatErrors(errors: ContentError[]): string {
  const byFile = new Map<string, string[]>();
  for (const e of errors) byFile.set(e.file, [...(byFile.get(e.file) ?? []), `  kenttä ${e.field}: ${e.message}`]);
  return [...byFile].map(([file, lines]) => `${file}\n${lines.join('\n')}`).join('\n\n');
}
