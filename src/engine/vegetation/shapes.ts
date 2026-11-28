import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three/webgpu';
import type { PlantConfig } from '../content/schema.ts';
import { hashString, rng } from '../world/noise.ts';
import { hexToLinear, type Rgb } from '../world/terrain.ts';

/** solid: lehti on lehden muotoinen monikulmio. cutout: suorakaide, jonka muodon leikkaa tekstuuri. */
export type LeafStyle = 'solid' | 'cutout';

export interface PlantShape {
  geometry: BufferGeometry;
  /** Korkein kohta ennen skaalausta. Huojunta kasvaa tätä kohti. */
  height: number;
  /** Kauimmainen kohta vaakasuunnassa kasvin keskeltä ennen skaalausta. */
  reach: number;
  /** Kumpaa tekstuuria cutout-lehdet käyttävät. */
  mask: 'leaf' | 'cluster';
}

/** Rungon ja muiden umpinaisten osien UV osuu tekstuurin keskelle, joka on aina näkyvä. */
const SOLID_UV = 0.5;
const UP = new Vector3(0, 1, 0);

class Builder {
  readonly positions: number[] = [];
  readonly colors: number[] = [];
  readonly uvs: number[] = [];
  readonly indices: number[] = [];
  /** Pehmennetyt normaalit: suunta ja paino verteksiä kohden (paino 0 = pinnan oma normaali). */
  private readonly soft: number[] = [];

  vertex(p: Vector3, c: Rgb, u = SOLID_UV, v = SOLID_UV): number {
    this.positions.push(p.x, p.y, p.z);
    this.colors.push(c.r, c.g, c.b);
    this.uvs.push(u, v);
    this.soft.push(0, 0, 0, 0);
    return this.positions.length / 3 - 1;
  }

  /** Kääntää verteksin normaalia annettuun suuntaan, jotta lehvästö varjostuu yhtenä muotona eikä levyinä. */
  soften(index: number, direction: Vector3, weight: number): void {
    this.soft.splice(index * 4, 4, direction.x, direction.y, direction.z, weight);
  }

  tri(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uvs, 2));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    const normals = g.getAttribute('normal');
    const n = new Vector3();
    for (let i = 0; i < normals.count; i++) {
      const w = this.soft[i * 4 + 3];
      if (w === 0) continue;
      n.fromBufferAttribute(normals, i).multiplyScalar(1 - w);
      n.x += this.soft[i * 4] * w; n.y += this.soft[i * 4 + 1] * w; n.z += this.soft[i * 4 + 2] * w;
      n.normalize();
      normals.setXYZ(i, n.x, n.y, n.z);
    }
    g.computeBoundingBox();
    return g;
  }
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t };
}

function scaleRgb(c: Rgb, k: number): Rgb {
  return { r: c.r * k, g: c.g * k, b: c.b * k };
}

/** Tyvi on varjossa: kasvin keskelle ja rungon juurelle ei pääse valoa. */
const BASE_SHADE = 0.55;
const baseShade = (t: number, reach: number) => BASE_SHADE + (1 - BASE_SHADE) * Math.min(1, t / reach) ** 0.7;

interface LeafSpec {
  origin: Vector3;
  yaw: number;
  /** Nousukulma radiaaneina vaakatasosta. */
  pitch: number;
  length: number;
  width: number;
  /** Kärjen painuminen osuutena pituudesta. */
  droop: number;
  base: Rgb;
  tip: Rgb;
}

const tmpF = new Vector3();
const tmpS = new Vector3();
const tmpN = new Vector3();
const tmpP = new Vector3();

/** Lehti riveinä: jokaisella rivillä vasen reuna, keskisuoni ja oikea reuna. */
function addLeaf(b: Builder, spec: LeafSpec, style: LeafStyle, detail: number): void {
  const rows = style === 'solid' ? 3 + detail * 2 : 2 + detail;
  const f = tmpF.set(Math.cos(spec.pitch) * Math.sin(spec.yaw), Math.sin(spec.pitch), Math.cos(spec.pitch) * Math.cos(spec.yaw));
  const s = tmpS.crossVectors(f, UP);
  if (s.lengthSq() < 1e-6) s.set(1, 0, 0);
  s.normalize();
  const n = tmpN.crossVectors(s, f).normalize();
  const fold = spec.width * 0.12;

  let prev: number[] | null = null;
  for (let row = 0; row <= rows; row++) {
    const t = row / rows;
    const half = style === 'solid' ? (spec.width / 2) * Math.sqrt(Math.max(0, 4 * t * (1 - t))) : spec.width / 2;
    const center = tmpP.copy(spec.origin).addScaledVector(f, spec.length * t);
    center.y -= spec.droop * spec.length * t * t;
    const color = scaleRgb(mixRgb(spec.base, spec.tip, t), baseShade(t, 0.5));
    const left = b.vertex(center.clone().addScaledVector(s, -half), color, 0, t);
    const mid = b.vertex(center.clone().addScaledVector(n, fold * (1 - t)), color, 0.5, t);
    const right = b.vertex(center.clone().addScaledVector(s, half), color, 1, t);
    for (const index of [left, mid, right]) b.soften(index, UP, 0.35);
    if (prev) {
      b.tri(prev[0], left, prev[1]); b.tri(prev[1], left, mid);
      b.tri(prev[1], mid, prev[2]); b.tri(prev[2], mid, right);
    }
    prev = [left, mid, right];
  }
}

/** Monikulmainen pylväs (runko tai varsi), kapenee ylöspäin ja taipuu hieman. */
function addTrunk(b: Builder, height: number, radius: number, sides: number, rows: number, lean: number, color: Rgb, top: Rgb): void {
  let prev: number[] | null = null;
  for (let row = 0; row <= rows; row++) {
    const t = row / rows;
    const r = radius * (1 - 0.45 * t);
    const offset = lean * t * t;
    const ring: number[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      ring.push(b.vertex(new Vector3(Math.cos(a) * r + offset, height * t, Math.sin(a) * r), scaleRgb(mixRgb(color, top, t * 0.5), baseShade(t, 0.15))));
    }
    if (prev) {
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        b.tri(prev[i], ring[i], prev[j]);
        b.tri(prev[j], ring[i], ring[j]);
      }
    }
    prev = ring;
  }
}

/** Latvuston lehtimöykky: cutout-tilassa kuvioitu taso, solid-tilassa kupera monikulmio. */
function addCluster(
  b: Builder, center: Vector3, normal: Vector3, size: number, style: LeafStyle, detail: number, base: Rgb, tip: Rgb, crown: Vector3,
): void {
  const first = b.positions.length / 3;
  const s = tmpS.crossVectors(normal, UP);
  if (s.lengthSq() < 1e-6) s.set(1, 0, 0);
  s.normalize();
  const t = new Vector3().crossVectors(normal, s).normalize();
  if (style === 'cutout') {
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) =>
      b.vertex(center.clone().addScaledVector(s, u * size / 2).addScaledVector(t, v * size / 2), mixRgb(base, tip, (v + 1) / 2), (u + 1) / 2, (v + 1) / 2));
    b.tri(corners[0], corners[1], corners[2]);
    b.tri(corners[0], corners[2], corners[3]);
    softenToward(b, first, crown);
    return;
  }
  const sides = 6 + detail * 2;
  const mid = b.vertex(center.clone().addScaledVector(normal, size * 0.18), tip);
  const ring: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const wobble = 0.85 + 0.15 * Math.cos(a * 3);
    const p = center.clone().addScaledVector(s, Math.cos(a) * size / 2 * wobble).addScaledVector(t, Math.sin(a) * size / 2 * wobble);
    ring.push(b.vertex(p, base));
  }
  for (let i = 0; i < sides; i++) b.tri(mid, ring[i], ring[(i + 1) % sides]);
  softenToward(b, first, crown);
}

const tmpOut = new Vector3();

/** Latvuksen normaalit osoittamaan ulospäin latvuksen keskeltä, kuin se olisi yksi pyöreä muoto. */
function softenToward(b: Builder, first: number, crown: Vector3): void {
  for (let i = first; i < b.positions.length / 3; i++) {
    tmpOut.set(b.positions[i * 3], b.positions[i * 3 + 1], b.positions[i * 3 + 2]).sub(crown).normalize();
    b.soften(i, tmpOut, 0.7);
  }
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

function finish(b: Builder, height: number, mask: PlantShape['mask']): PlantShape {
  const geometry = b.build();
  const box = geometry.boundingBox!;
  const reach = Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z);
  return { geometry, height, reach, mask };
}

export function buildPlantShape(id: string, plant: PlantConfig, style: LeafStyle, detail: number): PlantShape {
  const b = new Builder();
  const stem = hexToLinear(plant.colors.stem);
  const leaf = hexToLinear(plant.colors.leaf);
  const tip = hexToLinear(plant.colors.tip);
  const random = rng(hashString(id));

  switch (plant.shape) {
    case 'kelp': {
      addTrunk(b, plant.height, 0.06, 3, 3 + detail * 2, 0.3, stem, leaf);
      for (let i = 0; i < plant.blades; i++) {
        const t = 0.2 + 0.8 * ((i + 0.5) / plant.blades);
        addLeaf(b, {
          origin: new Vector3(0.3 * t * t, plant.height * t, 0),
          yaw: i * 2.4 + random() * 0.6,
          pitch: 0.9 + random() * 0.3,
          length: plant.bladeLength * (0.7 + 0.5 * t),
          width: plant.bladeWidth,
          droop: 0.15,
          base: leaf, tip,
        }, style, detail);
      }
      return finish(b, plant.height + plant.bladeLength, 'leaf');
    }
    case 'rosette': {
      for (let i = 0; i < plant.leaves; i++) {
        addLeaf(b, {
          origin: new Vector3(0, 0.05, 0),
          yaw: i * GOLDEN + random() * 0.4,
          pitch: ((plant.lift + (random() - 0.5) * 20) * Math.PI) / 180,
          length: plant.leafLength * (0.8 + random() * 0.4),
          width: plant.leafWidth * (0.85 + random() * 0.3),
          droop: plant.droop,
          base: mixRgb(stem, leaf, 0.6), tip,
        }, style, detail);
      }
      return finish(b, Math.max(0.3, plant.leafLength * Math.sin((plant.lift * Math.PI) / 180)), 'leaf');
    }
    case 'tree': {
      const lean = plant.trunkHeight * 0.06;
      addTrunk(b, plant.trunkHeight, plant.trunkRadius, 4 + detail, 2 + detail, lean, stem, stem);
      const normal = new Vector3();
      const crown = new Vector3(lean, plant.trunkHeight - plant.canopyRadius * 0.5, 0);
      // Oma satunnaisjono väreille, jotta latvuksen muoto pysyy ennallaan.
      const shadeRandom = rng(hashString(`${id}#shade`));
      for (let i = 0; i < plant.clusters; i++) {
        const k = (i + 0.5) / plant.clusters;
        const r = plant.canopyRadius * Math.sqrt(k);
        const a = i * GOLDEN;
        const center = new Vector3(
          lean + Math.cos(a) * r,
          plant.trunkHeight + plant.canopyHeight * (1 - k) * (0.6 + random() * 0.4),
          Math.sin(a) * r,
        );
        normal.set(Math.cos(a) * k * 0.8, 1, Math.sin(a) * k * 0.8).normalize();
        const shade = 0.78 + 0.34 * shadeRandom();
        addCluster(b, center, normal, plant.clusterSize * (0.8 + random() * 0.4), style, detail, scaleRgb(leaf, shade), scaleRgb(tip, shade), crown);
      }
      return finish(b, plant.trunkHeight + plant.canopyHeight, 'cluster');
    }
  }
}
