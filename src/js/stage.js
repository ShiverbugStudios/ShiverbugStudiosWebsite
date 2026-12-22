/* A sea, a sky, the line between them, and the two heroes: the first screen of Home, and the foot of every page. This is where
   they are and how they move. acts.js decides what they do, rig.js reads the heroes and poses them, water.js is the surface,
   and paint.js draws it all.

   this.mode     apart (waiting on their own sides), meet (the line falling, she flies over and hops on), live (acts.js has them)
   koopa.state   swim (in the water, floating or under it), leap (out of it, with or without her), skim (along it on his shell)
   kiko.state    fly, plunge (beak first), float (on the water by herself), hop (onto his back), ride (on it)
   x and y are where they are on the page, in pixels, and z is how far behind it she flies, in metres.
   U is how many pixels a metre of the game's world is.

   Whatever they are in the middle of, once nobody asks anything more of them she flies back to him and he swims back to
   where they met. So an act can be cut short anywhere. */
import { Acts, Dozing } from './acts.js';
import { loadHeroes, breathe, Actor } from './rig.js';
import { Painter } from './paint.js';
import { Water } from './water.js';

const BESIDE = 0.74; // where she lands, next to him, before she hops on
const LIFT = 0.15; // how far out of the water his shell sits
const PERCH = 0.36; // how much higher her hop ends than she sits, in metres
const HANG = 0.224; // how much lower she rides while they glide: the game's own setting
const AWAKE = 0.3; // how much he keeps of the heavy eyelids in his takes: he is pleased to see her
const SWIM = 2.05; // when he reaches her, in seconds after they set off
/* Takes that are left to finish, whatever else is going on. */
const WHOLE = new Set(['squawk', 'dash', 'flip', 'dabble', 'boost', 'skimOut', 'leapOut', 'airSpin']);

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, k) => a + (b - a) * k;
const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const smooth = (v, a, b) => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};
const settle = (rate, dt) => 1 - Math.exp(-rate * dt);
const wrap = (d) => ((d + 540) % 360) - 180;

/* A smooth way through a row of places, k from 0 to 1. */
function through(stops, k) {
  const n = stops.length - 1;
  const f = Math.min(n - 1e-6, k * n);
  const i = f | 0;
  const t = f - i;
  const at = (j) => stops[clamp(j, 0, n)];
  return [0, 1, 2].map((c) => {
    const [a, b, d, e] = [at(i - 1)[c], at(i)[c], at(i + 1)[c], at(i + 2)[c]];
    return b + 0.5 * t * (d - a + t * (2 * a - 5 * b + 4 * d - e + t * (3 * (b - d) + e - a)));
  });
}

export class Stage {
  /* at: where along the water they belong, in pixels, if the stylesheet doesn't say. foot: they start asleep, and stay about there. */
  constructor(canvas, rigs, sheet, { onstate = () => {}, at = null, foot = false } = {}) {
    this.canvas = canvas;
    this.onstate = onstate;
    this.at = at;
    this.rigs = rigs;
    this.water = new Water();
    this.dots = [];
    this.koopa = { a: new Actor(rigs.koopa), x: 0, y: 0, vx: 0, vy: 0, yaw: 128, pitch: 0, state: 'swim', want: null, face: 1 };
    this.kiko = {
      a: new Actor(rigs.kiko),
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      yaw: 232,
      pitch: 0,
      roll: 0,
      state: 'fly',
      want: null, // somewhere to go
      path: null, // or a whole way to fly
      stay: false, // she waits to be told before she comes home
      face: -1,
      t: 0,
      cool: 0,
      hang: 0
    };
    for (const [who, list] of [
        ['koopa', [
          ['mouth_smile_closed', 1],
          ['eyebrow_raise_L', 0.6],
          ['eyebrow_raise_R', 0.6]
        ]],
        ['kiko', [
          ['Smile', 1],
          ['Eyebrow_Raise_L', 0.55],
          ['Eyebrow_Raise_R', 0.55]
        ]]
      ])
      for (const [s, k] of list) this[who].a.express(s, k);
    this.koopa.a.lids = AWAKE;
    this.mode = 'apart';
    this.zoom = 0;
    this.clock = 0;
    this.quiet = 0;
    this.look = null;
    this.scale = 1;
    for (const who of ['koopa', 'kiko'])
      for (const take of ['dance', 'sleep', 'plunge'])
        if (rigs[who].takes[take]) rigs[who].takes[take].loop = true;
    this.acts = foot ? new Dozing(this) : new Acts(this);
    const css = getComputedStyle(canvas);
    const colour = (name) => [1, 3, 5].map((i) => parseInt(css.getPropertyValue(name).trim().slice(i, i + 2), 16) / 255 || 0);
    this.paint = new Painter(canvas, rigs, sheet, this.water.out, [colour('--sky'), colour('--sea')]);
    this.size();
    this.koopa.a.play('swim', { fade: 0 });
    this.kiko.a.play('glide', { fade: 0 });
    this.reset();
    if (!foot) return;
    this.together();
    this.sleep(0);
    this.koopa.a.lids = 1;
  }

  /* The page decides where the water lies and how big a metre is; the stage only asks. */
  size() {
    const { canvas } = this;
    const box = canvas.parentElement.getBoundingClientRect();
    const css = getComputedStyle(canvas);
    if (this.W && css.position !== 'absolute') return; /* styles are off, and the canvas would set its own size for ever */
    this.W = box.width;
    this.H = box.height;
    this.zoom = 0;
    const read = (name, or) => {
      const v = parseFloat(css.getPropertyValue(name));
      return Number.isFinite(v) ? v : or;
    };
    const line = canvas.parentElement?.querySelector('[data-line]');
    this.line = (line && parseFloat(getComputedStyle(line).top)) || read('--water', 0.56) * this.H;
    this.near = read('--metre', 0) || this.H * 0.3;
    this.small = this.near * read('--apart', 1);
    /* When they are up to something the view eases back, so there is room for it under the lid. */
    this.lid = read('--lid', 0);
    this.far = Math.min(this.near * read('--back', 0.72), (this.line - this.lid) / 1.96);
    /* Where the header has words in it she flies under them. */
    const head = document.querySelector('.top nav')?.getBoundingClientRect();
    this.header = head?.width ? { to: head.right - box.left + this.far * 0.6, under: head.bottom - box.top + 8 } : { to: 0, under: 0 };
    this.U = this.mode === 'apart' ? this.small : this.near;
    this.deep = this.line + this.far * read('--deep', 1); // as far down as he goes
    this.tip = read('--tip', 78); // how far over the line leans before they meet
    this.clear = read('--clear', 0) * this.W; // where the sky has no more words in it, going right
    this.mid = read('--mid', 0.5) * this.W;
    this.meetX = this.at?.() ?? read('--meet', 0.6) * this.W;
    this.from = { kx: read('--kx', 0.25), ky: read('--ky', 0.62), sx: read('--sx', 0.735), sy: read('--sy', 0.2) };
    this.span = Math.hypot(Math.max(this.mid, this.W - this.mid) * 2, this.H) * 0.55;
    const sharp = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(this.W * sharp);
    canvas.height = Math.round(this.H * sharp);
    this.sharpness(this.scale);
  }

  /* Draws fewer dots than the screen has: 1 is all of them. The canvas keeps its size, because Safari's engine can stop
     showing one that changes. They go into its bottom left corner, and it is stretched until that corner fills the scene. */
  sharpness(k) {
    this.scale = k;
    this.dpr = Math.min(2, window.devicePixelRatio || 1) * k;
    this.canvas.style.transform = k < 1 ? `scale(${1 / k})` : '';
  }

  get level() {
    return clamp(1 - Math.abs(this.angle) / 20, 0, 1);
  }

  /* Where along the water a point of the page is, and the height of the water there. */
  along(x) {
    return (x - this.mid) / (2 * this.span) + 0.5;
  }

  surface(x) {
    return this.line - this.water.at(this.along(x)) * this.level;
  }

  /* Where each of them waits. The page's stylesheet says, so the stills and the live pair agree. */
  start() {
    const { W, near, line, from: f } = this;
    return { kx: W * f.kx, ky: line - near * f.ky, sx: W * f.sx, sy: line - near * f.sy };
  }

  reset() {
    const s = this.start();
    const { koopa, kiko } = this;
    Object.assign(koopa, { x: s.kx, y: s.ky, vx: 0, vy: 0, yaw: 138, state: 'swim', want: null });
    Object.assign(kiko, { x: s.sx, y: s.sy, z: 0, vx: 0, vy: 0, yaw: 226, roll: 0, state: 'fly', want: null, path: null, stay: false });
    this.angle = this.tip;
    this.mode = 'apart';
  }

  /* The moment itself: the line tips over, if it was leaning, and the sea carries him across to her, and she hops on. */
  meet() {
    if (this.mode !== 'apart') return;
    const { koopa, kiko } = this;
    this.mode = 'meet';
    this.t = 0;
    this.up = false;
    this.beat = 0;
    this.left = { kx: koopa.x, ky: koopa.y, sx: kiko.x, sy: kiko.y };
    koopa.a.play('swim', { fade: 0.25, speed: 1.25 });
    this.onstate('meet');
  }

  /* Skips the turn: for someone who has seen it, or asked for less motion. */
  together() {
    const { koopa, kiko } = this;
    this.angle = 0;
    this.mode = 'live';
    this.sleeping = false;
    this.dancing = 0;
    this.quiet = 9; // nothing has been going on, so the view is close already
    Object.assign(koopa, { x: this.meetX, y: this.rest(this.meetX), vx: 0, vy: 0, yaw: 134, state: 'swim', want: null });
    Object.assign(kiko, { state: 'ride', landed: false, vx: 0, vy: 0, z: 0, roll: 0, want: null, path: null, stay: false });
    koopa.a.play('float', { fade: 0 });
    kiko.a.play('duoIdle', { fade: 0 });
    this.onstate('together');
  }

  rest(x) {
    return this.surface(x) - this.U * LIFT;
  }

  /* As far left as she can be in the air, and as high as she can be there. */
  get shore() {
    return Math.max(this.far * 0.7, this.clear && this.clear + this.far * 0.45);
  }

  ceiling(x) {
    return Math.max(this.lid, x < this.header.to ? this.header.under : 0) + this.far * 0.95;
  }

  get riding() {
    return this.kiko.state === 'ride';
  }

  /* Both of them where they met, with nothing going on. */
  get home() {
    return this.riding && this.koopa.state === 'swim' && !this.koopa.want && !(this.dancing > 0) && Math.abs(this.koopa.x - this.meetX) < this.U * 0.25;
  }

  /* ---------- what acts.js can ask of them ---------- */

  /* Out of the water. With her on his back she opens her wings on the way down; by himself he turns right round in the air. */
  leap(force = this.riding ? 3.8 : 4.6) {
    const { koopa, kiko, U } = this;
    if (koopa.state !== 'swim' || koopa.y > this.surface(koopa.x) + U * 0.45) return;
    koopa.state = 'leap';
    koopa.want = null;
    koopa.vy = -U * force;
    koopa.t = 0;
    koopa.glide = false;
    this.splash(koopa.x, 7);
    if (this.riding) {
      koopa.a.play('duoLeap', { fade: 0.1 });
      kiko.a.play('duoLeap', { fade: 0.1 });
    } else koopa.a.play('airSpin', { fade: 0.08, then: 'leap', restart: true });
  }

  /* On his back, spinning, like a stone thrown along the water. */
  skim(dir, speed) {
    const { koopa, U } = this;
    if (koopa.state !== 'swim') return;
    koopa.state = 'skim';
    koopa.want = null;
    koopa.skips = 5;
    koopa.vx = dir * U * speed;
    koopa.vy = -U * 2.9;
    this.splash(koopa.x, 6);
    koopa.a.play('skimIn', { fade: 0.1, then: 'skim', restart: true });
  }

  /* A barrel roll under the water. */
  boost() {
    this.koopa.a.play('boost', { fade: 0.12, then: 'swim', restart: true });
  }

  dance() {
    this.dancing = 3.92;
    this.koopa.want = null;
    this.koopa.a.play('dance', { fade: 0.2, restart: true });
    this.kiko.a.play('dance', { fade: 0.2, restart: true });
  }

  squawk() {
    const { kiko } = this;
    if (kiko.state === 'hop' || kiko.state === 'plunge') return;
    kiko.a.play('squawk', { fade: 0.1, restart: true, then: this.riding ? 'duoIdle' : kiko.state === 'float' ? 'float' : 'glide' });
  }

  /* A little jump for joy, wherever they are. */
  cheer() {
    const { koopa, U } = this;
    this.squawk();
    if (koopa.state !== 'swim' || Math.abs(koopa.vy) > U * 0.4) return;
    koopa.vy = -U * 1.7;
    this.push(koopa.x, -1.6, 5);
  }

  hopOff() {
    const { kiko, U } = this;
    if (!this.riding) return;
    kiko.state = 'fly';
    kiko.cool = 1.1;
    kiko.vy = -U * 1.4;
    kiko.vx = this.koopa.vx;
    kiko.flap = 1.1;
    kiko.a.play('flap', { fade: 0.1, restart: true, speed: 1.25, then: 'glide' });
    this.push(this.koopa.x, 1.2, 6);
    this.onstate('apart');
  }

  /* Sends her along a curve through the air. Each stop is x and y on the page, and z behind it. */
  soar(stops, time) {
    const { kiko } = this;
    kiko.want = null;
    kiko.path = { stops: [[kiko.x, kiko.y, kiko.z], ...stops], time, t: 0 };
  }

  /* Beak first into the sea, from wherever she is. */
  plunge() {
    const { kiko, U } = this;
    if (kiko.state !== 'fly') return;
    kiko.path = null;
    kiko.want = null;
    kiko.state = 'plunge';
    kiko.vy = -U * 1.1;
    kiko.a.play('plunge', { fade: 0.22, restart: true });
  }

  sleep(fade = 0.6) {
    this.sleeping = true;
    for (const who of [this.koopa, this.kiko]) who.a.play('sleep', { fade, at: 0.6 });
    this.onstate('asleep');
  }

  wake() {
    if (!this.sleeping) return;
    this.sleeping = false;
    this.koopa.a.play('float', { fade: 0.4 });
    if (this.riding) this.kiko.a.play('look', { fade: 0.4 });
    this.onstate('awake');
  }

  /* Nobody asks anything more of them. */
  free() {
    const { koopa, kiko } = this;
    koopa.want = null;
    kiko.want = null;
    kiko.path = null;
    kiko.stay = false;
  }

  /* ---------- the water ---------- */

  /* Pushes the water where a point of the page is, as hard for their size on a phone as on a big screen. */
  push(x, force, width) {
    this.water.push(this.along(x), (force * this.U) / 240, width);
  }

  splash(x, force, y = this.surface(x)) {
    this.push(x, -force * 0.55, 4);
    const n = Math.round(clamp(force * 1.4, 4, 14));
    for (let i = 0; i < n; i++) {
      const a = -Math.PI * (0.18 + 0.64 * Math.random());
      const s = this.U * (0.9 + Math.random() * 2) * clamp(force / 8, 0.5, 1.2);
      this.dot(x + (Math.random() - 0.5) * this.U * 0.5, y - 2, Math.cos(a) * s, Math.sin(a) * s, 0.008 + Math.random() * 0.024, 'drop');
    }
  }

  /* A drop or a bubble. `size` is in metres, so on a phone they are as small beside the two of them as on a big screen. */
  dot(x, y, vx, vy, size, kind) {
    if (this.dots.length < 150) this.dots.push({ x, y, vx, vy, r: Math.max(1.2, size * this.U), kind, age: 0 });
  }

  /* ---------- a frame ---------- */

  step(dt) {
    this.clock += dt;
    if (this.look) {
      this.look.age += dt;
      if (this.look.age > 5) this.look = null;
    }
    this.water.step(dt);
    this.acts.step(dt);
    if (this.mode === 'apart') this.hover();
    else if (this.mode === 'meet') this.meeting(dt);
    else this.live(dt);
    this.particles(dt);
    const { koopa, kiko } = this;
    koopa.a.step(dt);
    kiko.a.step(dt);
    this.place(dt);
  }

  hover() {
    const s = this.start();
    const { koopa, kiko, U, clock } = this;
    koopa.x = s.kx;
    koopa.y = s.ky + Math.sin(clock * 1.5) * U * 0.03;
    kiko.x = s.sx;
    kiko.y = s.sy + Math.sin(clock * 1.9) * U * 0.045;
  }

  meeting(dt) {
    const { koopa, kiko, left: from } = this;
    this.t += dt;
    const { t } = this;
    this.angle = this.tip * (1 - ease(clamp(t / 1.5, 0, 1)));
    /* The view eases back while she comes down and hops, so there is room above them, and closes in on the two of them after. */
    this.zoom = 0.75 * ease(clamp((t - 0.05) / 1.05, 0, 1));
    this.U = mix(mix(this.small, this.near, this.zoom / 0.75), this.far, this.zoom);
    const { U } = this;
    if (t < SWIM) {
      /* He never leaves the sea. While it stands over his head he hangs back, goes down with it, and swims across once it lies level. */
      const x0 = koopa.x;
      const y0 = koopa.y;
      const tilt = (this.angle * Math.PI) / 180;
      koopa.x = mix(from.kx, this.meetX, smooth(t, 0.55, SWIM));
      const over = (this.mid - koopa.x) * Math.tan(tilt);
      const deep = from.ky + (this.tip ? U * 0.14 * smooth(t, 0.2, 0.75) : 0);
      const y = this.surface(koopa.x) - over + (mix(-LIFT, 0.42, smooth(over / U, 0, 0.6)) * U) / Math.cos(tilt);
      const soft = U * 0.07;
      koopa.y = deep + Math.log1p(Math.exp((y - deep) / soft)) * soft;
      koopa.vx = (koopa.x - x0) / Math.max(dt, 0.001);
      koopa.vy = (koopa.y - y0) / Math.max(dt, 0.001);
      if (!this.up && over < U * 0.2) {
        this.up = true;
        this.splash(koopa.x + U * 0.4, 6, this.surface(koopa.x) - over);
      }
      if (this.up) this.push(koopa.x + U * 0.55, -0.02 * (koopa.vx / U) * dt * 240, 4);
    } else {
      if (koopa.a.playing === 'swim') {
        koopa.a.play('float', { fade: 0.35 });
        koopa.x = this.meetX;
        koopa.vx = 0;
      }
      koopa.vy += (-(koopa.y - this.rest(koopa.x)) * 60 - koopa.vy * 9) * dt;
      koopa.y += koopa.vy * dt;
    }
    const lean = t < SWIM ? clamp(Math.atan2(koopa.vy, Math.abs(koopa.vx) + U * 0.5) * 57.3 * 0.8, -18, 14) : 0;
    koopa.pitch += (lean - koopa.pitch) * settle(8, dt);
    koopa.yaw += (mix(134, 112, clamp(Math.hypot(koopa.vx, koopa.vy) / (U * 2), 0, 1)) - koopa.yaw) * settle(6, dt);
    if (kiko.state === 'fly') {
      /* She turns to him and beats her wings as the line starts to go, and once more to slow down beside him. */
      const beat = t < 0.12 ? 0 : t < 0.86 ? 1 : 2;
      if (beat !== this.beat) {
        this.beat = beat;
        if (beat) kiko.a.play('flap', { fade: 0.1, restart: true, speed: 1.25, then: 'glide' });
      }
      const k = ease(clamp(t / 1.5, 0, 1));
      kiko.x = mix(from.sx, this.meetX + U * BESIDE, k);
      kiko.y = mix(from.sy, this.line - U * 0.06, k) - Math.sin(k * Math.PI) * U * 0.12;
      kiko.yaw = mix(226, 246, smooth(t, 0.05, 0.5)) - 44 * smooth(t, 1, 1.5);
      kiko.pitch = Math.sin(k * Math.PI) * -7;
      if (t > 1.5) this.hopOn();
    } else if (kiko.state === 'hop') this.hopping(dt, this.seat());
    if (kiko.state === 'ride') {
      this.mode = 'live';
      this.onstate('together');
    }
  }

  hopOn() {
    const { kiko } = this;
    kiko.state = 'hop';
    kiko.t = 0;
    kiko.sink = 0;
    kiko.from = { x: kiko.x, y: kiko.y, z: kiko.z, yaw: kiko.yaw };
    kiko.want = null;
    kiko.a.play('hopOn', { fade: 0.14, restart: true });
  }

  seat() {
    const [x, y, z] = this.koopa.a.joint(this.rigs.koopa.seat);
    return { x: this.W / 2 + x * this.U, y: this.H / 2 - y * this.U, z };
  }

  /* As the game does it: from where she is to where the seat is now. The hop itself is in her take, which leaves her
     sitting just above him, so the end of it lets her down onto his shell while the sitting take comes in. */
  hopping(dt, seat) {
    const { kiko, koopa, U } = this;
    kiko.t += dt;
    const k = clamp(kiko.t / 0.78, 0, 1);
    const s = k * k * (3 - 2 * k);
    kiko.x = mix(kiko.from.x, seat.x, s);
    kiko.y = mix(kiko.from.y, seat.y, s);
    kiko.z = mix(kiko.from.z, seat.z, s);
    kiko.yaw = kiko.from.yaw + wrap(koopa.yaw - kiko.from.yaw) * s;
    kiko.pitch = koopa.pitch * s;
    kiko.sink = PERCH * smooth(kiko.t, 0.56, 0.78) * (1 - smooth(kiko.t, 0.78, 1.02));
    if (k >= 1 && !kiko.landed) {
      kiko.landed = true;
      koopa.y += U * 0.05;
      this.push(koopa.x, -2.4, 7);
      kiko.a.play('duoIdle', { fade: 0.24 });
    }
    if (kiko.t >= 1.02) {
      kiko.state = 'ride';
      kiko.landed = false;
      kiko.vx = 0;
      kiko.vy = 0;
      if (this.mode === 'live') this.onstate('together');
    }
  }

  live(dt) {
    /* The view stands back while anything is going on, and comes in again once it has been quiet for a moment. */
    this.quiet = this.home && !this.acts.busy ? this.quiet + dt : 0;
    const back = this.quiet < 0.6;
    this.zoom += ((back ? 1 : 0) - this.zoom) * settle(back ? 5 : 1.4, dt);
    this.U = mix(this.near, this.far, this.zoom);
    const { koopa, kiko, U } = this;
    this.angle = 0;
    if (koopa.state === 'leap') this.leaping(dt);
    else if (koopa.state === 'skim') this.skimming(dt);
    else this.swim(dt);
    kiko.cool = Math.max(0, kiko.cool - dt);
    if (kiko.state === 'plunge') this.plunging(dt);
    else if (kiko.path) this.soaring(dt);
    else if (kiko.state === 'fly' || kiko.state === 'float') this.fly(dt);
    if (kiko.state === 'hop') this.hopping(dt, this.seat());
    if (this.riding && koopa.state === 'swim' && koopa.y > this.surface(koopa.x) + U * 0.12) this.hopOff();
    if (this.dancing > 0) {
      this.dancing -= dt;
      if (this.dancing <= 0 || koopa.want) {
        this.dancing = 0;
        koopa.a.play('float', { fade: 0.3 });
        if (this.riding) kiko.a.play('duoIdle', { fade: 0.3 });
      }
    }
    const wait = this.acts.busy || this.sleeping || this.dancing > 0 || koopa.want;
    if (!wait && (this.riding || koopa.x < this.shore) && Math.abs(koopa.x - this.meetX) > U * 0.2) koopa.want = { x: this.meetX, y: this.line, hold: 0 };
  }

  /* want.pace: how many times faster than usual. want.breach: he comes up fast enough to leave the water. */
  swim(dt) {
    const { koopa, U } = this;
    const top = this.surface(koopa.x);
    const rest = top - U * LIFT;
    const { want } = koopa;
    const pace = want?.pace || 1;
    const edge = U * 0.75;
    const bed = this.H - U * 0.28;
    let ax = 0;
    let ay = 0;
    if (want) {
      /* As near as he can get. If he were sent past the edge he would wait there for ever. */
      const dx = clamp(want.x, edge, this.W - edge) - koopa.x;
      const dy = (want.breach ? want.y : clamp(want.y, rest, bed)) - koopa.y;
      const d = Math.hypot(dx, dy);
      if (d < U * 0.12) {
        want.hold -= dt;
        if (want.hold < 0) koopa.want = null;
      }
      const s = want.breach ? 1 : Math.min(1, d / (U * 0.9 * pace));
      ax = (dx / (d || 1)) * s * pace;
      ay = (dy / (d || 1)) * s * pace;
    }
    if (want?.breach && koopa.y < top + U * 0.3 && koopa.vy < -U) {
      this.leap(5);
      return;
    }
    const deep = koopa.y - rest;
    koopa.vx += (ax * U * 2.7 - koopa.vx) * settle(4.5, dt);
    const under = deep > U * 0.1 || ay > 0.05;
    if (under) koopa.vy += ((ay * 2.1 - (want ? 0 : 1)) * U - koopa.vy) * settle(4, dt);
    else koopa.vy += (-deep * 60 - koopa.vy * 9) * dt;
    koopa.x += koopa.vx * dt;
    koopa.y += koopa.vy * dt;
    if (koopa.y < rest && under) {
      koopa.y = rest;
      if (koopa.vy < -U * 0.8) this.push(koopa.x, (koopa.vy / U) * 0.9, 6);
      koopa.vy *= 0.2;
    }
    koopa.y = Math.min(koopa.y, bed);
    if (koopa.x < edge) {
      koopa.x = edge;
      koopa.vx = Math.max(0, koopa.vx);
    }
    if (koopa.x > this.W - edge) {
      koopa.x = this.W - edge;
      koopa.vx = Math.min(0, koopa.vx);
    }
    const fast = Math.hypot(koopa.vx, koopa.vy) / U;
    if (!under && fast > 0.4) this.push(koopa.x + Math.sign(koopa.vx) * U * 0.55, -0.016 * fast * dt * 240, 4);
    if (under && fast > 0.5 && Math.random() < dt * 5 * fast) this.dot(koopa.x + Math.sign(koopa.vx) * U * (Math.random() - 0.5), koopa.y - U * 0.1, 0, -U * (0.5 + Math.random() * 0.4), 0.008 + Math.random() * 0.019, 'bubble');
    if (Math.abs(koopa.vx) > U * 0.25) koopa.face = Math.sign(koopa.vx);
    const go = clamp(fast / 1.4, 0, 1);
    const yaw = koopa.face > 0 ? mix(134, 104, go) : mix(226, 256, go);
    koopa.yaw += wrap(yaw - koopa.yaw) * settle(6, dt);
    const steer = want ? 1 : 0.25;
    const lean = under ? clamp(Math.atan2(koopa.vy, Math.abs(koopa.vx) + U * 0.35) * 57.3, -40, 50) * steer * clamp(deep / (U * 0.5), 0, 1) : 0;
    koopa.pitch += (lean - koopa.pitch) * settle(6, dt);
    if (this.sleeping || this.dancing > 0 || WHOLE.has(koopa.a.playing)) return;
    if (fast > 0.35) koopa.a.play(want && under && koopa.vy < -U ? 'up' : under && koopa.vy > U ? 'down' : 'swim', {
      fade: 0.25,
      speed: clamp(0.7 + fast * 0.4, 0.8, 1.8)
    });
    else koopa.a.play('float', { fade: 0.35 });
  }

  leaping(dt) {
    const { koopa, kiko, U } = this;
    const top = this.surface(koopa.x);
    koopa.t += dt;
    koopa.vy += U * 13.5 * dt;
    if (this.riding && koopa.vy > 0 && !koopa.glide) {
      koopa.glide = true;
      koopa.a.play('glide', { fade: 0.2 });
      kiko.a.play('duoGlide', { fade: 0.2 });
    }
    if (koopa.glide) koopa.vy = Math.min(koopa.vy, U * 0.85);
    const fly = Math.sign(koopa.vx) * Math.min(1, Math.abs(koopa.vx) / (U * 2.7)) * U * (koopa.glide ? 2.1 : 2.4);
    koopa.vx += (fly - koopa.vx) * settle(2.5, dt);
    koopa.x = clamp(koopa.x + koopa.vx * dt, U * 0.75, this.W - U * 0.75);
    koopa.y += koopa.vy * dt;
    if (Math.abs(koopa.vx) > U * 0.25) koopa.face = Math.sign(koopa.vx);
    koopa.yaw += wrap((koopa.face > 0 ? 118 : 242) - koopa.yaw) * settle(5, dt);
    const lean = koopa.glide ? 0 : clamp((koopa.vy / U) * 5.5, -26, 30);
    koopa.pitch += (lean - koopa.pitch) * settle(7, dt);
    if (koopa.t < 0.15 || koopa.y < top + U * (koopa.glide ? -0.4 : 0.02)) return;
    koopa.state = 'swim';
    this.splash(koopa.x, clamp(koopa.vy / U * 1.5, 3, 9));
    koopa.vy = Math.min(koopa.vy, U * 1.6);
    if (this.riding) {
      const fade = koopa.glide ? 0.3 : 0.14;
      koopa.a.play('float', { fade });
      kiko.a.play('duoIdle', { fade });
    } else koopa.a.play('leapOut', { fade: 0.1, then: 'float' });
    koopa.glide = false;
  }

  skimming(dt) {
    const { koopa, U } = this;
    koopa.vy += U * 12 * dt;
    koopa.x += koopa.vx * dt;
    koopa.y += koopa.vy * dt;
    koopa.pitch += (0 - koopa.pitch) * settle(8, dt);
    const from = Math.max(U * 0.8, this.clear && this.shore);
    const to = this.W - U * 0.8;
    if (koopa.x < from || koopa.x > to) {
      koopa.x = clamp(koopa.x, from, to);
      koopa.vx = 0;
      koopa.skips = Math.min(koopa.skips, 1);
    }
    const lie = this.surface(koopa.x) - U * 0.12;
    if (koopa.vy < 0 || koopa.y < lie) return;
    koopa.y = lie;
    koopa.skips -= 1;
    this.splash(koopa.x, 3 + koopa.skips);
    if (koopa.skips > 0) {
      koopa.vy = -U * (koopa.skips === 1 ? 2.8 : 1 + koopa.skips * 0.36);
      koopa.vx *= 0.9;
      if (koopa.skips === 1) koopa.a.play('skimOut', { fade: 0.12, then: 'float', restart: true });
    } else {
      koopa.state = 'swim';
      koopa.vy = U * 0.8;
      koopa.vx *= 0.5;
    }
  }

  /* Along her path. She faces the way she is going, a little towards the reader, and leans into the turns. */
  soaring(dt) {
    const { kiko, U } = this;
    const { path } = kiko;
    const d = Math.max(dt, 0.001);
    path.t += dt;
    const k = Math.min(1, path.t / path.time);
    const [x, y, z] = through(path.stops, k - Math.sin(k * Math.PI * 2) * 0.07);
    kiko.vx += ((x - kiko.x) / d - kiko.vx) * settle(20, dt);
    kiko.vy += ((y - kiko.y) / d - kiko.vy) * settle(20, dt);
    const vz = (z - kiko.z) / d;
    Object.assign(kiko, { x, y, z });
    if (Math.abs(kiko.vx) > U * 0.3) kiko.face = Math.sign(kiko.vx);
    const go = Math.hypot(kiko.vx / U, vz);
    const to = go > 0.25 ? Math.atan2(kiko.vx / U, vz - go * 0.4) * 57.3 : kiko.yaw;
    const turn = wrap(to - kiko.yaw) * settle(7, dt);
    kiko.yaw += turn;
    kiko.roll += (clamp((turn / d) * -0.2, -34, 34) - kiko.roll) * settle(6, dt);
    kiko.pitch += (clamp((kiko.vy / U) * 10, -26, 24) - kiko.pitch) * settle(6, dt);
    this.wings(dt);
    if (k >= 1) kiko.path = null;
  }

  /* Beating or gliding, whichever the climb needs. */
  wings(dt) {
    const { kiko, U } = this;
    if (WHOLE.has(kiko.a.playing)) return;
    const hovers = Math.hypot(kiko.vx, kiko.vy) < U * 0.5;
    kiko.flap = (kiko.flap || 0) - dt * (kiko.vy < -U * 0.4 ? 3 : hovers ? 1.3 : 0.55);
    if (kiko.flap <= 0) {
      kiko.flap = 1.7;
      kiko.a.play('flap', { fade: 0.12, restart: true, speed: 1.25, then: 'glide' });
    } else if (kiko.a.playing !== 'flap') kiko.a.play('glide', { fade: 0.25 });
  }

  plunging(dt) {
    const { kiko, U } = this;
    kiko.vy += U * 14 * dt;
    kiko.vx *= 1 - settle(3, dt);
    kiko.x += kiko.vx * dt;
    kiko.y += kiko.vy * dt;
    kiko.z += (0 - kiko.z) * settle(5, dt);
    kiko.pitch += (0 - kiko.pitch) * settle(9, dt);
    kiko.roll += (0 - kiko.roll) * settle(9, dt);
    if (kiko.y < this.surface(kiko.x) + U * 0.1) return;
    kiko.state = 'float';
    kiko.vy = Math.min(kiko.vy, U * 3.4);
    this.splash(kiko.x, 10);
    kiko.a.play('float', { fade: 0.3 });
  }

  fly(dt) {
    const { kiko, koopa, U } = this;
    const top = this.surface(kiko.x);
    let ax = 0;
    let ay = 0;
    let { want } = kiko;
    const near = koopa.state === 'swim' && koopa.y < this.surface(koopa.x) + U * 0.08 && Math.abs(koopa.vy) < U * 0.35 && Math.abs(koopa.pitch) < 14 && !WHOLE.has(koopa.a.playing);
    const side = kiko.x < koopa.x ? -1 : 1;
    /* With nothing else to do she comes back to him, or waits above where he went under. */
    if (!want && kiko.cool <= 0 && !kiko.stay) want = near ? {
      x: koopa.x + side * U * BESIDE,
      y: top - U * 0.07,
      home: true
    } : { x: koopa.x + (koopa.x > this.W / 2 ? -0.7 : 0.7) * U, y: this.surface(koopa.x) - U * 1.05, home: true };
    const floor = top + U * (kiko.a.playing === 'dabble' ? 0.08 : 0.3); // tail up, she shows more of herself
    const wet = kiko.state === 'float';
    const [left, right] = [Math.min(kiko.x, this.shore), this.W - U * 0.6];
    if (want) {
      const x = clamp(want.x, this.shore, right);
      const dx = x - kiko.x;
      const dy = clamp(want.y, this.ceiling(x), top + U * 0.3) - kiko.y;
      const d = Math.hypot(dx, dy);
      if (!want.home && d < U * 0.15) {
        want.hold -= dt;
        if (want.hold < 0) kiko.want = null;
      }
      const s = Math.min(1, d / (U * 0.9)) * (want.pace || 1);
      ax = (dx / (d || 1)) * s;
      ay = (dy / (d || 1)) * s;
    }
    kiko.vx += (ax * U * (wet ? 1.8 : 3.3) - kiko.vx) * settle(3.6, dt);
    if (wet && ay > -0.35) kiko.vy += ((floor - kiko.y) * 60 - kiko.vy * 8) * dt; // she bobs
    else kiko.vy += (ay * U * 2.7 - kiko.vy) * settle(3.6, dt);
    kiko.x = clamp(kiko.x + kiko.vx * dt, left, right);
    kiko.y = Math.max(kiko.y + kiko.vy * dt, this.ceiling(kiko.x));
    kiko.z += (0 - kiko.z) * settle(4, dt);
    if (!wet && kiko.y > floor) {
      kiko.state = 'float';
      this.splash(kiko.x, clamp(kiko.vy / U * 2, 2, 5));
    }
    if (wet && kiko.y < floor - U * 0.25 && ay < -0.35) {
      kiko.state = 'fly';
      kiko.a.play('flap', { fade: 0.1, restart: true, then: 'glide' });
    }
    if (Math.abs(kiko.vx) > U * 0.3) kiko.face = Math.sign(kiko.vx);
    else if (Math.abs(koopa.x - kiko.x) > U * 0.3 && !kiko.want) kiko.face = Math.sign(koopa.x - kiko.x);
    const go = clamp(Math.abs(kiko.vx) / (U * 2), 0, 1);
    const turn = wrap((kiko.face > 0 ? mix(138, 108, go) : mix(222, 252, go)) - kiko.yaw) * settle(5, dt);
    kiko.yaw += turn;
    kiko.roll += ((wet ? 0 : clamp((turn / Math.max(dt, 0.001)) * -0.1, -20, 20)) - kiko.roll) * settle(5, dt);
    kiko.pitch += (clamp((Math.abs(kiko.vx) / U) * 6 + (kiko.vy / U) * 5, -18, 24) * (wet ? 0 : 1) - kiko.pitch) * settle(5, dt);
    if (kiko.state !== 'float') this.wings(dt);
    else if (!WHOLE.has(kiko.a.playing)) kiko.a.play(Math.abs(kiko.vx) > U * 0.3 ? 'paddle' : 'float', { fade: 0.25 });
    const gap = Math.hypot(kiko.x - koopa.x - side * U * BESIDE, kiko.y - top);
    const over = Math.abs(kiko.x - koopa.x) < U * 0.5 && kiko.y > top - U * 0.5;
    if (near && want?.home && (gap < U * 0.25 || over || (wet && Math.abs(kiko.x - koopa.x) < U * 0.9)) && !WHOLE.has(kiko.a.playing)) this.hopOn();
  }

  particles(dt) {
    const { U } = this;
    this.dots = this.dots.filter((d) => {
      d.age += dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.kind === 'drop') {
        d.vy += U * 9 * dt;
        return !(d.vy > 0 && d.y > this.surface(d.x));
      }
      d.x += Math.sin(d.age * 7 + d.r) * 0.35;
      return d.y > this.surface(d.x) + 2;
    });
    if (this.sleeping && Math.random() < dt * 0.7) this.dot(this.koopa.x + U * 0.62 * this.koopa.face, this.surface(this.koopa.x) + U * 0.22, 0, -U * 0.22, 0.016 + Math.random() * 0.011, 'bubble');
  }

  /* Page pixels to stage metres, then the poses. */
  place(dt) {
    const { koopa, kiko, U, W, H } = this;
    const k = koopa.a;
    k.x = (koopa.x - W / 2) / U;
    k.y = (H / 2 - koopa.y) / U - 0.17;
    k.z = 0;
    k.yaw = koopa.yaw;
    k.pitch = koopa.pitch;
    this.gaze(koopa, 0.2, dt);
    k.lids += ((this.sleeping || this.dancing > 0 ? 1 : AWAKE) - k.lids) * settle(4, dt);
    k.pose();
    const g = kiko.a;
    if (this.riding) {
      const [x, y, z] = k.joint(this.rigs.koopa.seat);
      kiko.hang += ((koopa.glide ? HANG : 0) - kiko.hang) * settle(10, dt);
      g.x = x;
      g.y = y - kiko.hang;
      g.z = z;
      g.yaw = koopa.yaw;
      g.pitch = koopa.pitch;
      g.roll = 0;
      Object.assign(kiko, { x: W / 2 + x * U, y: H / 2 - y * U, z, yaw: koopa.yaw, pitch: koopa.pitch, roll: 0 });
    } else {
      g.x = (kiko.x - W / 2) / U;
      g.y = (H / 2 - kiko.y) / U - (kiko.state === 'hop' ? kiko.sink : 0);
      g.z = kiko.z;
      g.yaw = kiko.yaw;
      g.pitch = kiko.pitch;
      g.roll = kiko.roll;
    }
    this.gaze(kiko, 1.35, dt);
    g.pose();
  }

  /* Heads turn to the pointer, or to each other. Bodies are the animators' alone. */
  gaze(who, height, dt) {
    const { a } = who;
    const { U } = this;
    let gx = 0;
    let gy = 0;
    const still = !this.sleeping && !(this.dancing > 0) && !['hop', 'leap', 'skim', 'plunge'].includes(who.state) && !WHOLE.has(a.playing);
    const other = this.riding || this.mode === 'meet' ? null : (who === this.kiko ? {
      x: this.koopa.x,
      y: this.koopa.y
    } : { x: this.kiko.x, y: this.kiko.y - U * 1.2 });
    const at = (this.acts.now && other) || this.look || other;
    if (still && at) {
      const dx = (at.x - who.x) / U;
      const dy = ((who.y - height * U) - at.y) / U;
      gx = clamp(wrap(Math.atan2(dx, -1.9) * 57.3 - who.yaw), -52, 52) / 57.3;
      gy = clamp(Math.atan2(dy, 2.4), -0.35, 0.42);
    } else if (still) {
      gx = clamp(wrap(172 - who.yaw), -30, 30) / 57.3;
      gy = 0.1;
    }
    /* Floating, he keeps his chin up, so the water doesn't cover his smile. */
    if (who === this.koopa && still && who.y < this.surface(who.x) - U * (LIFT - 0.14)) gy = Math.max(gy, 0.17);
    a.lookX += (gx - a.lookX) * settle(5, dt);
    a.lookY += (gy - a.lookY) * settle(5, dt);
  }

  frame(dt) {
    this.step(dt);
    this.paint.draw(this);
  }
}

/* Their colours, unpacked away from the page's own thread. */
async function colours(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return createImageBitmap(await res.blob());
}

let kept; // the heroes, once fetched, for when the scene starts again in a window of another size

export async function openStage(canvas, options) {
  const { rigs: rigsAt, sheet: sheetAt } = document.documentElement.dataset;
  kept ??= Promise.all([loadHeroes(rigsAt), colours(sheetAt)]);
  const [rigs, sheet] = await kept;
  await breathe();
  const stage = new Stage(canvas, rigs, sheet, options);
  await breathe();
  return stage;
}
