import {
  Box3, BufferAttribute, BufferGeometry, Color, Mesh, MeshLambertNodeMaterial, Sphere, Vector3,
  type Scene,
} from 'three/webgpu';
import { attribute, max, mix, positionWorld, smoothstep, uniform } from 'three/tsl';
import type { WorldConfig } from '../content/schema.ts';
import type { QualityProfile } from '../../quality/profiles.ts';
import type { ChunkRequest, ChunkResult } from './chunk-protocol.ts';

interface Chunk {
  key: number;
  cx: number;
  cz: number;
  segments: number;
  version: number;
  mesh: Mesh | null;
  pending: number | null;
}

interface Pending { key: number; segments: number; version: number; size: number }

interface Wanted { cx: number; cz: number; segments: number; dist: number }

const MAX_IN_FLIGHT = 4;
const UPDATE_INTERVAL = 0.2;

const chunkKey = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
const byDistance = (a: Wanted, b: Wanted) => a.dist - b.dist;

/** Lataa ja poistaa maastolohkoja kulkijan ympäriltä. Lohkot generoidaan Web Workereissa. */
export class ChunkManager {
  readonly material: MeshLambertNodeMaterial;
  private readonly chunks = new Map<number, Chunk>();
  private readonly pending = new Map<number, Pending>();
  private readonly workers: Worker[];
  private readonly scene: Scene;
  private readonly profile: QualityProfile;
  private readonly waterLevel = uniform(0);
  private readonly deepColor = uniform(new Color());
  private readonly box = new Box3();
  private readonly wantedPool: Wanted[] = [];
  private readonly wanted: Wanted[] = [];
  private world: WorldConfig;
  private version = 0;
  /** Workereille lähetetyt, vielä palaamattomat pyynnöt (myös hylätyt, koska worker tekee ne silti). */
  private inFlight = 0;
  private nextId = 1;
  private nextWorker = 0;
  private timer = 0;

  constructor(scene: Scene, world: WorldConfig, profile: QualityProfile) {
    this.scene = scene;
    this.world = world;
    this.profile = profile;
    const count = Math.max(1, Math.min(3, (navigator.hardwareConcurrency ?? 2) - 1));
    this.workers = Array.from({ length: count }, () => {
      const w = new Worker(new URL('./chunk-worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<ChunkResult>) => this.receive(e.data);
      return w;
    });

    this.material = new MeshLambertNodeMaterial();
    const base = attribute('color', 'vec3');
    const depth = max(this.waterLevel.sub(positionWorld.y), 0);
    this.material.colorNode = mix(base, this.deepColor, smoothstep(0, 40, depth).mul(0.35));
    this.setWorld(world);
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
  setWorld(world: WorldConfig): void {
    const resized = world.chunkSize !== this.world.chunkSize;
    this.world = world;
    this.version++;
    if (resized) for (const chunk of [...this.chunks.values()]) this.remove(chunk);
    this.waterLevel.value = world.water.level;
    this.deepColor.value.set(world.water.deepColor);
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

    for (const chunk of this.chunks.values()) {
      const dist = this.chunkDistance(chunk.cx, chunk.cz, position);
      const stale = chunk.version !== this.version && dist > viewDistance;
      if (dist > viewDistance + size || stale) this.remove(chunk);
    }

    for (const w of wanted) {
      if (this.inFlight >= MAX_IN_FLIGHT) break;
      const key = chunkKey(w.cx, w.cz);
      let chunk = this.chunks.get(key);
      if (!chunk) {
        chunk = { key, cx: w.cx, cz: w.cz, segments: 0, version: 0, mesh: null, pending: null };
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
    chunk.pending = id;
    this.inFlight++;
    this.pending.set(id, { key: chunk.key, segments, version: this.version, size });
    const req: ChunkRequest = { id, cx: chunk.cx, cz: chunk.cz, size, segments, terrain: this.world.terrain };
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
    geometry.setAttribute('color', new BufferAttribute(result.colors, 3));
    geometry.setIndex(new BufferAttribute(result.indices, 1));
    this.box.min.set(0, result.minY, 0);
    this.box.max.set(info.size, result.maxY, info.size);
    geometry.boundingBox = this.box.clone();
    geometry.boundingSphere = this.box.getBoundingSphere(new Sphere());

    if (chunk.mesh) {
      chunk.mesh.geometry.dispose();
      chunk.mesh.geometry = geometry;
    } else {
      chunk.mesh = new Mesh(geometry, this.material);
      chunk.mesh.position.set(chunk.cx * info.size, 0, chunk.cz * info.size);
      chunk.mesh.receiveShadow = this.profile.shadows;
      chunk.mesh.matrixAutoUpdate = false;
      chunk.mesh.updateMatrix();
      this.scene.add(chunk.mesh);
    }
    chunk.segments = info.segments;
    chunk.version = info.version;
  }

  private remove(chunk: Chunk): void {
    if (chunk.mesh) {
      this.scene.remove(chunk.mesh);
      chunk.mesh.geometry.dispose();
    }
    if (chunk.pending !== null) this.pending.delete(chunk.pending);
    this.chunks.delete(chunk.key);
  }
}
