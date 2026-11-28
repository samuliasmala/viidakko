import {
  Color, DirectionalLight, DoubleSide, HemisphereLight, Mesh, MeshBasicNodeMaterial,
  PlaneGeometry, Vector3, type Node, type PerspectiveCamera, type Scene,
} from 'three/webgpu';
import {
  abs, cameraPosition, cos, dot, float, fog, frontFacing, length, max, mix, normalize, positionLocal,
  positionView, positionWorld, positionWorldDirection, pow, select, sin, smoothstep, time,
  uniform, vec3,
} from 'three/tsl';
import type { WorldConfig } from '../content/schema.ts';
import type { QualityProfile } from '../../quality/profiles.ts';
import { setLook } from './look.ts';

const WATER_SIZE = 100;

/** Taivas, sumu, valot ja vedenpinta. Päivittää sumun sen mukaan, onko kamera veden alla. */
export class Environment {
  readonly sun = new DirectionalLight();
  readonly hemi = new HemisphereLight();
  readonly water: Mesh;
  readonly underwater = uniform(0);

  private readonly zenith = uniform(new Color());
  private readonly horizon = uniform(new Color());
  private readonly sunColor = uniform(new Color());
  private readonly sunDir = uniform(new Vector3(0, 1, 0));
  private readonly underFog = uniform(new Color());
  private readonly fogColor = uniform(new Color());
  private readonly fogNear = uniform(0);
  private readonly fogFar = uniform(100);
  private readonly shallow = uniform(new Color());
  private readonly deep = uniform(new Color());
  private readonly fromBelow = uniform(new Color());
  private readonly waterLevel = uniform(0);
  private readonly waveHeight = uniform(0.1);
  private readonly waterOrigin = uniform(new Vector3());
  private readonly waterScale = uniform(1);
  private world!: WorldConfig;
  private profile: QualityProfile;

  constructor(scene: Scene, world: WorldConfig, profile: QualityProfile) {
    this.profile = profile;
    scene.add(this.hemi, this.sun, this.sun.target);

    const dir = positionWorldDirection;
    const sky = mix(this.horizon, this.zenith, smoothstep(0, 0.55, max(dir.y, 0)))
      .add(this.sunColor.mul(pow(max(dot(dir, this.sunDir), 0), 600).mul(3)));
    const below = mix(this.underFog, this.underFog.mul(1.6), smoothstep(-0.2, 1, dir.y));
    scene.backgroundNode = mix(sky, below, this.underwater);
    // Etäisyys eikä syvyys: lohkot ladataan säteittäin, joten ruudun reunoillakin maailman raja peittyy.
    scene.fogNode = fog(this.fogColor, smoothstep(this.fogNear, this.fogFar, length(positionView)));

    this.water = this.createWater(profile);
    scene.add(this.water);
    this.apply(world);
  }

  apply(world: WorldConfig): void {
    this.world = world;
    const { sky, water } = world;
    setLook(world, this.profile);
    this.zenith.value.set(sky.zenith);
    this.horizon.value.set(sky.horizon);
    this.sunColor.value.set(sky.sun.color);
    this.sunDir.value.fromArray(sky.sun.direction).normalize();
    this.sun.color.set(sky.sun.color);
    // Three.js laskee valot fysikaalisesti; π:llä kertominen tekee sisällön arvosta 1 "tavallisen kirkkaan".
    this.sun.intensity = sky.sun.intensity * Math.PI;
    this.hemi.color.set(sky.ambient.sky);
    this.hemi.groundColor.set(sky.ambient.ground);
    this.hemi.intensity = sky.ambient.intensity * Math.PI;
    this.underFog.value.set(water.underwaterFog);
    this.shallow.value.set(water.shallowColor);
    this.deep.value.set(water.deepColor);
    this.fromBelow.value.set(water.surfaceFromBelow);
    this.waterLevel.value = water.level;
    this.waveHeight.value = water.waveHeight;
    this.water.position.y = water.level;
  }

  update(camera: PerspectiveCamera, viewDistance: number, shadowCenter: Vector3): void {
    const under = camera.position.y < this.world.water.level;
    this.underwater.value = under ? 1 : 0;
    if (under) {
      this.fogColor.value.copy(this.underFog.value);
      this.fogNear.value = 0;
      this.fogFar.value = Math.min(viewDistance, this.world.water.visibility * this.profile.underwaterVisibility);
    } else {
      this.fogColor.value.copy(this.horizon.value);
      this.fogNear.value = viewDistance * 0.5;
      this.fogFar.value = viewDistance * 0.95;
    }

    this.waterScale.value = (viewDistance * 2) / WATER_SIZE;
    // Siirretään verteksivälin verran, jotta aallot pysyvät samoissa maailman kohdissa.
    const snap = (WATER_SIZE * this.waterScale.value) / this.profile.waterSegments;
    this.water.position.x = Math.round(camera.position.x / snap) * snap;
    this.water.position.z = Math.round(camera.position.z / snap) * snap;
    this.water.scale.set(this.waterScale.value, 1, this.waterScale.value);
    this.waterOrigin.value.copy(this.water.position);

    // Valon suunta tulee sijainnin ja kohteen erotuksesta, joten etäisyys ei saa olla nolla.
    const r = Math.max(this.profile.shadowRadius, 50);
    this.sun.position.copy(shadowCenter).addScaledVector(this.sunDir.value, r * 2);
    this.sun.target.position.copy(shadowCenter);
  }

  enableShadows(): void {
    const r = this.profile.shadowRadius;
    if (!this.profile.shadows) return;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(this.profile.shadowMapSize, this.profile.shadowMapSize);
    const cam = this.sun.shadow.camera;
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r;
    cam.near = 1; cam.far = r * 4;
    this.sun.shadow.bias = -0.0005;
  }

  private createWater(profile: QualityProfile): Mesh {
    // Taso skaalataan piirtoetäisyyden mukaan ja seuraa kameraa.
    const geometry = new PlaneGeometry(WATER_SIZE, WATER_SIZE, profile.waterSegments, profile.waterSegments);
    geometry.rotateX(-Math.PI / 2);
    const material = new MeshBasicNodeMaterial({ transparent: true, side: DoubleSide, depthWrite: false });

    const wx = positionWorld.x;
    const wz = positionWorld.z;
    const t = time;
    const wave = (x: Node<'float'>, z: Node<'float'>) =>
      sin(x.mul(0.16).add(t.mul(1.1))).mul(0.6).add(sin(z.mul(0.23).sub(t.mul(0.8)).add(x.mul(0.07))).mul(0.4));
    const local = positionLocal;
    material.positionNode = vec3(local.x, wave(
      local.x.mul(this.waterScale).add(this.waterOrigin.x),
      local.z.mul(this.waterScale).add(this.waterOrigin.z),
    ).mul(this.waveHeight), local.z);

    const slopeX = cos(wx.mul(0.16).add(t.mul(1.1))).mul(0.6 * 0.16).add(cos(wz.mul(0.23).sub(t.mul(0.8)).add(wx.mul(0.07))).mul(0.4 * 0.07));
    const slopeZ = cos(wz.mul(0.23).sub(t.mul(0.8)).add(wx.mul(0.07))).mul(0.4 * 0.23);
    const normal = normalize(vec3(slopeX.mul(this.waveHeight).mul(-4), 1, slopeZ.mul(this.waveHeight).mul(-4)));
    const view = normalize(cameraPosition.sub(positionWorld));
    const facing = abs(dot(normal, view));
    const fresnel = pow(float(1).sub(facing), 3);
    const glint = pow(max(dot(normalize(view.add(this.sunDir)), normal), 0), 220).mul(this.sunColor).mul(2);

    const above = mix(mix(this.shallow, this.deep, facing.mul(0.6)), this.horizon, fresnel.mul(0.8)).add(glint);
    const belowColor = mix(this.fromBelow, this.underFog, float(1).sub(smoothstep(0.05, 0.4, facing)));
    material.colorNode = select(frontFacing, above, belowColor);
    material.opacityNode = select(frontFacing, mix(float(0.72), float(0.97), fresnel), float(0.92));

    return new Mesh(geometry, material);
  }
}
