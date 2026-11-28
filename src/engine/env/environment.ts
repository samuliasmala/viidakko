import {
  Color, DirectionalLight, DoubleSide, HemisphereLight, MathUtils, Mesh, MeshBasicNodeMaterial,
  PlaneGeometry, Vector3, type Node, type PerspectiveCamera, type Scene,
} from 'three/webgpu';
import {
  abs, cameraPosition, clamp, cos, dot, exp, float, fog, frontFacing, length, max, mix, normalize, positionLocal,
  positionView, positionWorld, positionWorldDirection, pow, reflect, select, sin, smoothstep, time,
  uniform, vec2, vec3,
} from 'three/tsl';
import type { WorldConfig } from '../content/schema.ts';
import type { QualityProfile } from '../../quality/profiles.ts';
import { look, sampleDetail, setLook } from './look.ts';
import { ShoreMap } from './shore-map.ts';

const WATER_SIZE = 100;
/** Veden taitekerroin: määrää, missä kulmassa taivas näkyy pinnan läpi alhaalta. */
const WATER_IOR = 1.33;

/** Taivas, sumu, valot ja vedenpinta. Päivittää sumun sen mukaan, onko kamera veden alla. */
export class Environment {
  readonly sun = new DirectionalLight();
  readonly hemi = new HemisphereLight();
  readonly water: Mesh;
  readonly underwater = uniform(0);

  private readonly zenith = uniform(new Color());
  private readonly horizon = uniform(new Color());
  private readonly sunColor = uniform(new Color());
  private readonly sunDir = look.sunDir;
  /** Auringon suunta veden alta katsottuna: pinta taittaa sen lähemmäs pystyä. */
  private readonly sunDirUnder = uniform(new Vector3(0, 1, 0));
  private readonly shaftAxisA = uniform(new Vector3(1, 0, 0));
  private readonly shaftAxisB = uniform(new Vector3(0, 0, 1));
  private readonly sunDiscCos = uniform(0.999);
  private readonly sunGlow = uniform(0.5);
  private readonly cloudColor = uniform(new Color());
  private readonly cloudShade = uniform(new Color());
  private readonly cloudThreshold = uniform(0.6);
  private readonly cloudFrequency = uniform(1);
  private readonly cloudSpeed = uniform(1);
  private readonly underFog = uniform(new Color());
  /** Veden väri kameran syvyydellä: syvemmällä tummempi. */
  private readonly underAmbient = uniform(new Color());
  private readonly shafts = uniform(0);
  private readonly fogNear = uniform(0);
  private readonly fogFar = uniform(100);
  private readonly shallow = uniform(new Color());
  private readonly deep = uniform(new Color());
  private readonly fromBelow = uniform(new Color());
  private readonly foamColor = uniform(new Color());
  private readonly depthFade = uniform(9);
  private readonly clarity = uniform(5);
  private readonly foamWidth = uniform(4);
  private readonly waterLevel = look.waterLevel;
  private readonly waveHeight = uniform(0.1);
  private readonly waterOrigin = uniform(new Vector3());
  private readonly waterScale = uniform(1);
  private readonly shore: ShoreMap;
  private world!: WorldConfig;
  private profile: QualityProfile;

  constructor(scene: Scene, world: WorldConfig, profile: QualityProfile) {
    this.profile = profile;
    this.shore = new ShoreMap(profile.shoreMapSize);
    scene.add(this.hemi, this.sun, this.sun.target);

    const skyShafts = this.shaftLight(positionWorldDirection);
    const underSky = this.underwaterColor(positionWorldDirection);
    scene.backgroundNode = mix(this.skyColor(positionWorldDirection), skyShafts ? underSky.add(skyShafts) : underSky, this.underwater);
    // Etäisyys eikä syvyys: lohkot ladataan säteittäin, joten ruudun reunoillakin maailman raja peittyy.
    const distance = length(positionView);
    const toFragment = normalize(positionWorld.sub(cameraPosition));
    // Veden alla näkyvyys heikkenee tasaisesti heti kameran edestä, ilmassa vasta kaukana.
    const murk = float(1).sub(exp(distance.div(this.fogFar).mul(-3)));
    let underFog = this.underwaterColor(toFragment);
    const shafts = this.shaftLight(toFragment);
    // Säteet näkyvät jo lähellä, vaikka vesi samenee vasta kauempana: jako kumoaa sumun oman kertoimen.
    if (shafts) underFog = underFog.add(shafts.mul(float(1).sub(exp(distance.div(this.fogFar).mul(-14))).div(max(murk, 0.001))));
    scene.fogNode = fog(
      mix(this.horizon, underFog, this.underwater),
      mix(smoothstep(this.fogNear, this.fogFar, distance), murk, this.underwater),
    );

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
    const dir = this.sunDir.value;
    const horizontal = Math.hypot(dir.x, dir.z);
    const bent = horizontal / WATER_IOR;
    const k = horizontal > 1e-6 ? bent / horizontal : 0;
    const under = this.sunDirUnder.value.set(dir.x * k, Math.sqrt(1 - bent * bent), dir.z * k);
    this.shaftAxisA.value.set(under.y, -under.x, 0).normalize();
    this.shaftAxisB.value.crossVectors(under, this.shaftAxisA.value);
    this.sunDiscCos.value = Math.cos(MathUtils.degToRad(sky.sun.size / 2));
    this.sunGlow.value = sky.sun.glow;
    this.sun.color.set(sky.sun.color);
    // Three.js laskee valot fysikaalisesti; π:llä kertominen tekee sisällön arvosta 1 "tavallisen kirkkaan".
    this.sun.intensity = sky.sun.intensity * Math.PI;
    this.hemi.color.set(sky.ambient.sky);
    this.hemi.groundColor.set(sky.ambient.ground);
    this.hemi.intensity = sky.ambient.intensity * Math.PI;
    this.cloudColor.value.set(sky.clouds.color);
    this.cloudShade.value.set(sky.clouds.shade);
    this.cloudThreshold.value = 0.8 - sky.clouds.cover * 0.5;
    this.cloudFrequency.value = 1 / sky.clouds.scale;
    this.cloudSpeed.value = sky.clouds.speed;
    this.underFog.value.set(water.underwaterFog);
    this.shallow.value.set(water.shallowColor);
    this.deep.value.set(water.deepColor);
    this.fromBelow.value.set(water.surfaceFromBelow);
    this.foamColor.value.set(water.foamColor);
    this.depthFade.value = water.depthFade;
    this.clarity.value = water.clarity;
    this.foamWidth.value = water.foamWidth;
    this.waterLevel.value = water.level;
    this.waveHeight.value = water.waveHeight;
    this.water.position.y = water.level;
    this.shore.update(world.terrain, water.level);
  }

  update(camera: PerspectiveCamera, viewDistance: number, shadowCenter: Vector3): void {
    const { water } = this.world;
    const depth = water.level - camera.position.y;
    const under = depth > 0;
    this.underwater.value = under ? 1 : 0;
    if (under) {
      const light = 1 - MathUtils.smoothstep(depth, 0, water.caustics.depth);
      this.underAmbient.value.copy(this.underFog.value).multiplyScalar(0.7 + 0.4 * light);
      this.shafts.value = water.lightShafts * light;
      this.fogNear.value = 0;
      this.fogFar.value = Math.min(viewDistance, water.visibility * this.profile.underwaterVisibility);
    } else {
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

  /** Taivaan väri katselusuunnassa: liukuväri, aurinko hehkuineen ja pilvet. */
  private skyColor(dir: Node<'vec3'>): Node<'vec3'> {
    const facing = max(dot(dir, this.sunDir), 0);
    const edge = float(1).sub(this.sunDiscCos).mul(0.2);
    const disc = smoothstep(this.sunDiscCos.sub(edge), this.sunDiscCos.add(edge), facing);
    const glow = pow(facing, 6).mul(0.18).add(pow(facing, 90).mul(0.7)).mul(this.sunGlow);
    const sky = mix(this.horizon, this.zenith, smoothstep(0, 0.55, max(dir.y, 0))).add(this.sunColor.mul(disc.mul(4).add(glow)));

    // Pilvet ovat taso katsojan yläpuolella; horisontissa ne litistyvät ja haalistuvat.
    const p = dir.xz.div(max(dir.y, 0).add(0.6)).mul(this.cloudFrequency);
    const drift = time.mul(this.cloudSpeed).mul(0.003);
    const baseUv = p.mul(0.75).add(drift.mul(vec2(1, 0.35)));
    const base = sampleDetail(baseUv);
    // Kevyin taso lukee hienomman muodon saman näytteen toisesta kanavasta.
    const lumps = this.profile.cloudDetail >= 2 ? sampleDetail(p.mul(2.1).add(drift.mul(vec2(1.7, -0.6)))).r : base.r;
    let density: Node<'float'> = base.a.mul(0.64).add(lumps.mul(0.36));
    if (this.profile.cloudDetail >= 3) density = density.add(sampleDetail(p.mul(4.6).add(drift.mul(vec2(2.4, 0.8)))).g.sub(0.5).mul(0.07));
    const cover = smoothstep(this.cloudThreshold, this.cloudThreshold.add(0.05), density).mul(smoothstep(0.015, 0.14, dir.y));
    let lit: Node<'float'>;
    if (this.profile.cloudDetail >= 2) {
      // Tiheys auringon suunnassa kertoo, kumpi puoli pilvestä on varjossa.
      const towardSun = sampleDetail(baseUv.add(this.sunDir.xz.mul(0.05))).a;
      lit = clamp(base.a.sub(towardSun).mul(2.6).add(0.72), 0, 1);
    } else {
      lit = float(1).sub(smoothstep(this.cloudThreshold.add(0.1), this.cloudThreshold.add(0.4), density).mul(0.55));
    }
    const cloud = mix(this.cloudShade, this.cloudColor, lit).add(this.sunColor.mul(pow(facing, 12).mul(0.25)));
    return mix(sky, cloud, cover.mul(0.94));
  }

  /** Veden väri katselusuunnassa veden alla: ylhäältä valoisa, auringon suunnassa hohtava. */
  private underwaterColor(dir: Node<'vec3'>): Node<'vec3'> {
    const toSun = max(dot(dir, this.sunDirUnder), 0);
    const ambient = this.underAmbient.mul(mix(float(0.6), float(2), smoothstep(-0.4, 0.95, dir.y)));
    return ambient.add(this.sunColor.rgb.mul(this.underAmbient.rgb).mul(pow(toSun, 5).mul(0.66)));
  }

  /** Valonsäteet veden alla, tai null, jos profiili ei salli niitä. */
  private shaftLight(dir: Node<'vec3'>): Node<'vec3'> | null {
    if (this.profile.lightShafts < 1) return null;
    const toSun = max(dot(dir, this.sunDirUnder), 0);
    // Säteet lähtevät auringon suunnasta kuin viuhka; kuvio luetaan kehää pitkin, joten se on saumaton.
    const around = normalize(vec2(dot(dir, this.shaftAxisA), dot(dir, this.shaftAxisB)).add(1e-4));
    let streaks: Node<'float'> = smoothstep(0.45, 0.85, sampleDetail(around.mul(1.3).add(time.mul(vec2(0.006, 0.004)))).a);
    if (this.profile.lightShafts >= 2) {
      streaks = streaks.mul(0.7).add(smoothstep(0.5, 0.9, sampleDetail(around.mul(3.7).sub(time.mul(vec2(0.005, 0.009)))).r).mul(0.45));
    }
    const strength = streaks.mul(toSun.mul(toSun).mul(0.75).add(0.25)).mul(smoothstep(-0.3, 0.3, dir.y)).mul(this.shafts);
    return this.sunColor.rgb.mul(mix(this.underAmbient, this.fromBelow, 0.4).rgb).mul(strength.mul(0.5));
  }

  private createWater(profile: QualityProfile): Mesh {
    // Taso skaalataan piirtoetäisyyden mukaan ja seuraa kameraa.
    const geometry = new PlaneGeometry(WATER_SIZE, WATER_SIZE, profile.waterSegments, profile.waterSegments);
    geometry.rotateX(-Math.PI / 2);
    const material = new MeshBasicNodeMaterial({ transparent: true, side: DoubleSide, depthWrite: false });

    const xz = positionWorld.xz;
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
    // Pienet väreet tulevat kohinakuvasta: ne rikkovat heijastuksen ja saavat auringon kimaltamaan.
    const ripplesA = sampleDetail(xz.mul(0.13).add(t.mul(vec2(0.021, 0.012))));
    let ripple: Node<'vec2'> = vec2(ripplesA.r, ripplesA.a).sub(0.5);
    if (profile.waterDetail >= 2) {
      const ripplesB = sampleDetail(xz.mul(0.047).sub(t.mul(vec2(0.009, 0.015))));
      ripple = ripple.mul(0.6).add(vec2(ripplesB.a, ripplesB.r).sub(0.5).mul(0.7));
    }
    const normal = normalize(vec3(
      slopeX.mul(this.waveHeight).mul(-4).add(ripple.x.mul(0.2)), 1, slopeZ.mul(this.waveHeight).mul(-4).add(ripple.y.mul(0.2)),
    ));
    const view = normalize(cameraPosition.sub(positionWorld));
    const facing = abs(dot(normal, view));
    const fresnel = pow(float(1).sub(facing), 3);

    const shore = this.shore.sample(xz);
    const depth = this.waterLevel.sub(shore.x);
    const bodyColor = mix(this.shallow, this.deep, smoothstep(0, this.depthFade, depth).mul(facing.mul(0.25).add(0.75)));
    const mirrored = reflect(view.negate(), normal);
    const skyMirror = mix(this.horizon, this.zenith, smoothstep(0, 0.55, max(mirrored.y, 0)));
    const sunMirror = max(dot(mirrored, this.sunDir), 0);
    // Hienot läikät samasta näytteestä antavat pinnalle rakennetta myös kevyimmällä tasolla.
    let glint: Node<'float'> = pow(sunMirror, 260).mul(3).add(smoothstep(0.88, 0.97, ripplesA.g).mul(fresnel).mul(0.3));
    if (profile.waterDetail >= 2) {
      // Yksittäiset kimalteet auringon sillassa.
      const sparkle = smoothstep(0.8, 0.92, sampleDetail(xz.mul(0.61).add(t.mul(vec2(-0.03, 0.045)))).g);
      glint = glint.add(sparkle.mul(pow(sunMirror, profile.waterDetail >= 3 ? 14 : 24)).mul(2.2));
    }

    // Vaahto: yhtenäinen, edestakaisin liikkuva reuna vesirajassa ja rantaa kohti vyöryvät raidat sen takana.
    const offshore = shore.y;
    const lap = sin(t.mul(1.1).add(ripplesA.r.mul(6.3))).mul(0.5).add(0.5);
    const edge = float(1).sub(smoothstep(0.1, lap.mul(0.6).add(0.35), offshore));
    const bands = smoothstep(0.55, 0.92, sin(offshore.div(this.foamWidth.add(0.001)).mul(15).add(t.mul(1.4)).add(ripplesA.a.mul(4))));
    // Syvyysraja estää vaahdon jyrkillä vedenalaisilla rinteillä, joilla etäisyysarvio on liian pieni.
    const reach = float(1).sub(smoothstep(this.foamWidth.mul(0.3), this.foamWidth.add(0.001), offshore))
      .mul(float(1).sub(smoothstep(this.foamWidth.mul(0.2), this.foamWidth.mul(0.4).add(0.001), depth)));
    const foam = clamp(edge.add(bands.mul(reach).mul(smoothstep(0.3, 0.55, ripplesA.g)).mul(0.8)), 0, 1)
      .mul(smoothstep(-0.6, 0, offshore)).mul(clamp(this.foamWidth.mul(100), 0, 1));

    const above = mix(mix(bodyColor, skyMirror, fresnel.mul(0.75)).add(this.sunColor.mul(glint)), this.foamColor, foam);
    const clear = smoothstep(0, this.clarity, depth);
    const aboveOpacity = max(mix(mix(float(0.1), float(0.94), clear), float(0.97), fresnel), foam.mul(0.92));

    // Alhaalta taivas näkyy vain suoraan ylhäältä pyöreästä ikkunasta; sen ulkopuolella pinta peilaa syvyyttä.
    const windowCos = Math.sqrt(1 - 1 / (WATER_IOR * WATER_IOR));
    const window = smoothstep(windowCos - 0.07, windowCos + 0.05, facing.add(ripple.x.mul(0.25)));
    const upward = normalize(view.negate().add(vec3(ripple.x, 0, ripple.y).mul(0.35)));
    const sunThrough = pow(max(dot(upward, this.sunDirUnder), 0), 40).mul(2.5).add(pow(max(dot(upward, this.sunDirUnder), 0), 6).mul(0.5));
    const skyThrough = this.fromBelow.mul(ripple.y.mul(0.35).add(1)).add(this.sunColor.mul(sunThrough));
    const mirrorBelow = mix(this.underAmbient.mul(0.8), this.deep, 0.35).mul(ripple.x.add(ripple.y).mul(0.5).add(1));
    const belowColor = mix(mirrorBelow, skyThrough, window);

    material.colorNode = select(frontFacing, above, belowColor);
    material.opacityNode = select(frontFacing, aboveOpacity, float(0.96));

    return new Mesh(geometry, material);
  }
}
