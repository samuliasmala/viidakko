import { CatmullRomCurve3, Vector3, type PerspectiveCamera, type WebGPURenderer } from 'three/webgpu';
import type { WorldConfig } from './content/schema.ts';
import { formatCount } from './hud.ts';

export interface BenchMeta {
  device: string;
  level: string;
  backend: string;
  gpu: string;
  leafStyle: string;
  renderScale: number;
  distanceScale: number;
}

const WARMUP_S = 3;
/** Reitti jaetaan näin moneen yhtä pitkään osuuteen, jotta hitaat kohdat erottuvat. */
const SECTIONS = 10;

/** Vakiolento `?bench=1`: lentää sisällön reitin, mittaa ja tallentaa tuloksen. */
export class Bench {
  done = false;
  private readonly curve: CatmullRomCurve3;
  private readonly duration: number;
  private readonly loops: number;
  private readonly times: Float32Array;
  private readonly point = new Vector3();
  private readonly ahead = new Vector3();
  private readonly meta: BenchMeta;
  private count = 0;
  private elapsed = -WARMUP_S;
  private maxDrawCalls = 0;
  private maxTriangles = 0;
  private progress = 0;
  private readonly sectionMs = new Float64Array(SECTIONS);
  private readonly sectionFrames = new Uint32Array(SECTIONS);

  constructor(world: WorldConfig, loops: number, meta: BenchMeta) {
    this.curve = new CatmullRomCurve3(world.bench.route.map((p) => new Vector3(...p)), false, 'centripetal');
    this.duration = world.bench.duration;
    this.loops = loops;
    this.meta = meta;
    this.times = new Float32Array(Math.ceil(this.duration * loops * 400));
  }

  /** Siirtää kameraa reitillä. Kutsutaan ennen piirtoa. */
  fly(dt: number, camera: PerspectiveCamera): void {
    if (this.done) return;
    this.elapsed += dt;
    const t = Math.max(0, this.elapsed) / this.duration % 1;
    this.progress = t;
    this.curve.getPointAt(t, this.point);
    this.curve.getPointAt(Math.min(1, t + 0.004), this.ahead);
    camera.position.copy(this.point);
    if (this.ahead.distanceToSquared(this.point) > 1e-6) camera.lookAt(this.ahead);
  }

  /** Kirjaa ruudun tiedot. Kutsutaan piirron jälkeen, jolloin piirtomäärät ovat ajan tasalla. */
  record(dtMs: number, renderer: WebGPURenderer): void {
    if (this.done || this.elapsed <= 0) return;
    const total = this.duration * this.loops;
    if (this.count < this.times.length) this.times[this.count++] = dtMs;
    const section = Math.min(SECTIONS - 1, Math.floor(this.progress * SECTIONS));
    this.sectionMs[section] += dtMs;
    this.sectionFrames[section]++;
    this.maxDrawCalls = Math.max(this.maxDrawCalls, renderer.info.render.drawCalls);
    this.maxTriangles = Math.max(this.maxTriangles, renderer.info.render.triangles);
    if (this.elapsed >= total) this.finish(renderer);
  }

  private finish(renderer: WebGPURenderer): void {
    this.done = true;
    const frames = Array.from(this.times.subarray(0, this.count)).sort((a, b) => a - b);
    const sum = frames.reduce((a, b) => a + b, 0);
    const pct = (p: number) => frames[Math.min(frames.length - 1, Math.floor(frames.length * p))];
    const canvas = renderer.domElement;
    const result = {
      date: new Date().toISOString(),
      ...this.meta,
      resolution: `${canvas.width}x${canvas.height}`,
      seconds: Math.round(this.duration * this.loops),
      frames: frames.length,
      avgFps: round((frames.length * 1000) / sum),
      low1Fps: round(1000 / pct(0.99)),
      p95Ms: round(pct(0.95)),
      sectionFps: Array.from(this.sectionFrames, (n, i) => round((n * 1000) / Math.max(1, this.sectionMs[i]))),
      maxDrawCalls: this.maxDrawCalls,
      maxTriangles: this.maxTriangles,
      userAgent: navigator.userAgent,
    };
    console.info('Vakiolennon tulos', result);
    showResult(result);
    if (import.meta.env.DEV) {
      fetch('/__bench', { method: 'POST', body: JSON.stringify(result) }).catch(() => {});
    }
  }
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}

function showResult(r: Record<string, string | number | number[]>): void {
  const el = document.createElement('pre');
  el.className = 'bench-result';
  el.textContent = [
    `Vakiolento valmis (${r.device || 'nimetön laite'})`,
    `${r.level} · ${r.backend} · ${r.resolution} · lehdet ${r.leafStyle}`,
    `keskimäärin ${r.avgFps} fps · hitain 1 % ${r.low1Fps} fps`,
    `95 % ruuduista alle ${r.p95Ms} ms`,
    `osuuksittain: ${(r.sectionFps as number[]).join(' · ')} fps`,
    `piirtokutsuja enintään ${r.maxDrawCalls} · kolmioita enintään ${formatCount(Number(r.maxTriangles))}`,
  ].join('\n');
  document.body.append(el);
}
