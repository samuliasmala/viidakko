import { isQualityLevel, type QualityLevel } from './profiles.ts';

// Ainoa paikka, jossa laitetta tunnistetaan. Muu koodi lukee vain profiilia.

export interface SavedQuality {
  level: QualityLevel;
  gpu: string;
  renderScale: number;
  distanceScale: number;
}

const STORAGE_KEY = 'lasten-maailma:quality';

export async function describeGpu(): Promise<string> {
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ info?: { vendor: string; architecture: string; description: string } } | null> } }).gpu;
    const adapter = await gpu?.requestAdapter();
    if (adapter?.info) {
      const { vendor, architecture, description } = adapter.info;
      const text = [vendor, architecture, description].filter(Boolean).join(' ');
      if (text) return text;
    }
  } catch { /* ei WebGPU:ta */ }
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    if (gl && ext) return String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
  } catch { /* ei WebGL 2:ta */ }
  return 'tuntematon';
}

export function guessLevel(gpu: string): QualityLevel {
  const g = gpu.toLowerCase();
  const touch = matchMedia('(pointer: coarse)').matches;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  if (touch) return memory >= 8 && /adreno[^0-9]*(7[3-9]\d|8\d\d)|adreno-[78]xx|apple/.test(g) ? 'medium' : 'low';
  if (/rtx [45]0[7-9]0|rx [79][0-9]{3}|nvidia.*(lovelace|blackwell)/.test(g)) return 'ultra';
  if (/rtx|geforce|radeon|nvidia|amd|apple m[2-9]/.test(g)) return 'high';
  return 'medium';
}

export function loadSaved(): SavedQuality | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as SavedQuality;
    return isQualityLevel(saved.level) ? saved : null;
  } catch {
    return null;
  }
}

export function save(value: SavedQuality): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch { /* yksityinen ikkuna */ }
}
