import { parseContent, type ParseResult } from './parse.ts';

const files = import.meta.glob('/content/**/*.json', { eager: true, import: 'default' });

export function readContent(): ParseResult {
  const byPath: Record<string, unknown> = {};
  for (const [path, data] of Object.entries(files)) byPath[path.slice(1)] = data;
  return parseContent(byPath);
}

type Listener = (result: ParseResult) => void;

// Kuuntelijat ovat globaalissa, koska HMR korvaa tämän moduulin uudella.
const listeners: Set<Listener> = ((globalThis as { __contentListeners?: Set<Listener> }).__contentListeners ??= new Set());

export function onContentChange(listener: Listener): void {
  listeners.add(listener);
}

if (import.meta.hot) {
  import.meta.hot.accept((next) => {
    if (!next) return;
    const result = (next as unknown as { readContent: () => ParseResult }).readContent();
    for (const listener of listeners) listener(result);
  });
}
