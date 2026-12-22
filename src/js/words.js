/* The headline is in the scene with them: a word gives way when one of them swims or flies past behind it, and bobs when a
   wave goes by. Nothing here reads the page while it moves, so it costs next to nothing. */

const REACH = 0.62; // how near one of them has to come, in metres
const FAR = 0.17; // how far a word can be pushed, as a share of the size of its letters
const STIFF = 85; // how hard it is pulled back to its place
const DRAG = 9;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class Words {
  constructor(scene) {
    this.scene = scene;
    this.all = [...scene.querySelectorAll('h1 span span')].map((el) => ({ el, x: 0, y: 0, w: 0, h: 0, up: 0, v: 0, lean: 0, turn: 0, still: true }));
    this.size();
  }

  size() {
    const box = this.scene.getBoundingClientRect();
    this.rest();
    for (const word of this.all) {
      const r = word.el.getBoundingClientRect();
      Object.assign(word, { x: r.left - box.left + r.width / 2, y: r.top - box.top + r.height / 2, w: r.width, h: r.height });
    }
    this.type = parseFloat(getComputedStyle(this.scene.querySelector('h1')).fontSize);
  }

  /* Back where the page put them. */
  rest() {
    for (const word of this.all) {
      Object.assign(word, { up: 0, v: 0, lean: 0, turn: 0, still: true });
      word.el.style.transform = '';
    }
  }

  step(dt, stage) {
    const { U, line } = stage;
    const live = stage.mode === 'live';
    const passing = live ? [stage.koopa, stage.kiko].filter((who) => who.state !== 'ride' && Math.hypot(who.vx, who.vy) > U * 0.5) : [];
    for (const word of this.all) {
      let push = 0;
      let twist = 0;
      for (const who of passing) {
        const middle = who === stage.kiko ? who.y - U * 0.45 : who.y;
        const dx = Math.max(0, Math.abs(who.x - word.x) - word.w / 2) / (U * REACH);
        const dy = (middle - word.y) / (U * REACH + word.h * 0.4);
        const near = 1 - Math.hypot(dx, dy);
        if (near <= 0) continue;
        const fast = clamp(Math.hypot(who.vx, who.vy) / (U * 3), 0, 1);
        push += (dy > 0 ? -1 : 1) * near * fast;
        twist += clamp((who.x - word.x) / (word.w / 2), -1, 1) * (dy > 0 ? 1 : -1) * near * fast;
      }
      /* A wave is felt less, the further down a word is. */
      if (live && word.y > line) push -= clamp(stage.water.speed(stage.along(word.x)) * 0.5, -0.5, 0.5) * Math.exp((line - word.y) / (this.type * 1.6));
      word.v += (push * this.type * FAR * STIFF * 1.6 - word.up * STIFF - word.v * DRAG) * dt;
      word.up = clamp(word.up + word.v * dt, -this.type * FAR, this.type * FAR);
      word.turn += (twist * 3.2 * STIFF - word.lean * STIFF - word.turn * DRAG) * dt;
      word.lean += word.turn * dt;
      const still = Math.abs(word.up) < 0.05 && Math.abs(word.v) < 0.5 && Math.abs(word.lean) < 0.01;
      if (still && word.still) continue;
      word.still = still;
      word.el.style.transform = still ? '' : `translateY(${word.up.toFixed(2)}px) rotate(${word.lean.toFixed(3)}deg)`;
    }
  }
}
