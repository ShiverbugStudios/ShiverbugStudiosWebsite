/* A sea, a sky, the line between them, and the two heroes: the first screen of Home, and the foot of every page. This is where
   they are and how they move. acts.js decides what they do, rig.js reads the heroes and poses them, water.js is the surface,
   and paint.js draws it all.

   this.mode     apart (waiting on their own sides), meet (the line falling, she flies over and hops on), live (acts.js has them)
   koopa.state   swim (in the water, floating or under it), leap (out of it, with or without her), skim (along it on his shell)
   kiko.state    fly, plunge (beak first), float (on the water by herself), hop (onto his back), ride (on it), off (jumping up)
   x and y are where they are on the page, in pixels, and z is how far behind it she flies, in metres.
   U is how many pixels a metre of the game's world is.

   How they move is all in the animators' takes, which rig.js plays. The code here only carries them about: along a jump, on the
   swell, through a turn, as the game does.

   Whatever they are in the middle of, once nobody asks anything more of them she flies back to him and he swims back to
   where they met. So an act can be cut short anywhere. */
import { Acts, Dozing } from './acts.js';
import { loadHeroes, breathe, get, warm, Actor } from './rig.js';
import { Painter, prepare } from './paint.js';
import { Water } from './water.js';

const ALONE = 0.2; // how deep he floats by himself, from the water down to his feet, in metres
const DUO = 0.15; // and with her on his back: about where the game has it
const ASLEEP = 0.1; // and asleep, when his chin is down
const PIVOT = 0.17; // his feet are this far under the middle of him, which is where he is on the page
const HANGING = 0.76; // how far his feet hang below him while she carries him
const SWIM = 2.05; // when he reaches her, in seconds after they set off
/* When things happen in the takes, in seconds. */
const LEAVE = 0.25; // he leaves the water at the end of his crouch
const TOUCH = 0.4; // and is back in it this long after she starts to set him down
const PUSH = 0.25; // she pushes off his back, or off the water
const LAND = 0.5; // she lands on his back
const TURN = 0.14; // and how long she takes to turn to him for it
const BESIDE = 0.95; // where she comes down before she hops on, from the middle of him, in metres
/* The three ways she hops on, by the side of him she is on: how far to his right and ahead of him each take starts, in metres, and
   which way she faces in it. */
const HOPS = { hopLeft: [-0.64, 0, 90], hopRight: [0.66, 0, -90], hopBack: [0, -0.69, 0] };
/* Takes that are left to finish, whatever else is going on. */
const WHOLE = new Set(['squawk', 'dash', 'dabble', 'boost', 'skimOut', 'leapIn', 'leapOut', 'airSpin', 'jumpIn', 'jumpOut', 'glideOut', 'look', 'takeOff', 'land', 'hopOff', ...Object.keys(HOPS)]);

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
  constructor(canvas, rigs, sheet, { onstate = () => {}, at = null, foot = false, ready } = {}) {
    this.canvas = canvas;
    this.onstate = onstate;
    this.at = at;
    this.reach = foot ? 0.7 : 1.6; // how far she carries him: at the foot of a page, not over the words
    this.rigs = rigs;
    this.water = new Water();
    this.dots = [];
    this.rings = [];
    this.later = []; // things that happen a moment from now
    this.koopa = { a: new Actor(rigs.koopa, 'koopa'), x: 0, y: 0, vx: 0, vy: 0, yaw: 128, pitch: 0, state: 'swim', want: null, face: 1, sit: ALONE, bank: 0, drip: 0, mind: 0, stroke: 0, drift: 1.6 };
    this.kiko = {
      a: new Actor(rigs.kiko, 'kiko'),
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
      drip: 0,
      mind: 0.8
    };
    this.mode = 'apart';
    this.zoom = 0;
    this.easing = { zoom: 0, rise: 0 }; // how fast those two are changing
    this.rise = 0; // the view stands further back still, while they are up on her wings
    this.brace = false; // and just before
    this.clock = 0;
    this.quiet = 0;
    this.pause = 3; // until one of them looks about
    this.look = null;
    this.scale = 1;
    this.acts = foot ? new Dozing(this) : new Acts(this);
    const css = getComputedStyle(canvas);
    const colour = (name) => [1, 3, 5].map((i) => parseInt(css.getPropertyValue(name).trim().slice(i, i + 2), 16) / 255 || 0);
    this.paint = new Painter(ready, rigs, sheet, this.water.out, [colour('--sky'), colour('--sea')]);
    this.size();
    this.koopa.a.play('swim', { fade: 0 });
    this.kiko.a.play('glide', { fade: 0 });
    this.reset();
    if (!foot) return;
    this.together();
    this.sleep(0);
    this.koopa.sit = ASLEEP;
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
    this.water.swell = this.near / 230;
    /* When they are up to something the view eases back, so there is room for it under the lid. */
    this.lid = read('--lid', 0);
    this.far = Math.min(this.near * read('--back', 0.72), (this.line - this.lid) / 1.96);
    /* Words in the sky, on the screens that have their headline there. */
    this.words = [...(canvas.parentElement?.querySelectorAll('h1 span span') ?? [])].map((w) => w.getBoundingClientRect()).map((r) => ({ left: r.left - box.left, right: r.right - box.left, under: r.bottom - box.top })).filter((r) => r.under < this.line);
    /* Where the header has words in it she flies under them. */
    const head = document.querySelector('.top nav')?.getBoundingClientRect();
    this.header = head?.width ? { to: head.right - box.left + this.far * 0.6, under: head.bottom - box.top + 8 } : { to: 0, under: 0 };
    this.U = this.mode === 'apart' ? this.small : this.near;
    this.high = this.far;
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
    Object.assign(koopa, { x: this.meetX, sit: DUO, vx: 0, vy: 0, yaw: 134, state: 'swim', want: null });
    koopa.y = this.rest(this.meetX);
    Object.assign(kiko, { state: 'ride', landed: false, vx: 0, vy: 0, z: 0, roll: 0, want: null, path: null, stay: false });
    koopa.a.play('float', { fade: 0 });
    kiko.a.play('duoIdle', { fade: 0 });
    this.onstate('together');
  }

  /* Where he floats. */
  rest(x) {
    return this.surface(x) - this.U * (PIVOT - this.koopa.sit);
  }

  /* How the water leans there, in degrees. */
  slope(x) {
    const d = this.U * 0.45;
    return Math.atan2(this.surface(x - d) - this.surface(x + d), d * 2) * 57.3;
  }

  /* As far left as she can be in the air, and as high as she can be there. */
  get shore() {
    return Math.max(this.far * 0.7, this.clear && this.clear + this.far * 0.45);
  }

  ceiling(x) {
    const { lid, far, header } = this;
    return mix(Math.max(lid, header.under), lid, smooth(x, header.to, header.to + far)) + far * 0.95;
  }

  get riding() {
    return this.kiko.state === 'ride';
  }

  /* Both of them where they met, with nothing going on. */
  get home() {
    return this.riding && this.koopa.state === 'swim' && !this.koopa.want && !(this.dancing > 0) && Math.abs(this.koopa.x - this.meetX) < this.U * 0.25;
  }

  /* ---------- what acts.js can ask of them ---------- */

  /* Out of the water. He crouches first. With her on his back she opens her wings at the top and carries him; by himself he turns
     right round in the air. `now` is for when he is already on his way out, and `small` is a hop with her, for joy. */
  leap({ now = 0, small = 0 } = {}) {
    const { koopa, kiko, U } = this;
    if (koopa.state !== 'swim' || koopa.y > this.surface(koopa.x) + U * 0.45 || kiko.state === 'hop' || this.pushing) return;
    Object.assign(koopa, { state: 'leap', want: null, t: 0, glide: false, landing: 0, small, dip: now ? 0 : LEAVE });
    this.brace = false;
    if (now) {
      this.launch(now);
      return;
    }
    koopa.vy = U * 0.5;
    if (!this.riding) {
      koopa.a.play('leapIn', { fade: 0.08, restart: true });
      return;
    }
    for (const { a } of [koopa, kiko]) a.play('jumpIn', { fade: 0.08, restart: true });
    koopa.low = true;
    if (small) return;
    /* As far as there is room for on her wings, and the view stands back enough for them to be up there. */
    const room = (koopa.face > 0 ? this.W - koopa.x : koopa.x) - this.far * 1.15;
    koopa.drift = clamp(room / this.far / 1.7, 0.1, this.reach);
    this.headroom(koopa.x + koopa.face * koopa.drift * this.far * 1.9);
  }

  launch(force) {
    const { koopa, kiko, U } = this;
    koopa.t = 0;
    koopa.vy = -U * force;
    koopa.drip = 1;
    this.splash(koopa.x, koopa.small ? 4 : 8);
    if (this.riding) for (const { a } of [koopa, kiko]) a.play('jump', { fade: 0.1 });
    else koopa.a.play('airSpin', { fade: 0.08, then: 'leap', restart: true });
  }

  /* How far back the view has to stand for the two of them to be up in the air between here and there, clear of any words. Where
     that would make them tiny they only jump. */
  headroom(to) {
    const { koopa, far, line, lid, header, words } = this;
    const from = mix(koopa.x, to, 0.25);
    const left = Math.min(from, to) - far * 0.45;
    const right = Math.max(from, to) + far * 0.45;
    const roof = Math.max(4, lid, left < header.to ? header.under : 0, ...words.filter((w) => w.left < right && w.right > left).map((w) => w.under));
    const high = (line - roof) / 2.3;
    koopa.low = high < far * 0.55;
    this.high = koopa.low ? far : clamp(high, far * 0.72, far);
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
    koopa.drip = 1;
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
    if (['hop', 'off', 'plunge'].includes(kiko.state) || this.koopa.state === 'leap') return;
    kiko.a.play('squawk', { fade: 0.1, restart: true, then: this.riding ? 'duoIdle' : kiko.state === 'float' ? 'float' : 'glide' });
  }

  /* A little jump for joy together, or a shout if they are apart. */
  cheer() {
    if (this.home) this.leap({ small: 2.7 });
    else this.squawk();
  }

  /* The page is scrolled, and the sea slops about in it. */
  slop(by) {
    const { koopa, U } = this;
    const k = clamp(by / 90, -1, 1);
    this.water.push(0.3 + Math.random() * 0.1, k * 0.55 * this.water.swell, 16);
    this.water.push(0.62 + Math.random() * 0.1, k * -0.55 * this.water.swell, 16);
    if (koopa.state === 'swim' && Math.abs(koopa.vy) < U * 0.7) koopa.vy -= k * U * 0.35;
  }

  hopOff() {
    const { kiko } = this;
    if (!this.riding) return;
    Object.assign(kiko, { state: 'off', seat: true, t: 0, cool: 1.1 });
    kiko.a.play('hopOff', { fade: 0.08, restart: true });
    this.onstate('apart');
  }

  /* She is still on his back, about to jump off it, and he keeps still for her. */
  get pushing() {
    const { kiko } = this;
    return kiko.state === 'off' && kiko.seat && kiko.t < PUSH;
  }

  /* Up off his back, or off the water. The jump is in the take; when it is over she beats her wings and flies on from there. */
  leaving(dt) {
    const { koopa, kiko, U } = this;
    const before = kiko.t;
    kiko.t += dt;
    if (before < PUSH / (kiko.seat ? 1 : 2) && kiko.t >= PUSH / (kiko.seat ? 1 : 2)) {
      if (kiko.seat) {
        kiko.vx = koopa.vx * 0.5;
        koopa.vy += U * 0.5;
        this.push(koopa.x, 1.2, 6);
        this.ring(koopa.x, 0.8);
      } else {
        kiko.drip = 0.8;
        this.splash(kiko.x, 4);
      }
    }
    if (!this.pushing) kiko.x = clamp(kiko.x + kiko.vx * dt, Math.min(kiko.x, this.shore), this.W - U * 0.6);
    if (kiko.t < kiko.a.top.length - 0.03) return;
    kiko.y -= kiko.a.playOn('flap', { fade: 0.12, speed: 1.25, then: 'glide' }) * U;
    kiko.vy = -U * (kiko.seat ? 1.2 : 3); // as fast as the take had her going
    kiko.state = 'fly';
    kiko.flap = 1.1;
    if (kiko.path) kiko.path.stops[0] = [kiko.x, kiko.y, kiko.z];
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
    for (const who of [this.koopa, this.kiko]) who.a.play('sleep', { fade, at: 2.85 });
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
    this.brace = false;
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

  /* Water thrown up to both sides. `body` is half as wide as whoever is lying in it. When nobody is, and it was a big one, a
     spout comes up where the hole closes. */
  splash(x, force, body = 0) {
    const { U } = this;
    this.push(x, -force * 0.55, 4);
    if (force > 2) this.ring(x, clamp(force / 8, 0.4, 1.1));
    const y = this.surface(x);
    const big = clamp(force / 8, 0.45, 1.25);
    const n = Math.round(clamp(force * 2, 5, 20));
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      const up = 0.35 + Math.random() * 1.05;
      const s = U * (1.2 + Math.random() * 2.1) * big;
      this.dot(x + side * U * (body + (0.1 + Math.random() * 0.24) * big), y - 2, side * Math.cos(up) * s, -Math.sin(up) * s, 0.007 + Math.random() ** 2 * 0.026, 'drop');
    }
    if (force < 6) return;
    if (!body) this.later.push([0.15, () => {
      for (let i = 0; i < 6; i++) this.dot(x + (Math.random() - 0.5) * U * 0.12, this.surface(x) - 2, (Math.random() - 0.5) * U * 0.7, -U * (1.7 + i * 0.32) * big, 0.024 - i * 0.0026, 'drop');
    }]);
    for (let i = 0; i < 9; i++) this.dot(x + (Math.random() - 0.5) * U * (0.6 + body), y + U * (0.25 + Math.random() * 0.4), 0, -U * (0.45 + Math.random() * 0.4), 0.007 + Math.random() * 0.02, 'bubble');
  }

  /* A ring that spreads on the water. */
  ring(x, strong) {
    if (this.rings.length > 5) this.rings.shift();
    this.rings.push({ x, age: 0, size: 0.6 + strong * 0.5, from: strong, wide: 0, strong: 0, thick: 0 });
  }

  /* A drop or a bubble. `size` is in metres, so on a phone they are as small beside the two of them as on a big screen. */
  dot(x, y, vx, vy, size, kind, back = Math.random() < 0.5) {
    if (this.dots.length < 150) this.dots.push({ x, y, vx, vy, r: Math.max(1, size * this.U), kind, age: 0, left: kind === 'drop' ? 1.6 : 9, back });
  }

  /* ---------- a frame ---------- */

  step(dt) {
    this.clock += dt;
    if (this.look) {
      this.look.age += dt;
      if (this.look.age > 5) this.look = null;
    }
    this.water.step(dt);
    this.later = this.later.filter((l) => (l[0] -= dt) > 0 || l[1]());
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
      const y = this.surface(koopa.x) - over + (mix(koopa.sit - PIVOT, 0.42, smooth(over / U, 0, 0.6)) * U) / Math.cos(tilt);
      const soft = U * 0.07;
      koopa.y = deep + Math.log1p(Math.exp((y - deep) / soft)) * soft;
      koopa.vx = (koopa.x - x0) / Math.max(dt, 0.001);
      koopa.vy = (koopa.y - y0) / Math.max(dt, 0.001);
      if (!this.up && over < U * 0.2) {
        this.up = true;
        this.splash(koopa.x + U * 0.4, 5);
      }
      if (this.up) this.push(koopa.x + U * 0.55, -0.02 * (koopa.vx / U) * dt * 240, 4);
    } else {
      if (koopa.a.playing === 'swim') {
        koopa.a.play('float', { fade: 0.35 });
        koopa.x = this.meetX;
        koopa.vx = 0;
      }
      koopa.vy += (-(koopa.y - this.rest(koopa.x)) * 60 - koopa.vy * 7.5) * dt;
      koopa.y += koopa.vy * dt;
    }
    const lean = t < SWIM ? clamp(Math.atan2(koopa.vy, Math.abs(koopa.vx) + U * 0.5) * 57.3 * 0.8, -18, 14) : 0;
    koopa.pitch += (lean - koopa.pitch) * settle(8, dt);
    koopa.yaw += (mix(134, 112, clamp(Math.hypot(koopa.vx, koopa.vy) / (U * 2), 0, 1)) - koopa.yaw) * settle(6, dt);
    if (kiko.state === 'fly') {
      /* She turns to him and beats her wings as the line starts to go, and once more to slow down beside him. */
      const beat = t < 0.12 ? 0 : t < 1.05 ? 1 : 2;
      if (beat !== this.beat) {
        this.beat = beat;
        if (beat) kiko.a.play('flap', { fade: 0.1, restart: true, speed: 1.25, then: 'glide' });
      }
      const k = ease(clamp(t / 1.75, 0, 1));
      const to = this.berth();
      kiko.x = mix(from.sx, this.meetX + to.x - koopa.x, k);
      kiko.y = mix(from.sy, this.line - U * 0.04, k) - Math.sin(k * Math.PI) * U * 0.12;
      kiko.z = to.z * k;
      kiko.yaw = mix(mix(226, 246, smooth(t, 0.05, 0.5)), to.yaw, smooth(t, 1.1, 1.7));
      kiko.pitch = Math.sin(k * Math.PI) * -7;
      if (t > 1.8) this.hopOn();
    }
    if (kiko.state === 'ride') {
      this.mode = 'live';
      this.onstate('together');
    }
  }

  /* Where she comes down to hop on from, and which hop it is. */
  berth() {
    const { koopa, kiko, U } = this;
    const side = kiko.x < koopa.x ? -1 : 1;
    const take = side !== koopa.face ? 'hopBack' : side > 0 ? 'hopLeft' : 'hopRight';
    /* On a small screen there may not be room to stand as far off, or she would try for ever. */
    const x = clamp(koopa.x + side * U * BESIDE, this.shore, this.W - U * 0.6);
    return { take, x, z: 0.2, yaw: koopa.yaw + HOPS[take][2] };
  }

  hopOn() {
    const { koopa, kiko, U } = this;
    const { take } = this.berth();
    const [right, on] = HOPS[take];
    const a = koopa.yaw / 57.2958;
    /* The take has her start beside the place she ends up at. She stays where she is as it comes in. */
    const from = { x: kiko.x, y: kiko.y, z: kiko.z, yaw: kiko.yaw, pitch: kiko.pitch, roll: kiko.roll };
    const base = { x: kiko.x - (Math.cos(a) * right + Math.sin(a) * on) * U, z: kiko.z - Math.cos(a) * on + Math.sin(a) * right };
    Object.assign(kiko, { state: 'hop', t: 0, landed: false, want: null, from, base });
    kiko.a.play(take, { fade: TURN, restart: true, then: 'duoIdle' });
  }

  seat() {
    const [x, y, z] = this.koopa.a.joint(this.rigs.koopa.seat);
    return { x: this.W / 2 + x * this.U, y: this.H / 2 - y * this.U, z };
  }

  /* The hop is in the take. All that is added is what is left of the way to his back, while she is in the air. */
  hopping(dt) {
    const { kiko, koopa } = this;
    const { from, base } = kiko;
    const seat = this.seat();
    kiko.t += dt;
    const k = smooth(kiko.t, 0, TURN);
    const over = smooth(kiko.t, 0.22, LAND);
    kiko.x = mix(mix(from.x, base.x, k), seat.x, over);
    kiko.z = mix(mix(from.z, base.z, k), seat.z, over);
    kiko.y = mix(from.y, seat.y, over);
    kiko.yaw = from.yaw + wrap(koopa.yaw - from.yaw) * k;
    kiko.pitch = mix(from.pitch * (1 - k), koopa.pitch, over);
    kiko.roll = from.roll * (1 - k);
    if (kiko.t < LAND) return;
    /* He takes her weight, as he does when the two of them land. */
    Object.assign(kiko, { state: 'ride', landed: true, vx: 0, vy: 0 });
    koopa.vy += this.U * 0.9;
    if (koopa.state === 'swim') koopa.a.play('jumpOut', { fade: 0.1, at: 0.05, restart: true, then: 'float' });
    this.push(koopa.x, -2.4, 7);
    this.ring(koopa.x, 0.9);
    if (this.mode === 'live') this.onstate('together');
  }

  /* The view moves as a camera does: it starts gently, and it stops gently. */
  ease(what, on, quick, dt) {
    const { easing } = this;
    easing[what] += (((on ? 1 : 0) - this[what]) * quick * quick - easing[what] * 2 * quick) * dt;
    this[what] += easing[what] * dt;
  }

  live(dt) {
    /* The view stands back while anything is going on, and comes in again once it has been quiet for a moment. */
    this.quiet = this.home && !this.acts.busy ? this.quiet + dt : 0;
    const back = this.quiet < 0.6;
    const now = this.koopa.state === 'leap' && this.rise < 0.7 ? 11 : 5.5; // pressed, he jumps at once, and the view has to be there
    this.ease('zoom', back, back ? now : 2.6, dt);
    const { koopa, kiko } = this;
    const up = ((koopa.state === 'leap' && !koopa.small) || this.brace) && this.riding;
    this.ease('rise', up, up ? now : 3.2, dt);
    const was = this.U;
    this.U = mix(mix(this.near, this.far, this.zoom), this.high, this.rise);
    const { U } = this;
    /* They stay as far above the water as they were while the view moves. */
    for (const who of [koopa, kiko]) who.y = this.line + (who.y - this.line) * (U / was);
    this.angle = 0;
    if (koopa.state === 'leap') this.leaping(dt);
    else if (koopa.state === 'skim') this.skimming(dt);
    else this.swim(dt);
    kiko.cool = Math.max(0, kiko.cool - dt);
    if (kiko.state === 'plunge') this.plunging(dt);
    else if (kiko.state === 'off') this.leaving(dt);
    else if (kiko.path) this.soaring(dt);
    else if (kiko.state === 'fly' || kiko.state === 'float') this.fly(dt);
    if (this.riding && koopa.state === 'swim' && koopa.y > this.surface(koopa.x) + U * 0.22) this.hopOff();
    if (this.dancing > 0) {
      this.dancing -= dt;
      if (this.dancing <= 0 || koopa.want) {
        this.dancing = 0;
        koopa.a.play('float', { fade: 0.3 });
        if (this.riding) kiko.a.play('duoIdle', { fade: 0.3 });
      }
    }
    this.breather(dt);
    const wait = this.acts.busy || this.sleeping || this.dancing > 0 || koopa.want;
    if (!wait && (this.riding || koopa.x < this.shore) && Math.abs(koopa.x - this.meetX) > U * 0.2) koopa.want = { x: this.meetX, y: this.line, hold: 0 };
  }

  /* With nothing going on, first one of them looks about, and then the other. They stop as soon as the visitor does something. */
  breather(dt) {
    const { koopa, kiko, look } = this;
    const idle = { float: koopa, duoIdle: kiko };
    if (look?.age < 0.2 || !this.home) {
      this.pause = 2.4;
      for (const [take, { a }] of Object.entries(idle)) if (a.playing === 'look' && (this.home || a === koopa.a)) a.play(take, { fade: 0.22 });
      return;
    }
    if (this.acts.busy || this.sleeping || look?.age < 3) return;
    this.pause -= dt;
    if (this.pause > 0) return;
    this.pause = 3.4 + Math.random() * 3;
    this.turn = !this.turn;
    const take = this.turn ? 'duoIdle' : 'float';
    if (idle[take].a.playing === take) idle[take].a.play('look', { fade: 0.25, then: take });
  }

  /* want.pace: how many times faster than usual. want.breach: he comes up fast enough to leave the water. */
  swim(dt) {
    const { koopa, U } = this;
    const top = this.surface(koopa.x);
    const rest = this.rest(koopa.x);
    const want = this.pushing ? null : koopa.want;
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
      this.leap({ now: 5.2 });
      return;
    }
    const deep = koopa.y - rest;
    koopa.vx += (ax * U * 2.7 - koopa.vx) * settle(4.5, dt);
    const under = deep > U * 0.1 || ay > 0.05;
    if (under) koopa.vy += ((ay * 2.1 - (want ? 0 : 1)) * U - koopa.vy) * settle(4, dt);
    else koopa.vy += (-deep * 60 - koopa.vy * 7.5) * dt;
    koopa.x += koopa.vx * dt;
    koopa.y += koopa.vy * dt;
    if (koopa.y < rest && under && koopa.vy < 0) {
      koopa.y = rest;
      if (koopa.vy < -U * 0.8) {
        this.push(koopa.x, (koopa.vy / U) * 0.9, 6);
        this.splash(koopa.x, 3, 0.4);
      }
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
    if (!under && fast > 0.4) {
      const bow = koopa.x + Math.sign(koopa.vx) * U * 0.55;
      this.push(bow, -0.016 * fast * dt * 240, 4);
      if (Math.random() < dt * 9 * (fast - 0.9)) this.dot(bow, this.surface(bow) - 2, koopa.vx * (0.7 + Math.random() * 0.5), -U * (0.7 + Math.random() * 0.8), 0.006 + Math.random() * 0.012, 'drop');
    }
    /* Each stroke sends a ring out from him. */
    koopa.stroke += dt * (0.55 + Math.min(fast, 2));
    if (koopa.stroke > 1 && !this.sleeping) {
      koopa.stroke = 0;
      if (!under) this.ring(koopa.x, 0.34 + Math.min(fast, 1.4) * 0.2);
    }
    if (under && fast > 0.5 && Math.random() < dt * 5 * fast) this.dot(koopa.x + Math.sign(koopa.vx) * U * (Math.random() - 0.5), koopa.y - U * 0.1, 0, -U * (0.5 + Math.random() * 0.4), 0.008 + Math.random() * 0.019, 'bubble');
    if (Math.abs(koopa.vx) > U * 0.25) koopa.face = Math.sign(koopa.vx);
    const go = clamp(fast / 1.4, 0, 1);
    const yaw = koopa.face > 0 ? mix(134, 104, go) : mix(226, 256, go);
    koopa.yaw += wrap(yaw - koopa.yaw) * settle(6, dt);
    const steer = want ? 1 : 0.25;
    const lean = under ? clamp(Math.atan2(koopa.vy, Math.abs(koopa.vx) + U * 0.35) * 57.3, -40, 50) * steer * clamp(deep / (U * 0.5), 0, 1)  : clamp(fast * -4, -9, 0); // his chin comes up as he gets going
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
    if (koopa.dip > 0) {
      koopa.dip -= dt;
      koopa.x += koopa.vx * dt;
      koopa.y += koopa.vy * dt;
      koopa.vy *= 1 - settle(6, dt);
      koopa.pitch *= 1 - settle(9, dt);
      if (koopa.dip <= 0) this.launch(koopa.small || (!this.riding ? 4.8 : koopa.low ? 3.8 : 5.75));
      return;
    }
    const high = (top - koopa.y) / U; // how far up he is
    const drop = (this.rest(koopa.x) - koopa.y) / U; // and how far he has to go
    koopa.vy += U * (koopa.landing || 13.5) * dt;
    if (this.riding && !koopa.low && !koopa.glide && !koopa.landing && koopa.vy > -U * 0.9) {
      /* The top of it: her wings open, and catch the air. */
      koopa.glide = true;
      koopa.vy = -U * 0.75;
      koopa.a.play('glide', { fade: 0.16 });
      kiko.a.play('duoGlide', { fade: 0.16 });
    }
    if (koopa.glide) {
      koopa.vy = Math.min(koopa.vy, U * 0.15 + U * 0.55 * smooth(koopa.t, 0.5, 1.3));
      if (high < HANGING - PIVOT + 0.2 && Math.random() < dt * 14) {
        /* His feet trail in the water. */
        this.push(koopa.x, -0.5, 2.5);
        this.dot(koopa.x, top - 2, -koopa.vx * 0.3, -U * (0.5 + Math.random() * 0.7), 0.007 + Math.random() * 0.01, 'drop');
      }
      if (high < HANGING - PIVOT + 0.1) {
        /* She sets him down, and they meet the water just when the take has them do it. */
        koopa.glide = false;
        koopa.landing = Math.max(2, (2 * (drop - (koopa.vy / U) * TOUCH)) / TOUCH ** 2);
        koopa.a.play('glideOut', { fade: 0.1, then: 'float' });
        kiko.a.play('glideOut', { fade: 0.1, then: 'duoIdle' });
      }
    } else if (!koopa.landing && koopa.vy > 0 && drop < (koopa.vy / U) * 0.07) this.touch();
    const fly = koopa.face * Math.min(1, Math.abs(koopa.vx) / (U * 1.2)) * U * (this.riding ? koopa.drift : 2.4);
    if (!koopa.small) koopa.vx += (fly - koopa.vx) * settle(2.5, dt);
    koopa.x = clamp(koopa.x + koopa.vx * dt, U * 0.75, this.W - U * 0.75);
    koopa.y += koopa.vy * dt;
    if (Math.abs(koopa.vx) > U * 0.25) koopa.face = Math.sign(koopa.vx);
    if (!koopa.small) koopa.yaw += wrap((koopa.face > 0 ? 118 : 242) - koopa.yaw) * settle(5, dt);
    koopa.pitch *= 1 - settle(7, dt);
    if (koopa.t < 0.15 || koopa.y < this.rest(koopa.x)) return;
    koopa.state = 'swim';
    this.splash(koopa.x, clamp(koopa.vy / U * 2.4, 4, 9), 0.45);
    koopa.vy = Math.min(koopa.vy, U * 1.35);
    if (!koopa.landing) this.touch();
    koopa.landing = 0;
    koopa.glide = false;
  }

  /* Into the water. By himself he goes in head first, at half the speed it was made at, as in the game. */
  touch() {
    const { koopa, kiko } = this;
    koopa.landing = 13.5;
    if (!this.riding) koopa.a.play('leapOut', { fade: 0.1, speed: 0.6, restart: true, then: 'float' });
    else {
      koopa.a.play('jumpOut', { fade: 0.07, restart: true, then: 'float' });
      kiko.a.play('jumpOut', { fade: 0.07, restart: true, then: 'duoIdle' });
    }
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
    const lie = this.surface(koopa.x) - U * 0.08;
    if (koopa.vy < 0 || koopa.y < lie) return;
    koopa.y = lie;
    koopa.skips -= 1;
    this.splash(koopa.x, 3 + koopa.skips, 0.25);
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
    const near = koopa.state === 'swim' && koopa.y < this.rest(koopa.x) + U * 0.14 && Math.abs(koopa.vy) < U * 0.6 && Math.abs(koopa.pitch) < 14 && !WHOLE.has(koopa.a.playing);
    const berth = this.berth();
    /* With nothing else to do she comes back to him, or waits above where he went under. */
    if (!want && kiko.cool <= 0 && !kiko.stay) want = near ? {
      x: berth.x,
      y: top - U * 0.04,
      home: true
    } : { x: koopa.x + (koopa.x > this.W / 2 ? -0.7 : 0.7) * U, y: this.surface(koopa.x) - U * 1.05, home: true };
    const floor = top + U * (kiko.a.playing === 'dabble' ? 0.08 : 0.3); // tail up, she shows more of herself
    const wet = kiko.state === 'float';
    const [left, right] = [Math.min(kiko.x, this.shore), this.W - U * 0.6];
    if (want) {
      const x = clamp(want.x, this.shore, right);
      const dx = x - kiko.x;
      let dy = clamp(want.y, this.ceiling(x), top + U * 0.3) - kiko.y;
      if (wet && (Math.abs(dy) < U * 0.36 || (near && want.home))) dy = 0; // she can paddle there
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
    if (wet) kiko.vy += ((floor - kiko.y) * 60 - kiko.vy * 8) * dt; // she bobs
    else kiko.vy += (ay * U * 2.7 - kiko.vy) * settle(3.6, dt);
    kiko.x = clamp(kiko.x + kiko.vx * dt, left, right);
    kiko.y = Math.max(kiko.y + kiko.vy * dt, this.ceiling(kiko.x));
    kiko.z += ((near && want?.home ? berth.z : 0) - kiko.z) * settle(4, dt);
    if (!wet && kiko.y > top + U * 0.02) {
      kiko.state = 'float';
      kiko.a.play('land', { fade: 0.08, restart: true, then: 'float' });
      this.splash(kiko.x, clamp(kiko.vy / U * 2, 2, 5));
    }
    if (wet && ay < -0.35 && !WHOLE.has(kiko.a.playing)) {
      Object.assign(kiko, { state: 'off', seat: false, t: 0 });
      kiko.a.play('takeOff', { fade: 0.08, restart: true });
      return;
    }
    if (Math.abs(kiko.vx) > U * 0.3) kiko.face = Math.sign(kiko.vx);
    else if (Math.abs(koopa.x - kiko.x) > U * 0.3 && !kiko.want) kiko.face = Math.sign(koopa.x - kiko.x);
    const go = clamp(Math.abs(kiko.vx) / (U * 2), 0, 1);
    const gap = Math.hypot(kiko.x - berth.x, kiko.y - top);
    const turn = wrap((near && want?.home && gap < U * 0.9 ? berth.yaw : kiko.face > 0 ? mix(138, 108, go) : mix(222, 252, go)) - kiko.yaw) * settle(near && gap < U * 0.9 ? 8 : 5, dt);
    kiko.yaw += turn;
    kiko.roll += ((wet ? 0 : clamp((turn / Math.max(dt, 0.001)) * -0.1, -20, 20)) - kiko.roll) * settle(5, dt);
    kiko.pitch += (clamp((Math.abs(kiko.vx) / U) * 6 + (kiko.vy / U) * 5, -18, 24) * (wet ? 0 : 1) - kiko.pitch) * settle(5, dt);
    if (kiko.state !== 'float') this.wings(dt);
    else if (!WHOLE.has(kiko.a.playing)) kiko.a.play(Math.abs(kiko.vx) > U * 0.3 ? 'paddle' : 'float', { fade: 0.25 });
    const over = Math.abs(kiko.x - koopa.x) < U * 0.35 && kiko.y > top - U * 0.35;
    if (near && want?.home && (gap < U * 0.2 || over || (wet && gap < U * 0.5)) && !WHOLE.has(kiko.a.playing)) this.hopOn();
  }

  particles(dt) {
    const { U } = this;
    this.dots = this.dots.filter((d) => {
      d.age += dt;
      d.left -= dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.kind === 'drop') {
        d.vy += U * 9 * dt;
        if (d.vy < 0 || d.y < this.surface(d.x)) return d.left > 0;
        if (d.r > U * 0.015) this.push(d.x, -0.22, 1.6);
        return false;
      }
      d.x += Math.sin(d.age * 7 + d.r) * 0.35;
      return d.y > this.surface(d.x) + 2;
    });
    this.rings = this.rings.filter((r) => {
      r.age += dt;
      const k = r.age / (0.9 + r.size * 0.7);
      r.wide = U * r.size * (0.42 + 1.15 * (1 - (1 - k) ** 2));
      r.strong = 0.75 * r.from * (1 - k) ** 1.4 * smooth(r.age, 0, 0.12);
      r.thick = (U / 230) * mix(1.5, 0.4, k);
      return k < 1;
    });
    /* Out of the water they drip. */
    for (const who of [this.koopa, this.kiko]) {
      const { state } = who;
      const in_ = state === 'swim' || state === 'float';
      if ((in_ && who.y > this.surface(who.x) + U * 0.3) || (state === 'float' && who.a.playing === 'dabble')) who.drip = 0.9;
      else who.drip = Math.max(0, who.drip - dt);
      if (who.drip > 0 && !in_ && state !== 'ride' && who.y < this.surface(who.x) - U * 0.1 && Math.random() < dt * 34 * who.drip) this.dot(who.x + (Math.random() - 0.5) * U * 0.8, who.y + U * (Math.random() * 0.2 - 0.05), who.vx * 0.5, who.vy * 0.4 + U * 0.2, 0.006 + Math.random() * 0.01, 'drop', true);
    }
    if (this.sleeping && Math.random() < dt * 0.7) this.dot(this.koopa.x + U * 0.62 * this.koopa.face, this.surface(this.koopa.x) + U * 0.22, 0, -U * 0.22, 0.016 + Math.random() * 0.011, 'bubble');
  }

  /* Page pixels to stage metres, then the poses. */
  place(dt) {
    const { koopa, kiko, U, W, H } = this;
    const k = koopa.a;
    k.x = (koopa.x - W / 2) / U;
    k.y = (H / 2 - koopa.y) / U - PIVOT;
    k.z = 0;
    k.yaw = koopa.yaw;
    k.pitch = koopa.pitch;
    /* He rides the waves. She keeps her balance on him. */
    const afloat = koopa.state === 'swim' && koopa.y < this.surface(koopa.x) + U * 0.2;
    koopa.sit += ((this.sleeping ? ASLEEP : this.riding || kiko.landed ? DUO : ALONE) - koopa.sit) * settle(3, dt);
    koopa.bank += ((afloat ? clamp(this.slope(koopa.x) * this.level * 1.15, -14, 14) : 0) - koopa.bank) * settle(7, dt);
    k.bank = koopa.bank;
    this.gaze(koopa, 0.2, dt);
    k.pose();
    const g = kiko.a;
    if (kiko.state === 'hop') this.hopping(dt);
    if (this.riding || this.pushing) {
      const [x, y, z] = k.joint(this.rigs.koopa.seat);
      g.x = x;
      g.y = y;
      g.z = z;
      g.yaw = koopa.yaw;
      g.pitch = koopa.pitch;
      g.roll = 0;
      g.bank = koopa.bank * 0.45;
      Object.assign(kiko, { x: W / 2 + x * U, y: H / 2 - g.y * U, z, yaw: koopa.yaw, pitch: koopa.pitch, roll: 0 });
    } else {
      g.x = (kiko.x - W / 2) / U;
      g.y = (H / 2 - kiko.y) / U;
      g.z = kiko.z;
      g.yaw = kiko.yaw;
      g.pitch = kiko.pitch;
      g.roll = kiko.roll;
      g.bank += ((kiko.state === 'float' ? clamp(this.slope(kiko.x), -14, 14) : 0) - g.bank) * settle(7, dt);
    }
    this.gaze(kiko, this.riding || kiko.state !== 'float' ? 1.35 : 0.5, dt);
    g.pose();
  }

  /* What one of them has their mind on: what the visitor is doing, or the visitor, and now and then the other one. She can't see
     him under her, so she looks where they are going. */
  attend(who, dt) {
    const { U, koopa, kiko, acts } = this;
    const other = who === kiko ? { x: koopa.x, y: koopa.y } : { x: kiko.x, y: kiko.y - U * (kiko.state === 'float' ? 0.5 : 0.9) };
    if (this.mode !== 'live') return other;
    if (this.look && !(acts.now && !this.riding && this.look.age > 0.8)) return this.look;
    if (acts.now && !this.riding) return other;
    who.mind -= dt;
    if (who.mind < 0) {
      who.glance = !who.glance;
      who.mind = who.glance ? 1.8 : 4 + Math.random() * 4;
    }
    return who.glance ? (this.riding && who === kiko ? 'ahead' : other) : null;
  }

  /* Heads and eyes, to what is there to be looked at: the one thing a take can't know. In a take that uses the head itself, the
     animator has it. */
  gaze(who, height, dt) {
    const { a } = who;
    const { U } = this;
    if (this.sleeping || this.dancing > 0 || ['skim', 'plunge', 'hop', 'off'].includes(who.state) || WHOLE.has(a.playing)) {
      a.look(0, 0, null);
      return;
    }
    const at = this.attend(who, dt);
    if (at === 'ahead') {
      a.look(0, 0, null);
      return;
    }
    const head = who.y - height * U;
    const calm = this.koopa.state === 'leap' && (this.riding || who === this.koopa) ? 0.35 : 1;
    let x = wrap(172 - who.yaw) / 57.3;
    let y = who === this.kiko ? 0.24 : 0.1; // the visitor is a little above them
    let on = [(who.x - this.W / 2) / U, (this.H / 2 - head) / U, -7];
    if (at) {
      const dx = (at.x - who.x) / U;
      const dy = (head - at.y) / U;
      x = wrap(Math.atan2(dx, -1.9) * 57.3 - who.yaw) / 57.3;
      y = Math.atan2(dy, 2.4);
      on = [(at.x - this.W / 2) / U, (this.H / 2 - at.y) / U, at === this.look ? -1.7 : 0];
    }
    /* Floating, he keeps his chin up, out of the water. */
    if (who === this.koopa && who.state === 'swim' && who.y < this.surface(who.x) + U * 0.2) y = Math.max(y, 0.2);
    a.look(x * calm, y * calm, on);
  }

  frame(dt) {
    this.step(dt);
    this.paint.draw(this);
  }
}

/* Their colours, unpacked away from the page's own thread. */
async function colours(url) {
  return createImageBitmap(await (await get(url)).blob());
}

let kept; // the heroes, once fetched, for when the scene starts again in a window of another size

export async function openStage(canvas, options) {
  const { rigs: rigsAt, sheet: sheetAt } = document.documentElement.dataset;
  kept ??= Promise.all([loadHeroes(rigsAt), colours(sheetAt)]);
  kept.catch(() => { kept = null; }); // a fetch that failed is tried again next time
  /* The programs compile while the heroes are on their way. */
  const [[rigs, sheet], ready] = await Promise.all([kept, prepare(canvas)]);
  await breathe();
  if (ready.gl.isContextLost()) throw new Error('webgl lost');
  const stage = new Stage(canvas, rigs, sheet, { ...options, ready });
  await breathe();
  warm(rigs);
  return stage;
}
