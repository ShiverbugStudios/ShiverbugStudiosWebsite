/* The heroes of Out of Water, drawn live: the game's own meshes, joints and animation takes. No library. */

const Q = 8191;
const ROUND = new Set(['dance', 'sleep', 'plunge']); // takes that go round and round here, though they weren't made to

/* A file, which early.js may have asked for already. */
export async function get(url) {
  const asked = window.early?.[url];
  if (asked) delete window.early[url]; // it can only be read once
  let res = await asked?.catch(() => null);
  if (!res?.ok) res = await fetch(url);
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res;
}

async function inflate(url) {
  const res = await get(url);
  const out = res.body.pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(out).arrayBuffer();
}

const unzig = (u) => (u >>> 1) ^ -(u & 1);

/* Bytes come split into low and high planes, which is what makes them pack small. */
function read16(bytes, at, n, signed) {
  const out = signed ? new Int32Array(n) : new Uint16Array(n);
  for (let i = 0; i < n; i++) {
    const u = bytes[at + i] | (bytes[at + n + i] << 8);
    out[i] = signed ? unzig(u) : u;
  }
  return out;
}

function decode(h, bytes, buf, base) {
  const n = h.verts;
  const pos = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const nrm = new Int8Array(n * 4);
  const bone = new Uint8Array(n * 4);
  const weight = new Uint8Array(n * 4);
  for (let c = 0; c < 3; c++) {
    const d = read16(bytes, base + h.pos + c * n * 2, n, true);
    for (let i = 0, v = 0; i < n; i++) {
      v = (v + d[i]) & 65535;
      pos[i * 3 + c] = h.lo[c] + (v / 65535) * h.size;
    }
    for (let i = 0; i < n; i++) nrm[i * 4 + c] = (bytes[base + h.nrm + c * n + i] << 24) >> 24;
  }
  for (let c = 0; c < 2; c++) {
    const d = read16(bytes, base + h.uv + c * n * 2, n, true);
    for (let i = 0, v = 0; i < n; i++) {
      v = (v + d[i]) & 65535;
      uv[i * 2 + c] = v / 65535;
    }
  }
  for (let i = 0; i < n; i++) {
    let left = 255;
    for (let c = 0; c < 4; c++) bone[i * 4 + c] = bytes[base + h.bi + c * n + i];
    for (let c = 1; c < 4; c++) {
      const w = bytes[base + h.bw + (c - 1) * n + i];
      weight[i * 4 + c] = w;
      left -= w;
    }
    weight[i * 4] = left;
  }
  const t = h.tris;
  const idx = new Uint16Array(t * 3);
  const d0 = read16(bytes, base + h.idx, t);
  const d1 = read16(bytes, base + h.idx + t * 2, t);
  const d2 = read16(bytes, base + h.idx + t * 4, t);
  for (let i = 0, a = 0; i < t; i++) {
    a += d0[i];
    idx[i * 3] = a;
    idx[i * 3 + 1] = a + d1[i];
    idx[i * 3 + 2] = a + d2[i];
  }
  const shapes = h.shapes.map((s) => {
    const steps = read16(bytes, base + s.at, s.n);
    const move = read16(bytes, base + s.at + s.n * 2, s.n * 3, true);
    const at = new Uint16Array(s.n);
    const by = new Float32Array(s.n * 3);
    for (let i = 0, a = 0; i < s.n; i++) {
      a += steps[i];
      at[i] = a;
      for (let c = 0; c < 3; c++) by[i * 3 + c] = (move[c * s.n + i] / 32767) * h.shapeScale;
    }
    return { at, by, name: s.name };
  });
  /* A take is unpacked the first time it is asked for. */
  const takes = {};
  for (const [name, k] of Object.entries(h.takes)) {
    let take;
    Object.defineProperty(takes, name, { enumerable: true, get: () => (take ??= decodeTake(h, k, bytes, base, ROUND.has(name))) });
  }
  return {
    n: h.n,
    parent: h.parent,
    rest: h.rest,
    pal: h.pal,
    seat: h.seat,
    names: h.names,
    binds: new Float32Array(buf, base + h.binds, h.pal.length * 12),
    pos,
    uv,
    nrm,
    bone,
    weight,
    idx,
    shapes,
    takes,
  };
}

/* A take: per joint, a rotation and a position that either rest, hold one value, or move every frame. Most of them never move, so
   those are kept once (q0, p0), and only the joints that do move (turns, goes) have their frames, one frame after another. */
function decodeTake(h, k, bytes, base, round) {
  const F = k.f;
  const q0 = new Float32Array(h.n * 4);
  const p0 = new Float32Array(h.n * 3);
  const turns = [];
  const goes = [];
  const codes = Array.from(k.k, Number);
  const moving = (test) => codes.reduce((n, code) => n + (test(code) === 2), 0);
  const rots = moving((code) => code % 3);
  const ways = moving((code) => (code / 3) | 0);
  const rot = new Float32Array(F * rots * 4);
  const pos = new Float32Array(F * ways * 3);
  let ra = base + k.rot;
  let pa = base + k.pos;
  const track = (at, frames, channels, scale, out, from, stride) => {
    const raw = read16(bytes, at, frames * channels, true);
    for (let c = 0; c < channels; c++) {
      let v = 0;
      let step = 0;
      for (let f = 0; f < frames; f++) {
        const r = raw[c * frames + f];
        if (f === 0) v = r;
        else if (f === 1) {
          step = r;
          v += step;
        } else {
          step += r;
          v += step;
        }
        out[from + f * stride + c] = v * scale;
      }
    }
  };
  for (let j = 0; j < h.n; j++) {
    const code = codes[j];
    const kr = code % 3;
    const kp = (code / 3) | 0;
    if (kr === 2) {
      track(ra, F, 4, 1 / Q, rot, turns.length * 4, rots * 4);
      turns.push(j);
      ra += F * 8;
    } else if (kr) {
      track(ra, 1, 4, 1 / Q, q0, j * 4, 0);
      ra += 8;
    } else q0.set(h.rest[j].slice(3, 7), j * 4);
    if (kp === 2) {
      track(pa, F, 3, k.ps / 16383, pos, goes.length * 3, ways * 3);
      goes.push(j);
      pa += F * 6;
    } else if (kp) {
      track(pa, 1, 3, k.ps / 16383, p0, j * 3, 0);
      pa += 6;
    } else p0.set(h.rest[j].slice(0, 3), j * 3);
  }
  const ns = h.shapes.length;
  const w = new Float32Array(F * ns);
  for (let s = 0; s < ns; s++)
    for (let f = 0, v = 0; f < F; f++) {
      v = (v + bytes[base + k.w + s * F + f]) & 255;
      w[f * ns + s] = (v / 255) * 1.1;
    }
  return { frames: F, length: k.s, loop: round || !!k.loop, q0, p0, turns, goes, rot, pos, w };
}

/* Lets the browser answer a tap or a scroll between two heavy jobs. */
export const breathe = () => new Promise((done) => setTimeout(done));

export async function loadHeroes(url) {
  const buf = await inflate(url);
  const bytes = new Uint8Array(buf);
  const len = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + len)));
  const base = (4 + len + 7) & ~7;
  const koopa = decode(head.koopa, bytes, buf, base);
  await breathe();
  return { koopa, kiko: decode(head.kiko, bytes, buf, base) };
}

/* Unpacks the takes nobody has asked for yet, one at a time and only while the browser has nothing better to do, so that none of
   them has to be unpacked in the middle of a move. */
export async function warm(rigs) {
  const idle = () => new Promise((go) => (window.requestIdleCallback ? requestIdleCallback(go) : setTimeout(go, 60)));
  for (const { takes } of Object.values(rigs))
    for (const name of Object.keys(takes)) {
      await idle();
      takes[name]; // asking is enough
    }
}

/* Which way the model's side, its up and its front are, seen from one of its joints. */
function axes(rig, j) {
  const line = [];
  for (let i = j; i >= 0; i = rig.parent[i]) line.unshift(i);
  let m = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  for (const i of line) {
    const [x, y, z, w] = rig.rest[i].slice(3, 7);
    const r = [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
    m = m.map((_, k) => m[k - (k % 3)] * r[k % 3] + m[k - (k % 3) + 1] * r[(k % 3) + 3] + m[k - (k % 3) + 2] * r[(k % 3) + 6]);
  }
  return [0, 3, 6].map((k) => m.slice(k, k + 3));
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (k) => k * k * (3 - 2 * k);

/* How each of them looks at things, in radians and seconds: as they do in the game. His flippers hang off his neck, so only his
   head turns. Hers goes down less than it does there: seen from the front, chin down, she looks cross. */
const LOOKS = {
  koopa: { chain: [['head', 1]], yaw: 0.87, up: 0.44, down: 0.35, time: 0.22 },
  kiko: { chain: [['neck', 0.4], ['head', 0.6]], yaw: 1.22, up: 0.52, down: 0.2, time: 0.14 }
};
const EYES = { yaw: 0.245, pitch: 0.105, time: 0.06 };

/* On the way from one value to another, and there in about `time` seconds without going past it. s is [value, speed]. */
function toward(s, to, time, dt) {
  const w = 2 / time;
  const e = Math.exp(-w * dt);
  const d = s[0] - to;
  const t = (s[1] + w * d) * dt;
  s[1] = (s[1] - w * t) * e;
  s[0] = to + (d + t) * e;
}

/* One hero on stage: which takes are playing, the pose they add up to, and the matrices that move the mesh. All of how they move
   is in the takes, which the animators made by hand. Only the head and the eyes are turned here, to whatever they look at. */
export class Actor {
  constructor(rig, who) {
    this.rig = rig;
    this.looks = LOOKS[who];
    const n = rig.n;
    this.q = new Float32Array(n * 4);
    this.p = new Float32Array(n * 3);
    this.q1 = new Float32Array(n * 4);
    this.p1 = new Float32Array(n * 3);
    this.w = new Float32Array(rig.shapes.length);
    this.w1 = new Float32Array(rig.shapes.length);
    this.world = new Float32Array(n * 12);
    this.palette = new Float32Array(rig.pal.length * 12);
    this.shaped = new Float32Array(rig.pos);
    this.lastW = new Float32Array(rig.shapes.length).fill(-1);
    this.dirty = true;
    this.layers = [];
    this.x = 0;
    this.y = 0;
    this.z = 0;
    this.yaw = 180;
    this.pitch = 0;
    this.roll = 0;
    this.bank = 0; // the whole of them, leaning over on the page
    const joints = (test) => rig.names.flatMap((s, i) => (test.test(s) ? [i] : []));
    [this.body] = joints(/^jnt_COG$/);
    [this.head] = joints(/^jnt_head$/);
    this.chain = this.looks.chain.map(([name, share]) => [joints(new RegExp(`^jnt_${name}$`))[0], share]);
    this.eyes = joints(/^jnt_eye(_base)?_[LR]$/);
    this.lids = joints(/eyelid/);
    this.lidShapes = rig.shapes.flatMap((s, i) => (/eyelid/i.test(s.name) ? [i] : []));
    this.front = axes(rig, this.head);
    this.lookX = [0, 0];
    this.lookY = [0, 0];
    this.target = null; // what the eyes are on, in stage units
    this.eyeX = [0, 0];
    this.eyeY = [0, 0];
    this.blink = 1 + Math.random() * 3; // seconds until the next one, or below 0 how long it has been going on
    this.dt = 0;
  }

  /* Starts a take, blending from whatever is playing. A one-off take hands over to `then` when it ends. */
  play(name, { fade = 0.18, speed = 1, at = 0, then = null, restart = false } = {}) {
    const top = this.layers[this.layers.length - 1];
    if (top && top.name === name && !restart) {
      top.speed = speed;
      return;
    }
    this.layers.push({ name, take: this.rig.takes[name], t: at, speed, fade, age: 0, then, up: 0 });
    if (this.layers.length > 4) this.layers.shift();
  }

  /* The same, out of a take that has carried the body somewhere. Says how much higher they are now, so that whoever moves them can
     go on from there, and lets the old takes down by as much. */
  playOn(name, how) {
    this.gather();
    const now = this.p[this.body * 3 + 1] * this.lift() + this.up;
    this.play(name, { ...how, restart: true });
    const top = this.layers[this.layers.length - 1];
    this.sample(top, this.q1, this.p1, this.w1);
    const higher = now - this.p1[this.body * 3 + 1] * this.lift();
    for (const l of this.layers) if (l !== top) l.up -= higher;
    return higher;
  }

  /* The body joint's own units, in metres. */
  lift() {
    let k = 1;
    for (let i = this.rig.parent[this.body]; i >= 0; i = this.rig.parent[i]) k *= this.rig.rest[i][8];
    return k;
  }

  /* The take that has just been started. */
  get top() {
    return this.layers[this.layers.length - 1].take;
  }

  get playing() {
    const top = this.layers[this.layers.length - 1];
    return top ? top.name : '';
  }

  step(dt) {
    this.dt = dt;
    this.blink -= dt;
    if (this.blink < -this.rig.takes.blink.length) this.blink = 2 + Math.random() * 3.8;
    for (const l of this.layers) {
      l.t += dt * l.speed;
      l.age += dt;
      if (l.take.loop) l.t %= l.take.length;
    }
    const top = this.layers[this.layers.length - 1];
    if (top && !top.take.loop && top.t >= top.take.length) {
      if (top.then) {
        const next = top.then;
        top.then = null;
        if (typeof next === 'function') next();
        else this.play(next);
      } else top.t = top.take.length;
    }
    while (this.layers.length > 1 && this.layers[1].age >= this.layers[1].fade) this.layers.shift();
  }

  sample(layer, q, p, w) {
    const { take } = layer;
    const F = take.frames;
    const ft = Math.min(1, Math.max(0, layer.t / take.length)) * (F - 1);
    const a = Math.min(F - 1, ft | 0);
    const b = Math.min(F - 1, a + 1);
    const m = ft - a;
    q.set(take.q0);
    p.set(take.p0);
    tween(take.rot, take.turns, 4, a, b, m, q);
    tween(take.pos, take.goes, 3, a, b, m, p);
    const ns = w.length;
    for (let s = 0; s < ns; s++) w[s] = take.w[a * ns + s] + (take.w[b * ns + s] - take.w[a * ns + s]) * m;
  }

  /* What all the takes add up to. */
  gather() {
    const { rig, q, p, q1, p1, w, w1 } = this;
    this.sample(this.layers[0], q, p, w);
    this.up = this.layers[0].up;
    for (let i = 1; i < this.layers.length; i++) {
      const l = this.layers[i];
      const k = l.fade ? smooth(Math.min(1, l.age / l.fade)) : 1;
      this.up += (l.up - this.up) * k;
      this.sample(l, q1, p1, w1);
      for (let j = 0; j < rig.n; j++) {
        const o = j * 4;
        const s = q[o] * q1[o] + q[o + 1] * q1[o + 1] + q[o + 2] * q1[o + 2] + q[o + 3] * q1[o + 3] < 0 ? -1 : 1;
        for (let c = 0; c < 4; c++) q[o + c] += (q1[o + c] * s - q[o + c]) * k;
        for (let c = 0; c < 3; c++) p[j * 3 + c] += (p1[j * 3 + c] - p[j * 3 + c]) * k;
      }
      for (let s = 0; s < w.length; s++) w[s] += (w1[s] - w[s]) * k;
    }
    if (this.blink >= 0 || !this.lids.length) return;
    /* The eyelids alone, from the clip of a blink, over whatever else is going on. */
    const { blink } = rig.takes;
    const t = -this.blink;
    const k = smooth(clamp(Math.min(t / 0.07, (blink.length - t) / 0.12), 0, 1));
    this.sample({ take: blink, t }, q1, p1, w1);
    for (const j of this.lids) {
      const o = j * 4;
      const s = q[o] * q1[o] + q[o + 1] * q1[o + 1] + q[o + 2] * q1[o + 2] + q[o + 3] * q1[o + 3] < 0 ? -1 : 1;
      for (let c = 0; c < 4; c++) q[o + c] += (q1[o + c] * s - q[o + c]) * k;
    }
    for (const s of this.lidShapes) w[s] += (w1[s] - w[s]) * k;
  }

  pose() {
    const { rig, q, p, world } = this;
    this.gather();
    const root = this.root();
    for (let j = 0; j < rig.n; j++) {
      const o = j * 4;
      const s = rig.rest[j][7];
      const sy = rig.rest[j][8];
      const sz = rig.rest[j][9];
      let x = q[o];
      let y = q[o + 1];
      let z = q[o + 2];
      let v = q[o + 3];
      const l = 1 / (Math.hypot(x, y, z, v) || 1);
      x *= l;
      y *= l;
      z *= l;
      v *= l;
      const a = LOCAL;
      a[0] = (1 - 2 * (y * y + z * z)) * s;
      a[1] = 2 * (x * y - z * v) * sy;
      a[2] = 2 * (x * z + y * v) * sz;
      a[3] = p[j * 3];
      a[4] = 2 * (x * y + z * v) * s;
      a[5] = (1 - 2 * (x * x + z * z)) * sy;
      a[6] = 2 * (y * z - x * v) * sz;
      a[7] = p[j * 3 + 1];
      a[8] = 2 * (x * z - y * v) * s;
      a[9] = 2 * (y * z + x * v) * sy;
      a[10] = (1 - 2 * (x * x + y * y)) * sz;
      a[11] = p[j * 3 + 2];
      const parent = rig.parent[j];
      if (parent < 0) mul(root, 0, a, 0, world, j * 12);
      else mul(world, parent * 12, a, 0, world, j * 12);
      for (const [i, share] of this.chain) if (i === j) this.turn(j, this.lookX[0] * share, this.lookY[0] * share);
    }
    this.glance();
    for (let i = 0; i < rig.pal.length; i++) mul(world, rig.pal[i] * 12, rig.binds, i * 12, this.palette, i * 12);
    this.shape();
  }

  root() {
    const r = ROOT;
    const k = Math.PI / 180;
    const cy = Math.cos(this.yaw * k);
    const sy = Math.sin(this.yaw * k);
    const cx = Math.cos(this.pitch * k);
    const sx = Math.sin(this.pitch * k);
    const cz = Math.cos(this.roll * k);
    const sz = Math.sin(this.roll * k);
    /* Unity's order: roll, then pitch, then yaw. */
    r[0] = cy * cz + sy * sx * sz;
    r[1] = -cy * sz + sy * sx * cz;
    r[2] = sy * cx;
    r[3] = this.x;
    r[4] = cx * sz;
    r[5] = cx * cz;
    r[6] = -sx;
    r[7] = this.y + this.up;
    r[8] = -sy * cz + cy * sx * sz;
    r[9] = sy * sz + cy * sx * cz;
    r[10] = cy * cx;
    r[11] = this.z;
    if (this.bank) {
      const c = Math.cos(this.bank * k);
      const n = Math.sin(this.bank * k);
      for (let i = 0; i < 3; i++) {
        const a = r[i];
        const b = r[4 + i];
        r[i] = a * c - b * n;
        r[4 + i] = a * n + b * c;
      }
    }
    return r;
  }

  /* Turns a joint where it stands, from one direction on the stage towards another at right angles to it. */
  swing(j, a, b, by) {
    if (Math.abs(by) < 0.001) return;
    const w = this.world;
    const o = j * 12;
    const s = Math.sin(by);
    const c = Math.cos(by) - 1;
    for (let i = 0; i < 3; i++) {
      const v = [w[o + i], w[o + 4 + i], w[o + 8 + i]];
      const va = dot(v, a);
      const vb = dot(v, b);
      for (let r = 0; r < 3; r++) w[o + r * 4 + i] = v[r] + s * (b[r] * va - a[r] * vb) + c * (a[r] * va + b[r] * vb);
    }
  }

  /* What to look at: how far round and up it is from the way they face, in radians, and where it is on the stage for the eyes. */
  look(x, y, target) {
    const { yaw, up, down, time } = this.looks;
    this.target = target;
    toward(this.lookX, clamp(x, -yaw, yaw), time, this.dt);
    toward(this.lookY, clamp(y, -down, up), time, this.dt);
  }

  /* The eyes are there before the head is, and they stay in their sockets. */
  glance() {
    const o = this.head * 12;
    const w = this.world;
    const [side, up, ahead] = [0, 1, 2].map((i) => {
      const a = this.front[i];
      const v = [0, 4, 8].map((r) => w[o + r] * a[0] + w[o + r + 1] * a[1] + w[o + r + 2] * a[2]);
      const l = Math.hypot(...v) || 1;
      return v.map((n) => n / l);
    });
    let x = 0;
    let y = 0;
    if (this.target) {
      const d = this.target.map((n, i) => n - w[o + i * 4 + 3]);
      const f = dot(d, ahead);
      x = clamp(Math.atan2(dot(d, side), f), -EYES.yaw, EYES.yaw);
      y = clamp(Math.atan2(dot(d, up), Math.hypot(f, dot(d, side))), -EYES.pitch, EYES.pitch);
    }
    toward(this.eyeX, x, EYES.time, this.dt);
    toward(this.eyeY, y, EYES.time, this.dt);
    for (const j of this.eyes) {
      this.swing(j, ahead, side, this.eyeX[0]);
      this.swing(j, ahead, up, this.eyeY[0]);
    }
  }

  /* Turns one joint where it stands, by angles about the stage's up and right: how a head follows something. */
  turn(j, x, y) {
    if (Math.abs(x) + Math.abs(y) < 0.001) return;
    const w = this.world;
    const o = j * 12;
    const cx = Math.cos(x);
    const sx = Math.sin(x);
    const cy = Math.cos(y);
    const sy = Math.sin(y);
    for (let c = 0; c < 3; c++) {
      const a = w[o + c];
      const b = w[o + 4 + c];
      const d = w[o + 8 + c];
      const b1 = b * cy - d * sy;
      const d1 = b * sy + d * cy;
      w[o + c] = a * cx + d1 * sx;
      w[o + 4 + c] = b1;
      w[o + 8 + c] = -a * sx + d1 * cx;
    }
  }

  /* Eyelids and breathing: only the vertices a shape moves are touched, and only when it changes. */
  shape() {
    const { rig, w, lastW, shaped } = this;
    let same = true;
    for (let s = 0; s < w.length; s++)
      if (Math.abs(w[s] - lastW[s]) > 0.004) same = false;
    if (same) return;
    for (const { at }
      of rig.shapes)
      for (let i = 0; i < at.length; i++) {
        const v = at[i] * 3;
        shaped[v] = rig.pos[v];
        shaped[v + 1] = rig.pos[v + 1];
        shaped[v + 2] = rig.pos[v + 2];
      }
    rig.shapes.forEach(({ at, by }, s) => {
      const k = w[s];
      lastW[s] = k;
      if (k > 0.002)
        for (let i = 0; i < at.length; i++) {
          const v = at[i] * 3;
          shaped[v] += by[i * 3] * k;
          shaped[v + 1] += by[i * 3 + 1] * k;
          shaped[v + 2] += by[i * 3 + 2] * k;
        }
    });
    this.dirty = true;
  }

  /* Where a joint is on stage, in stage units. */
  joint(i) {
    const o = i * 12;
    return [this.world[o + 3], this.world[o + 7], this.world[o + 11]];
  }
}

/* The joints that move, part of the way `m` from frame a to frame b. */
function tween(frames, joints, size, a, b, m, out) {
  let i = a * joints.length * size;
  let k = b * joints.length * size;
  for (const j of joints) {
    const o = j * size;
    for (let c = 0; c < size; c++, i++, k++) out[o + c] = frames[i] + (frames[k] - frames[i]) * m;
  }
}

const LOCAL = new Float32Array(12);
const ROOT = new Float32Array(12);

function mul(A, a, B, b, out, o) {
  for (let r = 0; r < 3; r++) {
    const i = a + r * 4;
    const x = A[i];
    const y = A[i + 1];
    const z = A[i + 2];
    const w = A[i + 3];
    out[o + r * 4] = x * B[b] + y * B[b + 4] + z * B[b + 8];
    out[o + r * 4 + 1] = x * B[b + 1] + y * B[b + 5] + z * B[b + 9];
    out[o + r * 4 + 2] = x * B[b + 2] + y * B[b + 6] + z * B[b + 10];
    out[o + r * 4 + 3] = x * B[b + 3] + y * B[b + 7] + z * B[b + 11] + w;
  }
}
