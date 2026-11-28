import {
  DoubleSide, InstancedBufferAttribute, InstancedMesh, MeshLambertNodeMaterial, Sphere, Vector3, type DataTexture,
  type Scene,
} from 'three/webgpu';
import {
  clamp, cos, diffuseColor, dot, instanceColor, max, min, modelWorldMatrix, normalWorld, positionGeometry, positionLocal, sin,
  texture, time, uniform, uv, varying, vec3, vec4,
} from 'three/tsl';
import type { Content } from '../content/parse.ts';
import type { PlantConfig } from '../content/schema.ts';
import type { QualityProfile } from '../../quality/profiles.ts';
import type { PlantInstances, VegetationLayer } from '../world/chunk-protocol.ts';
import { look, underwaterLight } from '../env/look.ts';
import { hashString, smoothstep } from '../world/noise.ts';
import { buildPlantShape, type LeafStyle, type PlantShape } from './shapes.ts';
import { createLeafMask } from './leaf-masks.ts';

interface Species {
  config: PlantConfig;
  shape: PlantShape;
  material: MeshLambertNodeMaterial;
}

interface ChunkPlants {
  meshes: InstancedMesh[];
  totals: number[];
  plantIds: string[];
}

/** Kasvit lohkoittain: yksi instansoitu piirto lajia kohden lohkossa. */
export class Vegetation {
  /** Näkyvissä olevien kasvien määrä (ennen näkökenttärajausta). */
  visibleCount = 0;
  private species = new Map<string, Species>();
  private readonly chunks = new Map<number, ChunkPlants>();
  private readonly scene: Scene;
  private readonly profile: QualityProfile;
  private readonly leafStyle: LeafStyle;
  private readonly masks: Record<'leaf' | 'cluster', DataTexture>;
  private plantsKey = '';

  constructor(scene: Scene, profile: QualityProfile, leafStyle: LeafStyle) {
    this.scene = scene;
    this.profile = profile;
    this.leafStyle = leafStyle;
    this.masks = { leaf: createLeafMask('leaf'), cluster: createLeafMask('cluster') };
  }

  /**
   * Rakentaa lajit uudelleen vain, jos kasvien määrittelyt muuttuivat. Olemassa olevat kasvit
   * saavat uuden muodon ja värin heti; paikat päivittyvät, kun lohkot tulevat workerilta.
   */
  setContent(content: Content): void {
    const key = JSON.stringify([...content.plants]);
    if (key === this.plantsKey) return;
    this.plantsKey = key;
    const old = this.species;
    this.species = new Map([...content.plants].map(([id, config]) => [id, this.createSpecies(id, config)]));
    for (const entry of this.chunks.values()) {
      for (let i = entry.meshes.length - 1; i >= 0; i--) {
        const mesh = entry.meshes[i];
        const species = this.species.get(entry.plantIds[i]);
        if (species) {
          mesh.geometry = species.shape.geometry;
          mesh.material = species.material;
          mesh.castShadow = this.profile.shadows && species.config.castShadow;
          continue;
        }
        this.scene.remove(mesh);
        mesh.dispose();
        entry.meshes.splice(i, 1);
        entry.totals.splice(i, 1);
        entry.plantIds.splice(i, 1);
      }
    }
    for (const s of old.values()) {
      s.shape.geometry.dispose();
      s.material.dispose();
    }
  }

  /** Kasvisäännöt workerille niille alueille, jotka osuvat lohkoon. */
  layersFor(content: Content, cx: number, cz: number, size: number): VegetationLayer[] {
    const layers: VegetationLayer[] = [];
    const midX = (cx + 0.5) * size;
    const midZ = (cz + 0.5) * size;
    for (const ref of content.world.regions) {
      const region = content.regions.get(ref.id);
      const occurrences = new Map<string, number>();
      if (!region || !region.vegetation.length) continue;
      if (Math.hypot(midX - ref.center[0], midZ - ref.center[1]) > ref.radius + size * 0.71) continue;
      layers.push({
        center: ref.center,
        radius: ref.radius,
        rules: region.vegetation.map((rule) => {
          const plant = content.plants.get(rule.plant)!;
          const nth = occurrences.get(rule.plant) ?? 0;
          occurrences.set(rule.plant, nth + 1);
          return {
            plant: rule.plant,
            seed: (region.seed ^ hashString(`${rule.plant}#${nth}`)) >>> 0,
            perHundred: rule.density * plant.baseDensity,
            heightMin: rule.height[0], heightMax: rule.height[1],
            maxSlope: rule.maxSlope,
            scaleMin: rule.scale[0], scaleMax: rule.scale[1],
            clustering: rule.clustering,
            colorVariation: plant.colorVariation,
          };
        }),
      });
    }
    return layers;
  }

  attach(key: number, originX: number, originZ: number, size: number, plants: PlantInstances[]): void {
    this.detach(key);
    const entry: ChunkPlants = { meshes: [], totals: [], plantIds: [] };
    for (const p of plants) {
      const species = this.species.get(p.plant);
      if (!species) continue;
      const total = p.matrices.length / 16;
      const mesh = new InstancedMesh(species.shape.geometry, species.material, 0);
      mesh.instanceMatrix = new InstancedBufferAttribute(p.matrices, 16);
      mesh.instanceColor = new InstancedBufferAttribute(p.colors, 3);
      mesh.count = 0;
      mesh.position.set(originX, 0, originZ);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      const reach = species.shape.reach * p.maxScale + species.config.sway.amount;
      const top = p.maxY + species.shape.height * p.maxScale + species.config.sway.amount;
      const halfHeight = (top - p.minY) / 2;
      mesh.boundingSphere = new Sphere(
        new Vector3(size / 2, p.minY + halfHeight, size / 2),
        Math.hypot(size * 0.71 + reach, halfHeight),
      );
      mesh.castShadow = this.profile.shadows && species.config.castShadow;
      mesh.receiveShadow = this.profile.shadows;
      this.scene.add(mesh);
      entry.meshes.push(mesh);
      entry.totals.push(total);
      entry.plantIds.push(p.plant);
    }
    this.chunks.set(key, entry);
  }

  detach(key: number): void {
    const entry = this.chunks.get(key);
    if (!entry) return;
    for (const mesh of entry.meshes) {
      this.scene.remove(mesh);
      mesh.dispose();
    }
    this.chunks.delete(key);
  }

  /** Määrä tiheyden ja etäisyyden mukaan. Alkuosa on aina sama, joten kasvit eivät vaihda paikkaa. */
  updateCounts(key: number, distance: number, viewDistance: number): number {
    const entry = this.chunks.get(key);
    if (!entry) return 0;
    let sum = 0;
    for (let i = 0; i < entry.meshes.length; i++) {
      const config = this.species.get(entry.plantIds[i])?.config;
      if (!config) continue;
      const reach = Math.min(viewDistance, config.drawDistance * this.profile.vegetationDistance);
      const fade = 1 - smoothstep(reach * 0.7, reach, distance);
      const count = Math.floor(entry.totals[i] * this.profile.vegetationDensity * fade);
      entry.meshes[i].count = count;
      entry.meshes[i].visible = count > 0;
      sum += count;
    }
    return sum;
  }

  private createSpecies(id: string, config: PlantConfig): Species {
    const shape = buildPlantShape(id, config, this.leafStyle, this.profile.plantDetail);
    const material = new MeshLambertNodeMaterial({ vertexColors: true, side: DoubleSide });

    const height = uniform(shape.height);
    const amount = uniform(config.sway.amount);
    const speed = uniform(config.sway.speed);
    const bend = clamp(positionGeometry.y.div(height), 0, 1).pow(2);
    const world = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz;
    // Vaiheen pitää olla sama koko kasville, muuten latvus venyy. Yksilön sävy on satunnainen,
    // joten siitä saa kasvikohtaisen vaiheen ilman omaa puskuria.
    const phase = instanceColor.r.mul(31).add(instanceColor.b.mul(17)).add(world.x.mul(0.02)).add(world.z.mul(0.015));
    const t = time.mul(speed);
    const sx = sin(t.add(phase)).add(sin(t.mul(1.7).add(phase.mul(1.3))).mul(0.35));
    const sz = cos(t.mul(0.8).add(phase.mul(0.7))).mul(0.6);
    const swayed = positionLocal.add(vec3(sx, 0, sz).mul(amount.mul(bend)));
    if (config.aquatic) {
      // Pinnan yli kasvava osa kääntyy kellumaan pintaa pitkin kasvin omaan suuntaan.
      const top = look.waterLevel.sub(0.15);
      const over = max(swayed.y.sub(top), 0).mul(0.6);
      material.positionNode = vec3(swayed.x.add(cos(phase).mul(over)), min(swayed.y, top).sub(over.mul(0.05)), swayed.z.add(sin(phase).mul(over)));
      // Kevyillä tasoilla väreily lasketaan vertekseissä: lehtiä piirtyy päällekkäin, ja näyte jokaisessa pikselissä maksaisi liikaa.
      const light = underwaterLight(this.profile);
      material.colorNode = this.profile.causticsDetail >= 2 ? light : varying(light);
    } else {
      material.positionNode = swayed;
    }
    // Lehti hohtaa, kun aurinko paistaa sen läpi takaa.
    const backlight = max(dot(normalWorld, look.sunDir).negate(), 0);
    material.emissiveNode = diffuseColor.rgb.mul(look.sunLight).mul(backlight.mul(config.translucency));

    if (this.leafStyle === 'cutout') {
      // maskNode toimii myös varjossa, toisin kuin opacityNode + alphaTest.
      material.maskNode = texture(this.masks[shape.mask], uv()).a.greaterThan(0.5);
    }
    return { config, shape, material };
  }
}
