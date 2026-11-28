/** Näppäimistö, hiiri ja kosketus yhdeksi ohjaustilaksi, jonka kulkija lukee kerran ruudussa. */
export class Input {
  forward = 0;
  right = 0;
  up = 0;
  fast = false;
  lookX = 0;
  lookY = 0;
  touchActive = false;

  private readonly keys = new Set<string>();
  private readonly element: HTMLElement;
  private readonly keyHandlers = new Map<string, () => void>();
  private touchId: number | null = null;
  private touchX = 0;
  private touchY = 0;
  private extraTouches = 0;

  constructor(element: HTMLElement) {
    this.element = element;
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.keyHandlers.get(e.code)?.();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    element.addEventListener('click', () => {
      if (!this.touchActive && matchMedia('(pointer: fine)').matches) element.requestPointerLock();
    });
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== element) return;
      this.lookX += e.movementX * 0.0022;
      this.lookY += e.movementY * 0.0022;
    });

    element.addEventListener('touchstart', (e) => this.onTouchStart(e), { passive: false });
    element.addEventListener('touchmove', (e) => this.onTouchMove(e), { passive: false });
    element.addEventListener('touchend', (e) => this.onTouchEnd(e));
    element.addEventListener('touchcancel', (e) => this.onTouchEnd(e));
  }

  onKey(code: string, handler: () => void): void {
    this.keyHandlers.set(code, handler);
  }

  /** Kutsutaan kerran ruudussa ennen kuin kulkija lukee tilan. */
  poll(): void {
    const k = this.keys;
    const touching = this.touchId !== null;
    this.forward = touching ? 1 : (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    this.right = touching ? 0 : (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    this.up = (k.has('KeyE') || k.has('Space') ? 1 : 0) - (k.has('KeyQ') || k.has('KeyC') ? 1 : 0);
    this.fast = k.has('ShiftLeft') || k.has('ShiftRight') || this.extraTouches > 0;
  }

  /** Palauttaa kertyneen katsesuunnan muutoksen ja nollaa sen. */
  consumeLook(out: { x: number; y: number }): void {
    out.x = this.lookX;
    out.y = this.lookY;
    this.lookX = 0;
    this.lookY = 0;
  }

  private onTouchStart(e: TouchEvent): void {
    e.preventDefault();
    this.touchActive = true;
    for (const t of Array.from(e.changedTouches)) {
      if (this.touchId === null) {
        this.touchId = t.identifier;
        this.touchX = t.clientX;
        this.touchY = t.clientY;
      } else {
        this.extraTouches++;
      }
    }
  }

  private onTouchMove(e: TouchEvent): void {
    e.preventDefault();
    const scale = 3.2 / Math.max(this.element.clientWidth, this.element.clientHeight);
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier !== this.touchId) continue;
      this.lookX += (t.clientX - this.touchX) * scale;
      this.lookY += (t.clientY - this.touchY) * scale;
      this.touchX = t.clientX;
      this.touchY = t.clientY;
    }
  }

  private onTouchEnd(e: TouchEvent): void {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.touchId) this.touchId = null;
      else this.extraTouches = Math.max(0, this.extraTouches - 1);
    }
    if (e.touches.length === 0) {
      this.touchId = null;
      this.extraTouches = 0;
    }
  }
}
