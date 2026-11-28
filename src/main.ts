import './style.css';
import { MathUtils, NeutralToneMapping, PerspectiveCamera, Scene, WebGPURenderer } from 'three/webgpu';
import { onContentChange, readContent } from './engine/content/load.ts';
import type { Content } from './engine/content/parse.ts';
import { Environment } from './engine/env/environment.ts';
import { Particles } from './engine/env/particles.ts';
import { createPostProcessing } from './engine/post.ts';
import { ChunkManager } from './engine/world/chunks.ts';
import { Vegetation } from './engine/vegetation/vegetation.ts';
import { Player } from './engine/player.ts';
import { Input } from './engine/input.ts';
import { Hud, type HudStats } from './engine/hud.ts';
import { Bench } from './engine/bench.ts';
import { ErrorBox, showFatal, showStart } from './engine/overlay.ts';
import { PROFILES, isQualityLevel, type QualityProfile } from './quality/profiles.ts';
import { describeGpu, guessLevel, loadSaved, save } from './quality/detect.ts';
import { Governor } from './quality/governor.ts';

async function start(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const errorBox = new ErrorBox();
  const initial = readContent();
  if (!initial.ok) {
    errorBox.show(initial.errors, false);
    return;
  }
  let content: Content = initial.content;

  const gpu = await describeGpu();
  const saved = loadSaved();
  const forced = params.get('quality');
  const level = isQualityLevel(forced) ? forced : saved && saved.gpu === gpu ? saved.level : guessLevel(gpu);
  const leaves = params.get('leaves');
  const profile: QualityProfile = { ...PROFILES[level] };
  if (leaves === 'solid' || leaves === 'cutout') profile.leafStyle = leaves;
  const remembered = saved && saved.gpu === gpu && saved.level === level;

  const renderer = new WebGPURenderer({ antialias: profile.antialias, forceWebGL: params.has('webgl') });
  await renderer.init();
  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = profile.shadows;
  renderer.setSize(innerWidth, innerHeight);
  document.body.append(renderer.domElement);

  const scene = new Scene();
  const camera = new PerspectiveCamera(70, innerWidth / innerHeight, 0.1, profile.viewDistance);
  const env = new Environment(scene, content.world, profile);
  env.enableShadows();
  const particles = new Particles(scene, content.world, profile);
  const post = createPostProcessing(renderer, scene, camera, profile);
  const vegetation = new Vegetation(scene, profile, profile.leafStyle);
  const chunks = new ChunkManager(scene, content, profile, vegetation);
  const player = new Player(content.world);
  const input = new Input(renderer.domElement);
  const hud = new Hud();

  const benchMode = params.has('bench');
  const resume = remembered && !benchMode;
  const governor = new Governor(profile, resume ? saved.renderScale : 1, resume ? saved.distanceScale : 1, () => {
    applyResolution();
    if (!forced) save({ level, gpu, renderScale: governor.renderScale, distanceScale: governor.distanceScale });
  });
  governor.frozen = benchMode;

  function applyResolution(): void {
    renderer.setPixelRatio(Math.min(devicePixelRatio, profile.maxPixelRatio) * governor.renderScale);
  }
  applyResolution();
  function fitCamera(): void {
    camera.aspect = innerWidth / innerHeight;
    // Pystyasennossa pidetään vaakasuuntainen näkökenttä riittävän leveänä.
    const horizontal = MathUtils.degToRad(80);
    camera.fov = camera.aspect >= 1 ? 70 : Math.min(105, MathUtils.radToDeg(2 * Math.atan(Math.tan(horizontal / 2) / camera.aspect)));
    camera.updateProjectionMatrix();
  }
  fitCamera();
  addEventListener('resize', () => {
    fitCamera();
    renderer.setSize(innerWidth, innerHeight);
  });

  if (import.meta.env.DEV) Object.assign(window, { __debug: { scene, camera, renderer, player, chunks, env, governor } });

  const { spawn } = content.world;
  player.teleport(spawn.position[0], null, spawn.position[1], spawn.heading);

  onContentChange((result) => {
    if (!result.ok) {
      errorBox.show(result.errors, true);
      return;
    }
    errorBox.hide();
    content = result.content;
    env.apply(content.world);
    particles.apply(content.world);
    chunks.setContent(content);
    player.setWorld(content.world);
  });

  input.onKey('KeyH', () => hud.toggle());
  for (let i = 1; i <= 9; i++) {
    input.onKey(`Digit${i}`, () => {
      const vp = content.world.viewpoints[i - 1];
      if (vp) player.teleport(vp.position[0], vp.position[1], vp.position[2], vp.heading, vp.pitch);
    });
  }

  const bench = benchMode
    ? new Bench(content.world, Math.max(1, Number(params.get('loops')) || 1), {
        device: params.get('device') ?? '', level, backend, gpu, leafStyle: profile.leafStyle,
        renderScale: governor.renderScale, distanceScale: governor.distanceScale,
      })
    : null;

  const stats: HudStats = {
    fps: 0, frameMs: 0, level, backend, renderScale: 1, distanceScale: 1, viewDistance: 0,
    chunks: 0, plants: 0, leafStyle: profile.leafStyle, mode: 'walk', position: camera.position,
  };
  let last = performance.now();
  renderer.setAnimationLoop((now: number) => {
    const dtMs = now - last;
    last = now;
    const dt = Math.min(dtMs / 1000, 0.1);
    const viewDistance = profile.viewDistance * governor.distanceScale;

    if (bench) {
      bench.fly(dt, camera);
    } else {
      input.poll();
      player.update(dt, input);
      player.applyToCamera(camera);
    }
    if (camera.far !== viewDistance) {
      camera.far = viewDistance;
      camera.updateProjectionMatrix();
    }
    chunks.update(dt, camera.position, viewDistance);
    env.update(camera, viewDistance, camera.position);
    particles.update(env.underwater.value > 0);
    if (post) post.render();
    else renderer.render(scene, camera);
    bench?.record(dtMs, renderer);

    governor.sample(dtMs, chunks.busy);
    stats.fps = governor.lastFps;
    stats.frameMs = dtMs;
    stats.renderScale = governor.renderScale;
    stats.distanceScale = governor.distanceScale;
    stats.viewDistance = viewDistance;
    stats.chunks = chunks.loadedCount;
    stats.plants = chunks.plantCount;
    stats.mode = player.mode;
    hud.update(now, renderer, stats);
  });

  if (!bench) showStart(level, backend, matchMedia('(pointer: coarse)').matches, () => {
    if (matchMedia('(pointer: fine)').matches) renderer.domElement.requestPointerLock();
  });
}

start().catch((error: unknown) => {
  console.error(error);
  showFatal(`Maailman käynnistys epäonnistui: ${error instanceof Error ? error.message : String(error)}`);
});
