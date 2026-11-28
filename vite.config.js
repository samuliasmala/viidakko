import { appendFile, mkdir } from 'node:fs/promises';
import { defineConfig } from 'vite';

const TAILSCALE_HOSTS = ['claude-samuli', 'claude-samuli.tail7d7425.ts.net'];

/** Vakiolennon tulokset talteen tiedostoon bench/results.jsonl (vain kehityspalvelimella). */
function benchResults() {
  return {
    name: 'bench-results',
    configureServer(server) {
      server.middlewares.use('/__bench', (req, res) => {
        if (req.method !== 'POST') return void res.writeHead(405).end();
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', async () => {
          try {
            const line = JSON.stringify(JSON.parse(body));
            await mkdir('bench', { recursive: true });
            await appendFile('bench/results.jsonl', `${line}\n`);
            res.writeHead(204).end();
          } catch {
            res.writeHead(400).end();
          }
        });
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [benchResults()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    allowedHosts: TAILSCALE_HOSTS,
  },
  worker: { format: 'es' },
  // three/webgpu on yksinään noin 900 kt; varoitus ei kerro mitään uutta.
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
});
