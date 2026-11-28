import { MathUtils, Vector3, type PerspectiveCamera } from 'three/webgpu';
import type { WorldConfig } from './content/schema.ts';
import type { Input } from './input.ts';
import { terrainHeight } from './world/terrain.ts';

const EYE_HEIGHT = 1.5;
const WALK_SPEED = 4.5;
const SWIM_SPEED = 3.5;
const FAST = 2.2;
/** Silmien vähimmäiskorkeus pinnalla kelluessa: pinnan yläpuolella, jotta vesiraja ei leikkaa kuvaa. */
const MIN_FLOAT_HEIGHT = 0.35;
const MIN_ABOVE_GROUND = 0.6;

export type Movement = 'walk' | 'swim';

/** Kulkija: kävelee maalla, ui vedessä. Tila vaihtuu veden syvyyden mukaan ilman latausta. */
export class Player {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  yaw = 0;
  pitch = 0;
  mode: Movement = 'walk';

  private world: WorldConfig;
  private readonly look = { x: 0, y: 0 };
  private readonly forward = new Vector3();
  private readonly right = new Vector3();
  private readonly wish = new Vector3();

  constructor(world: WorldConfig) {
    this.world = world;
  }

  setWorld(world: WorldConfig): void {
    this.world = world;
  }

  /** Aallot eivät saa ulottua kelluvan kameran tasolle. */
  private get floatHeight(): number {
    return Math.max(MIN_FLOAT_HEIGHT, this.world.water.waveHeight + 0.2);
  }

  /** Uimaan siirrytään, kun kävellessä silmät painuisivat kellumiskorkeuden alle. */
  private get swimDepth(): number {
    return EYE_HEIGHT - this.floatHeight;
  }

  groundAt(x: number, z: number): number {
    return terrainHeight(this.world.terrain, x, z);
  }

  teleport(x: number, y: number | null, z: number, headingDeg: number, pitchDeg = 0): void {
    const ground = this.groundAt(x, z);
    this.position.set(x, y ?? ground + EYE_HEIGHT, z);
    if (this.position.y < ground + MIN_ABOVE_GROUND) this.position.y = ground + EYE_HEIGHT;
    this.yaw = MathUtils.degToRad(headingDeg);
    this.pitch = MathUtils.degToRad(pitchDeg);
    this.velocity.set(0, 0, 0);
    this.mode = this.position.y < this.world.water.level + this.floatHeight - 0.01 || this.depthAt(x, z) > this.swimDepth ? 'swim' : 'walk';
  }

  update(dt: number, input: Input): void {
    input.consumeLook(this.look);
    this.yaw -= this.look.x;
    this.pitch = MathUtils.clamp(this.pitch - this.look.y, -1.45, 1.45);

    const level = this.world.water.level;
    const ground = this.groundAt(this.position.x, this.position.z);
    const depth = level - ground;
    if (this.mode === 'walk' && depth > this.swimDepth) this.mode = 'swim';
    else if (this.mode === 'swim' && depth < this.swimDepth - 0.2 && this.position.y - ground < EYE_HEIGHT + 0.3) this.mode = 'walk';

    const cy = Math.cos(this.yaw);
    const sy = Math.sin(this.yaw);
    this.right.set(cy, 0, -sy);
    if (this.mode === 'walk') this.walk(dt, input, sy, cy);
    else this.swim(dt, input, sy, cy);

    const r = this.world.bounds.radius;
    const dist = Math.hypot(this.position.x, this.position.z);
    if (dist > r) {
      this.position.x *= r / dist;
      this.position.z *= r / dist;
    }
  }

  applyToCamera(camera: PerspectiveCamera): void {
    camera.position.copy(this.position);
    camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  private walk(dt: number, input: Input, sy: number, cy: number): void {
    const speed = WALK_SPEED * (input.fast ? FAST : 1);
    this.forward.set(-sy, 0, -cy);
    this.wish.set(0, 0, 0).addScaledVector(this.forward, input.forward).addScaledVector(this.right, input.right);
    if (this.wish.lengthSq() > 1) this.wish.normalize();
    const blend = 1 - Math.exp(-12 * dt);
    this.velocity.x += (this.wish.x * speed - this.velocity.x) * blend;
    this.velocity.z += (this.wish.z * speed - this.velocity.z) * blend;
    this.velocity.y = 0;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    const target = this.groundAt(this.position.x, this.position.z) + EYE_HEIGHT;
    this.position.y += (target - this.position.y) * (1 - Math.exp(-15 * dt));
  }

  private swim(dt: number, input: Input, sy: number, cy: number): void {
    const speed = SWIM_SPEED * (input.fast ? FAST : 1);
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    this.forward.set(-sy * cp, sp, -cy * cp);
    this.wish.set(0, 0, 0)
      .addScaledVector(this.forward, input.forward)
      .addScaledVector(this.right, input.right);
    this.wish.y += input.up;
    if (this.wish.lengthSq() > 1) this.wish.normalize();
    const blend = 1 - Math.exp(-4 * dt);
    this.velocity.x += (this.wish.x * speed - this.velocity.x) * blend;
    this.velocity.y += (this.wish.y * speed - this.velocity.y) * blend;
    this.velocity.z += (this.wish.z * speed - this.velocity.z) * blend;
    this.position.addScaledVector(this.velocity, dt);

    const level = this.world.water.level;
    const top = level + this.floatHeight;
    // Noste: pinnan lähellä ilman pystysuuntaista ohjausta kamera nousee kellumaan,
    // ettei se jää aaltojen tasolle puoliksi veden alle.
    const band = this.world.water.waveHeight + 0.5;
    if (input.up === 0 && this.wish.y > -0.1 && this.position.y > level - band && this.position.y < top) {
      this.position.y = Math.min(top, this.position.y + 1.5 * dt);
    }
    if (this.position.y > top) {
      this.position.y = top;
      if (this.velocity.y > 0) this.velocity.y = 0;
    }
    const floor = this.groundAt(this.position.x, this.position.z) + MIN_ABOVE_GROUND;
    if (this.position.y < floor) {
      this.position.y = floor;
      if (this.velocity.y < 0) this.velocity.y = 0;
    }
  }

  private depthAt(x: number, z: number): number {
    return this.world.water.level - this.groundAt(x, z);
  }
}
