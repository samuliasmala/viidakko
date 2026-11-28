import {
  Box3, BufferAttribute, BufferGeometry, Color, Mesh, MeshLambertNodeMaterial, Sphere, Vector3,
  type Scene,
} from 'three/webgpu';
import {
  attribute, cos, float, length, mix, positionView, positionWorld, sin, smoothstep, time, uniform, vec2,
} from 'three/tsl';
import { look, sampleDetail, underwaterLight } from '../env/look.ts';
import type { Content } from '../content/parse.ts';
import type { WorldConfig } from '../content/schema.ts';
import type { Vegetation } from '../vegetation/vegetation.ts';
import type { QualityProfile } from '../../quality/profiles.ts';
import type { ChunkRequest, ChunkResult } from './chunk-protocol.ts';
import { GRASS_LINE, SAND_TOP, hexToLinear, type GroundTint } from './terrain.ts';

interface Chunk {
  key: number;
  cx: number;
  cz: number;
  segments: number;
  version: number;
  plantVersion: number;
  mesh: Mesh | null;
  pending: number | null;
}

interface Pending { key: number; segments: number; version: number; size: number; withPlants: boolean }

interface Wanted { cx: number; cz: number; segments: number; dist: number }

const MAX_IN_FLIGHT = 4;
/** Korkeus vedenpinnasta, johon kostea hiekka yltää. */
const WET_TOP = 0.5;
const UPDATE_INTERVAL = 0.2;

const chunkKey = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
const byDistance = (a: Wanted, b: Wanted) => a.dist - b.dist;

/** Lataa ja poistaa maastolohkoja kulkijan ympäriltä. Lohkot generoidaan Web Workereissa. */
export class ChunkManager {
  readonly material: MeshLambertNodeMaterial;
  /** Kevyempi materiaali lohkoille, jotka ovat kokonaan kuivalla maalla. */
  private readonly landMaterial: MeshLambertNodeMaterial;
  private readonly chunks = new Map<number, Chunk>();
  private readonly pending = new Map<number, Pending>();
  private readonly workers: Worker[];
  private readonly scene: Scene;
  private readonly profile: QualityProfile;
  private readonly box = new Box3();
  private readonly wantedPool: Wanted[] = [];
  private readonly wanted: Wanted[] = [];
  private readonly sand = uniform(new Color());
  private readonly wetSand = uniform(new Color());
  private readonly detailFrequency = uniform(1 / 9);
  private readonly detailContrast = uniform(0.14);
  private ground: GroundTint[] = [];
  private world: WorldConfig;
  private content: Content;
  private readonly vegetation: Vegetation;
  private version = 0;
  /** Näkyvien kasvien määrä edellisellä päivityksellä. */
  plantCount = 0;
  /** Workereille lähetetyt, vielä palaamattomat pyynnöt (myös hylätyt, koska worker tekee ne silti). */
  private inFlight = 0;
  private nextId = 1;
  private nextWorker = 0;
  private timer = 0;

  constructor(scene: Scene, content: Content, profile: QualityProfile, vegetation: Vegetation) {
    this.scene = scene;
    this.content = content;
    this.world = content.world;
    this.profile = profile;
    this.vegetation = vegetation;
    const count = Math.max(1, Math.min(3, (navigator.hardwareConcurrency ?? 2) - 1));
    this.workers = Array.from({ length: count }, () => {
      const w = new Worker(new URL('./chunk-worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<ChunkResult>) => this.receive(e.data);
      return w;
    });

    this.material = this.createMaterial(true);
    this.landMaterial = this.createMaterial(false);
    this.setContent(content);
  }

  /**
   * Verteksit antavat pohjavärin; tarkat rajat ja pintakuvio lasketaan pikseleittäin.
   * `shore` = lohko ulottuu veteen tai vesirajaan, joten se tarvitsee myös kostean hiekan ja valon väreilyn.
   */
  private createMaterial(shore: boolean): MeshLambertNodeMaterial {
    const material = new MeshLambertNodeMaterial();
    const base = attribute('color', 'vec4');
    const dapple = base.a;
    const xz = positionWorld.xz;
    const h = positionWorld.y.sub(look.waterLevel);
    // Valoläikät liikkuvat hieman, kuin latvusto huojuisi tuulessa.
    const flicker = vec2(sin(time.mul(0.7).add(xz.x.mul(0.3))), cos(time.mul(0.6).add(xz.y.mul(0.3)))).mul(dapple.mul(0.012));
    const uv = xz.mul(this.detailFrequency);
    const detail = sampleDetail(uv.add(flicker));

    const grass = smoothstep(GRASS_LINE - 0.02, GRASS_LINE + 0.02, h.add(detail.r.sub(0.5).mul(0.5)).add(detail.g.sub(0.5).mul(0.1)));
    const drySand = float(1).sub(grass).mul(smoothstep(SAND_TOP, 1, h));
    const dry = mix(base.rgb, this.sand, drySand);
    const wet = float(1).sub(smoothstep(0.1, WET_TOP, h.add(detail.g.sub(0.5).mul(0.12)))).mul(smoothstep(-0.5, -0.05, h));
    const color = shore ? mix(dry, this.wetSand, wet) : dry;

    const contrast = this.detailContrast.mul(grass.mul(0.6).add(0.4)).add(dapple);
    let shade = mix(float(1).sub(contrast), contrast.add(1), smoothstep(0.34, 0.62, detail.r)).mul(detail.g.mul(0.14).add(0.93));
    if (this.profile.surfaceDetail >= 2) shade = shade.mul(sampleDetail(uv.mul(0.19)).a.mul(0.24).add(0.88));
    if (this.profile.surfaceDetail >= 3) {
      const near = float(1).sub(smoothstep(8, 30, length(positionView)));
      shade = shade.mul(sampleDetail(uv.mul(5.3)).g.sub(0.5).mul(near).mul(0.22).add(1));
    }
    if (!shore) {
      material.colorNode = color.mul(shade);
      return material;
    }
    // Hiekan aaltokuviot veden alla ja vesirajassa.
    const ripples = sin(xz.x.mul(1.9).add(xz.y.mul(1.3)).add(detail.r.mul(7)));
    shade = shade.mul(ripples.mul(float(1).sub(smoothstep(-0.3, 0.4, h))).mul(0.05).add(1));
    material.colorNode = color.mul(shade).mul(underwaterLight(this.profile));
    return material;
  }

  get loadedCount(): number {
    let n = 0;
    for (const c of this.chunks.values()) if (c.mesh) n++;
    return n;
  }

  get busy(): boolean {
    return this.inFlight > 0;
  }

  /** Sisältö muuttui: lohkot generoidaan uudelleen, vanhat näkyvät kunnes uudet ovat valmiit. */
  setContent(content: Content): void {
    const world = content.world;
    const resized = world.chunkSize !== this.world.chunkSize;
    this.content = content;
    this.world = world;
    this.vegetation.setContent(content);
    this.version++;
    if (resized) for (const chunk of [...this.chunks.values()]) this.remove(chunk);
    const { colors, detail } = world.terrain;
    const sand = hexToLinear(colors.sand);
    const wetSand = hexToLinear(colors.wetSand);
    this.sand.value.setRGB(sand.r, sand.g, sand.b);
    this.wetSand.value.setRGB(wetSand.r, wetSand.g, wetSand.b);
    this.detailFrequency.value = 1 / detail.scale;
    this.detailContrast.value = detail.contrast;
    this.ground = world.regions.flatMap((ref) => {
      const ground = content.regions.get(ref.id)?.ground;
      return ground ? [{ center: ref.center, radius: ref.radius, color: hexToLinear(ground.color), strength: ground.strength, dapple: ground.dapple }] : [];
    });
    this.timer = UPDATE_INTERVAL;
  }

  update(dt: number, position: Vector3, viewDistance: number): void {
    this.timer += dt;
    if (this.timer < UPDATE_INTERVAL) return;
    this.timer = 0;

    const size = this.world.chunkSize;
    const pcx = Math.floor(position.x / size);
    const pcz = Math.floor(position.z / size);
    const reach = Math.ceil(viewDistance / size) + 1;
    const wanted = this.wanted;
    wanted.length = 0;

    for (let dz = -reach; dz <= reach; dz++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const cx = pcx + dx;
        const cz = pcz + dz;
        const dist = this.chunkDistance(cx, cz, position);
        if (dist > viewDistance) continue;
        const w = this.wantedPool[wanted.length] ??= { cx: 0, cz: 0, segments: 0, dist: 0 };
        w.cx = cx; w.cz = cz; w.dist = dist; w.segments = this.segmentsFor(dist / viewDistance);
        wanted.push(w);
      }
    }
    wanted.sort(byDistance);

    let plants = 0;
    for (const chunk of this.chunks.values()) {
      const dist = this.chunkDistance(chunk.cx, chunk.cz, position);
      const stale = chunk.version !== this.version && dist > viewDistance;
      if (dist > viewDistance + size || stale) this.remove(chunk);
      else plants += this.vegetation.updateCounts(chunk.key, dist, viewDistance);
    }
    this.plantCount = plants;

    for (const w of wanted) {
      if (this.inFlight >= MAX_IN_FLIGHT) break;
      const key = chunkKey(w.cx, w.cz);
      let chunk = this.chunks.get(key);
      if (!chunk) {
        chunk = { key, cx: w.cx, cz: w.cz, segments: 0, version: 0, plantVersion: 0, mesh: null, pending: null };
        this.chunks.set(key, chunk);
      }
      const upToDate = chunk.segments === w.segments && chunk.version === this.version;
      if (upToDate || chunk.pending !== null) continue;
      this.request(chunk, w.segments);
    }
  }

  dispose(): void {
    for (const chunk of [...this.chunks.values()]) this.remove(chunk);
    for (const w of this.workers) w.terminate();
  }

  private segmentsFor(fraction: number): number {
    let segments = this.profile.terrainSegments;
    for (const step of this.profile.terrainLodSteps) if (fraction > step) segments = Math.max(4, segments / 2);
    return segments;
  }

  private chunkDistance(cx: number, cz: number, p: Vector3): number {
    const size = this.world.chunkSize;
    const nx = Math.max(cx * size, Math.min(p.x, (cx + 1) * size));
    const nz = Math.max(cz * size, Math.min(p.z, (cz + 1) * size));
    return Math.hypot(p.x - nx, p.z - nz);
  }

  private request(chunk: Chunk, segments: number): void {
    const id = this.nextId++;
    const size = this.world.chunkSize;
    const withPlants = chunk.plantVersion !== this.version;
    chunk.pending = id;
    this.inFlight++;
    this.pending.set(id, { key: chunk.key, segments, version: this.version, size, withPlants });
    const req: ChunkRequest = {
      id, cx: chunk.cx, cz: chunk.cz, size, segments, terrain: this.world.terrain, waterLevel: this.world.water.level,
      ground: this.ground,
      vegetation: withPlants ? this.vegetation.layersFor(this.content, chunk.cx, chunk.cz, size) : null,
    };
    this.workers[this.nextWorker++ % this.workers.length].postMessage(req);
  }

  private receive(result: ChunkResult): void {
    this.inFlight--;
    const info = this.pending.get(result.id);
    this.pending.delete(result.id);
    if (!info) return;
    const chunk = this.chunks.get(info.key);
    if (!chunk || chunk.pending !== result.id) return;
    chunk.pending = null;
    if (info.size !== this.world.chunkSize) return;

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(result.positions, 3));
    geometry.setAttribute('normal', new BufferAttribute(result.normals, 3));
    geometry.setAttribute('color', new BufferAttribute(result.colors, 4));
    geometry.setIndex(new BufferAttribute(result.indices, 1));
    this.box.min.set(0, result.minY, 0);
    this.box.max.set(info.size, result.maxY, info.size);
    geometry.boundingBox = this.box.clone();
    geometry.boundingSphere = this.box.getBoundingSphere(new Sphere());

    const material = result.surfaceMinY > this.world.water.level + WET_TOP + 0.1 ? this.landMaterial : this.material;
    if (chunk.mesh) {
      chunk.mesh.geometry.dispose();
      chunk.mesh.geometry = geometry;
      chunk.mesh.material = material;
    } else {
      chunk.mesh = new Mesh(geometry, material);
      chunk.mesh.position.set(chunk.cx * info.size, 0, chunk.cz * info.size);
      chunk.mesh.receiveShadow = this.profile.shadows;
      chunk.mesh.matrixAutoUpdate = false;
      chunk.mesh.updateMatrix();
      this.scene.add(chunk.mesh);
    }
    chunk.segments = info.segments;
    chunk.version = info.version;
    if (info.withPlants && result.plants) {
      this.vegetation.attach(chunk.key, chunk.cx * info.size, chunk.cz * info.size, info.size, result.plants);
      chunk.plantVersion = info.version;
    }
  }

  private remove(chunk: Chunk): void {
    if (chunk.mesh) {
      this.scene.remove(chunk.mesh);
      chunk.mesh.geometry.dispose();
    }
    if (chunk.pending !== null) this.pending.delete(chunk.pending);
    this.vegetation.detach(chunk.key);
    this.chunks.delete(chunk.key);
  }
}
