// Tarkistaa kaikki sisältötiedostot samoilla säännöillä kuin selain.
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { formatErrors, parseContent } from '../src/engine/content/parse.ts';

async function listJson(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(entries.map((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return listJson(path);
    return e.name.endsWith('.json') ? [path] : [];
  }));
  return files.flat();
}

const files = {};
const errors = [];
for (const path of await listJson('content')) {
  const key = relative('.', path).split('\\').join('/');
  try {
    files[key] = JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    errors.push({ file: key, field: '(koko tiedosto)', message: `Ei ole kelvollista JSONia: ${error.message}` });
  }
}

const result = parseContent(files);
if (!result.ok) errors.push(...result.errors);
if (errors.length) {
  console.error(`Sisällössä on virheitä:\n\n${formatErrors(errors)}`);
  process.exit(1);
}
console.log(`Sisältö kunnossa: ${Object.keys(files).length} tiedostoa.`);
