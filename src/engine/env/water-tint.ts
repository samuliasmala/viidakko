import { Color } from 'three/webgpu';
import { max, mix, positionWorld, smoothstep, uniform, vec3 } from 'three/tsl';
import type { WorldConfig } from '../content/schema.ts';

const level = uniform(0);
const deep = uniform(new Color());

/** Veden alla olevat pinnat sinertyvät syvyyden mukaan. Kerroin kerrotaan pinnan väriin. */
export const underwaterTint = mix(vec3(1), deep, smoothstep(0, 40, max(level.sub(positionWorld.y), 0)).mul(0.35));

export function setWaterTint(world: WorldConfig): void {
  level.value = world.water.level;
  deep.value.set(world.water.deepColor);
}
