import type { WebGPURenderer } from 'three/webgpu';

export interface HudStats {
  fps: number;
  frameMs: number;
  level: string;
  backend: string;
  renderScale: number;
  distanceScale: number;
  viewDistance: number;
  chunks: number;
  plants: number;
  leafStyle: string;
  mode: string;
  position: { x: number; y: number; z: number };
}

const REFRESH_MS = 500;

/** Mittarinäkymä (H). Päivittää tekstin kaksi kertaa sekunnissa. */
export class Hud {
  private readonly el: HTMLElement;
  private visible = false;
  private last = 0;

  constructor() {
    this.el = document.createElement('pre');
    this.el.className = 'hud';
    this.el.hidden = true;
    document.body.append(this.el);
  }

  toggle(): void {
    this.visible = !this.visible;
    this.el.hidden = !this.visible;
  }

  update(now: number, renderer: WebGPURenderer, s: HudStats): void {
    if (!this.visible || now - this.last < REFRESH_MS) return;
    this.last = now;
    const info = renderer.info;
    const mem = info.memory as unknown as { geometries: number; textures: number; total?: number };
    const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
    const lines = [
      `${s.fps.toFixed(0)} fps  (${s.frameMs.toFixed(1)} ms)`,
      `taso ${s.level}  ·  ${s.backend}`,
      `resoluutio ${(s.renderScale * 100).toFixed(0)} %  ·  piirtoetäisyys ${s.viewDistance.toFixed(0)} m (${(s.distanceScale * 100).toFixed(0)} %)`,
      `piirtokutsut ${info.render.drawCalls}  ·  kolmiot ${formatCount(info.render.triangles)}`,
      `geometriat ${mem.geometries}  ·  tekstuurit ${mem.textures}` +
        (mem.total ? `  ·  GPU-muisti ${(mem.total / 1048576).toFixed(0)} Mt` : ''),
      heap ? `JS-muisti ${(heap / 1048576).toFixed(0)} Mt` : 'JS-muisti –',
      `lohkot ${s.chunks}  ·  kasvit ${formatCount(s.plants)} (${s.leafStyle})  ·  ${s.mode === 'swim' ? 'uinti' : 'kävely'}`,
      `paikka ${s.position.x.toFixed(0)}, ${s.position.y.toFixed(1)}, ${s.position.z.toFixed(0)}`,
    ];
    this.el.textContent = lines.join('\n');
  }
}

export function formatCount(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)} M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)} k`;
  return String(n);
}
