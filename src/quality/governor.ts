import type { QualityProfile } from './profiles.ts';

const WINDOW_MS = 1000;
const STEP = 0.1;
const LOWER_AFTER_WINDOWS = 2;
const RAISE_AFTER_WINDOWS = 6;
/** Laskun jälkeen odotetaan näin monta ikkunaa ennen nostoa, ettei taso heilu. */
const COOLDOWN_WINDOWS = 15;

/**
 * Mittaa kuvataajuutta ja säätää ensin resoluutiota, sitten piirtoetäisyyttä.
 * Nostaa takaisin päinvastaisessa järjestyksessä, kun tavoite täyttyy pitkään.
 */
export class Governor {
  renderScale: number;
  distanceScale: number;
  frozen = false;
  lastFps = 0;
  private elapsed = 0;
  private frames = 0;
  private badWindows = 0;
  private goodWindows = 0;
  private cooldown = 3;
  private readonly profile: QualityProfile;
  private readonly onChange: () => void;

  constructor(profile: QualityProfile, renderScale: number, distanceScale: number, onChange: () => void) {
    this.profile = profile;
    this.renderScale = clamp(renderScale, profile.minRenderScale, 1);
    this.distanceScale = clamp(distanceScale, profile.minDistanceScale, 1);
    this.onChange = onChange;
  }

  /** `loading`: maailma latautuu vielä, joten hitaita ruutuja ei lasketa laitteen syyksi. */
  sample(dtMs: number, loading: boolean): void {
    if (dtMs > 250) return; // välilehti taustalla tai lataustauko
    this.elapsed += dtMs;
    this.frames++;
    if (this.elapsed < WINDOW_MS) return;
    this.lastFps = (this.frames * 1000) / this.elapsed;
    this.elapsed = 0;
    this.frames = 0;
    if (this.frozen) return;
    if (loading || this.cooldown > 0) {
      if (this.cooldown > 0) this.cooldown--;
      this.badWindows = 0;
      this.goodWindows = 0;
      return;
    }

    const target = this.profile.targetFps;
    if (this.lastFps < target * 0.9) {
      this.goodWindows = 0;
      if (++this.badWindows < LOWER_AFTER_WINDOWS) return;
      this.badWindows = 0;
      if (this.renderScale > this.profile.minRenderScale) this.renderScale = Math.max(this.profile.minRenderScale, this.renderScale - STEP);
      else if (this.distanceScale > this.profile.minDistanceScale) this.distanceScale = Math.max(this.profile.minDistanceScale, this.distanceScale - STEP);
      else return;
      this.cooldown = COOLDOWN_WINDOWS;
      this.onChange();
    } else if (this.lastFps >= target * 0.97) {
      this.badWindows = 0;
      if (++this.goodWindows < RAISE_AFTER_WINDOWS) return;
      this.goodWindows = 0;
      if (this.distanceScale < 1) this.distanceScale = Math.min(1, this.distanceScale + STEP);
      else if (this.renderScale < 1) this.renderScale = Math.min(1, this.renderScale + STEP);
      else return;
      this.onChange();
    } else {
      this.badWindows = 0;
      this.goodWindows = 0;
    }
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(v) ? v : max));
}
