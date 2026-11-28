import {
  AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshBasicNodeMaterial, type Scene,
} from 'three/webgpu';
import {
  attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, float, length, mod, sin, smoothstep, time, uniform,
  uv, varying, vec3, vec4,
} from 'three/tsl';
import type { WorldConfig } from '../content/schema.ts';
import type { QualityProfile } from '../../quality/profiles.ts';
import { rng } from '../world/noise.ts';
import { look } from './look.ts';

/** Hiukkaset täyttävät tämän kokoisen kuution kameran ympärillä ja kiertävät sen reunalta toiselle. */
const BOX = 22;
const SIZE = 0.05;

/**
 * Vedessä leijuvat hiukkaset yhtenä piirtokutsuna. Paikat lasketaan varjostimessa kameran
 * ympärille, joten JavaScript ei päivitä mitään ruutujen välillä.
 */
export class Particles {
  private readonly mesh: Mesh | null = null;
  private readonly color = uniform(new Color());
  private readonly budget: number;

  constructor(scene: Scene, world: WorldConfig, profile: QualityProfile) {
    this.budget = profile.particleBudget;
    if (this.budget > 0) {
      this.mesh = new Mesh(this.createGeometry(), this.createMaterial());
      this.mesh.frustumCulled = false;
      this.mesh.visible = false;
      scene.add(this.mesh);
    }
    this.apply(world);
  }

  apply(world: WorldConfig): void {
    this.color.value.set(world.water.particles.color);
    this.mesh?.geometry.setDrawRange(0, Math.round(this.budget * world.water.particles.amount) * 6);
  }

  update(underwater: boolean): void {
    if (this.mesh) this.mesh.visible = underwater;
  }

  private createGeometry(): BufferGeometry {
    const random = rng(7);
    const corners: number[] = [];
    const seeds: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < this.budget; i++) {
      const seed = [random(), random(), random()];
      for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        corners.push(u, v);
        seeds.push(...seed);
      }
      indices.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(this.budget * 12), 3));
    geometry.setAttribute('uv', new Float32BufferAttribute(corners, 2));
    geometry.setAttribute('seed', new Float32BufferAttribute(seeds, 3));
    geometry.setIndex(indices);
    return geometry;
  }

  private createMaterial(): MeshBasicNodeMaterial {
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false });
    const seed = attribute('seed', 'vec3');
    const phase = seed.x.mul(40).add(seed.z.mul(17));
    const drift = vec3(
      sin(time.mul(0.31).add(phase)).mul(0.35),
      time.mul(seed.y.sub(0.4)).mul(0.06),
      sin(time.mul(0.23).add(phase.mul(1.7))).mul(0.35),
    );
    const offset = mod(seed.mul(BOX).add(drift).sub(cameraPosition), BOX).sub(BOX / 2);
    const world = cameraPosition.add(offset);
    const corner = uv().sub(0.5);
    const size = seed.z.mul(0.8).add(0.6).mul(SIZE);
    const view = cameraViewMatrix.mul(vec4(world, 1));
    material.vertexNode = cameraProjectionMatrix.mul(vec4(view.xy.add(corner.mul(size)), view.z, 1));

    const distance = length(offset);
    // Häivytys kuution reunalla ja aivan kameran edessä sekä pinnan yläpuolella.
    const fade = varying(
      smoothstep(0.4, 1.5, distance).mul(float(1).sub(smoothstep(BOX * 0.3, BOX * 0.5, distance)))
        .mul(smoothstep(0.1, 0.8, look.waterLevel.sub(world.y)))
        .mul(sin(time.mul(1.3).add(phase.mul(3))).mul(0.35).add(0.65)),
    );
    const dot = float(1).sub(smoothstep(0.1, 0.5, length(corner)));
    material.colorNode = this.color;
    material.opacityNode = dot.mul(fade).mul(0.5);
    return material;
  }
}
