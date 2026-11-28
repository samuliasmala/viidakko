import { Color, Vector3, type Node } from 'three/webgpu';
import { float, max, min, mix, positionWorld, smoothstep, texture, time, uniform, vec2, vec3 } from 'three/tsl';
import type { WorldConfig } from '../content/schema.ts';
import type { QualityProfile } from '../../quality/profiles.ts';
import { createDetailTexture } from './detail-texture.ts';

/** Kaikkien pintojen yhteiset valaistusarvot. Sisältö asettaa ne, varjostimet lukevat. */
export const look = {
  waterLevel: uniform(0),
  sunDir: uniform(new Vector3(0, 1, 0)),
  /** Auringon väri kerrottuna voimakkuudella. */
  sunLight: uniform(new Color()),
  deep: uniform(new Color()),
  causticStrength: uniform(1),
  causticFrequency: uniform(1 / 12),
  causticSpeed: uniform(1),
  causticDepth: uniform(30),
};

export const detailTexture = createDetailTexture();

export const sampleDetail = (uv: Node<'vec2'>) => texture(detailTexture, uv);

export function setLook(world: WorldConfig, profile: QualityProfile): void {
  const { sky, water } = world;
  look.waterLevel.value = water.level;
  look.sunDir.value.fromArray(sky.sun.direction).normalize();
  look.sunLight.value.set(sky.sun.color).multiplyScalar(sky.sun.intensity);
  look.deep.value.set(water.deepColor);
  look.causticStrength.value = water.caustics.strength;
  look.causticFrequency.value = 1 / water.caustics.scale;
  look.causticSpeed.value = water.caustics.speed;
  look.causticDepth.value = water.caustics.depth;
  detailTexture.anisotropy = profile.anisotropy;
}

/** Syvyys vedenpinnasta metreinä (0 pinnan yläpuolella). */
export const waterDepth = max(look.waterLevel.sub(positionWorld.y), 0);

/**
 * Kerroin veden alla olevan pinnan väriin: sinertyy syvemmällä ja saa pinnan aaltojen
 * taittaman valoverkon. Pinnan yläpuolella kerroin on 1.
 */
export function underwaterLight(profile: QualityProfile): Node<'vec3'> {
  const tint = mix(vec3(1), look.deep, smoothstep(0, 40, waterDepth).mul(0.45));
  // Kuvio heijastetaan auringon suunnassa, jotta se osuu oikein myös pystyihin pintoihin.
  const q = positionWorld.xz.add(look.sunDir.xz.mul(waterDepth.div(look.sunDir.y))).mul(look.causticFrequency);
  const t = time.mul(look.causticSpeed);
  const uvA = q.add(t.mul(vec2(0.021, 0.013)));
  const uvB = vec2(q.x.mul(0.8).sub(q.y.mul(0.6)), q.x.mul(0.6).add(q.y.mul(0.8))).mul(1.37).add(t.mul(vec2(-0.017, 0.019)));
  const b = sampleDetail(uvB).b;
  let web: Node<'vec3'>;
  if (profile.causticsDetail >= 3) {
    const a1 = sampleDetail(uvA.add(0.006)).b;
    const a2 = sampleDetail(uvA.sub(0.006)).b;
    web = vec3(min(a1, b), min(a1.add(a2).mul(0.5), b), min(a2, b));
  } else {
    web = vec3(min(sampleDetail(uvA).b, b));
  }
  // Kynnys terävöittää verkon viivoiksi; pehmeänä se näyttäisi vain läikiltä.
  web = smoothstep(0.1, 0.5, web);
  let gain: Node<'float'> = float(1.1);
  if (profile.causticsDetail >= 2) gain = gain.mul(sampleDetail(q.mul(0.09).add(t.mul(0.004))).a.mul(1.1).add(0.45));
  const fade = smoothstep(0, 0.6, waterDepth).mul(float(1).sub(smoothstep(look.causticDepth.mul(0.3), look.causticDepth, waterDepth)));
  return tint.mul(web.mul(gain.mul(look.causticStrength).mul(fade)).add(1));
}
