export class Input {
  constructor(dom) {
    this.keys = {};
    this.pressed = {};
    this._prev = {};
    this.mouse = { down: false, dx: 0, dy: 0, wheel: 0 };

    window.addEventListener('keydown', (e) => {

      if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) e.preventDefault();
      this.keys[e.code] = true;
    });
    window.addEventListener('keyup', (e) => { this.keys[e.code] = false; });

    dom.addEventListener('mousedown', () => { this.mouse.down = true; });
    window.addEventListener('mouseup', () => { this.mouse.down = false; });
    window.addEventListener('mousemove', (e) => {
      if (this.mouse.down) { this.mouse.dx += e.movementX; this.mouse.dy += e.movementY; }
    });
    dom.addEventListener('wheel', (e) => { this.mouse.wheel += e.deltaY; e.preventDefault(); }, { passive: false });

    window.addEventListener('blur', () => { this.keys = {}; });
  }

  endFrame() {
    for (const k in this.keys) this._prev[k] = this.keys[k];
    this.mouse.dx = this.mouse.dy = 0; this.mouse.wheel = 0;
  }

  down(code) { return !!this.keys[code]; }

  hit(code) { return !!this.keys[code] && !this._prev[code]; }

  get throttle() { return (this.down('KeyW') || this.down('ArrowUp') ? 1 : 0) - (this.down('KeyS') || this.down('ArrowDown') ? 1 : 0); }
  get steer() { return (this.down('KeyA') || this.down('ArrowLeft') ? 1 : 0) - (this.down('KeyD') || this.down('ArrowRight') ? 1 : 0); }

}
