/* The heroes of Out of Water, drawn live: the game's own meshes, joints and animation takes. No library. */

const Q = 8191;

async function inflate(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} ${res.status}`);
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
  const takes = {};
  for (const [name, k] of Object.entries(h.takes)) takes[name] = decodeTake(h, k, bytes, base);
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

/* A take: per joint, a rotation and a position that either rest, hold one value, or move every frame. */
function decodeTake(h, k, bytes, base) {
  const F = k.f;
  const rot = new Array(h.n);
  const pos = new Array(h.n);
  let ra = base + k.rot;
  let pa = base + k.pos;
  const track = (at, frames, channels, scale) => {
    const raw = read16(bytes, at, frames * channels, true);
    const out = new Float32Array(frames * channels);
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
        out[f * channels + c] = v * scale;
      }
    }
    return out;
  };
  for (let j = 0; j < h.n; j++) {
    const code = +k.k[j];
    const kr = code % 3;
    const kp = (code / 3) | 0;
    if (kr) {
      const f = kr === 1 ? 1 : F;
      rot[j] = track(ra, f, 4, 1 / Q);
      ra += f * 8;
    } else rot[j] = Float32Array.from(h.rest[j].slice(3, 7));
    if (kp) {
      const f = kp === 1 ? 1 : F;
      pos[j] = track(pa, f, 3, k.ps / 16383);
      pa += f * 6;
    } else pos[j] = Float32Array.from(h.rest[j].slice(0, 3));
  }
  const ns = h.shapes.length;
  const w = new Float32Array(F * ns);
  for (let s = 0; s < ns; s++)
    for (let f = 0, v = 0; f < F; f++) {
      v = (v + bytes[base + k.w + s * F + f]) & 255;
      w[f * ns + s] = (v / 255) * 1.1;
    }
  return { frames: F, length: k.s, loop: !!k.loop, rot, pos, w };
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

const X = [1, 0, 0];
const Y = [0, 1, 0];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* One hero on stage: which takes are playing, the pose they add up to, and the matrices that move the mesh. On top of the takes
   come the things that answer the moment: where the head and the eyes turn, blinks, and the give in a neck and a tail. */
export class Actor {
  constructor(rig) {
    this.rig = rig;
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
    this.scale = 1;
    this.face = new Float32Array(rig.shapes.length);
    this.lids = 1; // how much of a take's heavy eyelids to keep: less is wider awake
    this.isLid = rig.shapes.map((s) => /eyelid/i.test(s.name));
    const joints = (test) => rig.names.flatMap((s, i) => (test.test(s) ? [i] : []));
    [this.neck] = joints(/^jnt_neck$/);
    [this.head] = joints(/^jnt_head$/);
    [this.tail] = joints(/tail(_base)?$/);
    this.eyes = joints(/^jnt_eye(_base)?_[LR]$/);
    /* How the lids lie when the eyes are shut: as they do in the middle of a sleep. */
    const { sleep } = rig.takes;
    const f = sleep.frames >> 1;
    this.closed = joints(/eyelid/).map((j) => [j, sleep.rot[j].slice(...(sleep.rot[j].length > 4 ? [f * 4, f * 4 + 4] : [0, 4]))]);
    this.front = axes(rig, this.head);
    this.lookX = 0;
    this.lookY = 0;
    this.tilt = 0; // the head on one side
    this.target = null; // what the eyes are on, in stage units
    this.eyeX = 0;
    this.eyeY = 0;
    this.bank = 0; // the whole of them, leaning over on the page
    this.squash = 1; // above 1 is stretched, below is flattened
    this.squashing = 0;
    this.give = [0, 0]; // how far the neck and the tail have been left behind, across and up
    this.giving = [0, 0];
    this.was = null;
    this.shut = 0; // a blink, and when the next one is due
    this.blink = 1 + Math.random() * 3;
    this.dt = 0;
  }

  /* Starts a take, blending from whatever is playing. A one-off take hands over to `then` when it ends. */
  play(name, { fade = 0.18, speed = 1, at = 0, then = null, restart = false } = {}) {
    const top = this.layers[this.layers.length - 1];
    if (top && top.name === name && !restart) {
      top.speed = speed;
      return;
    }
    this.layers.push({ name, take: this.rig.takes[name], t: at, speed, fade, age: 0, then });
    if (this.layers.length > 4) this.layers.shift();
  }

  /* Holds one of the modeller's own expressions, 0 to 1, under whatever the take does. */
  express(name, k) {
    const i = this.rig.shapes.findIndex((s) => s.name === name);
    if (i >= 0) this.face[i] = k;
  }

  get playing() {
    const top = this.layers[this.layers.length - 1];
    return top ? top.name : '';
  }

  step(dt) {
    this.dt = dt;
    this.blink -= dt;
    if (this.blink < -0.2) this.blink = Math.random() < 0.2 ? 0.12 : 1.8 + Math.random() * 3.6;
    this.shut = this.blink < 0 ? Math.min(1, -this.blink / 0.06, (0.2 + this.blink) / 0.1) : 0;
    this.squashing += ((1 - this.squash) * 260 - this.squashing * 13) * dt;
    this.squash = clamp(this.squash + this.squashing * dt, 0.8, 1.2);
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

  /* A knock: below 0 flattens them for a moment, above 0 stretches them. */
  knock(k) {
    this.squashing += k;
  }

  /* The neck and the tail follow the body a little late. Called once a frame, when the body is where it is going to be. */
  follow(dt) {
    if (dt <= 0) return;
    const now = [this.x, this.y];
    const was = this.was ?? { at: now, v: [0, 0] };
    const v = now.map((n, i) => (n - was.at[i]) / dt);
    for (const i of [0, 1]) {
      const push = clamp((v[i] - was.v[i]) / dt, -28, 28);
      this.giving[i] += (-this.give[i] * 130 - this.giving[i] * 11 - push * 1.5) * dt;
      this.give[i] = clamp(this.give[i] + this.giving[i] * dt, -0.34, 0.34);
    }
    this.was = { at: now, v };
  }

  sample(layer, q, p, w) {
    const { take } = layer;
    const F = take.frames;
    const ft = Math.min(1, Math.max(0, layer.t / take.length)) * (F - 1);
    const a = Math.min(F - 1, ft | 0);
    const b = Math.min(F - 1, a + 1);
    const m = ft - a;
    for (let j = 0; j < this.rig.n; j++) {
      const R = take.rot[j];
      const P = take.pos[j];
      const ra = R.length > 4 ? a * 4 : 0;
      const rb = R.length > 4 ? b * 4 : 0;
      const pa = P.length > 3 ? a * 3 : 0;
      const pb = P.length > 3 ? b * 3 : 0;
      for (let c = 0; c < 4; c++) q[j * 4 + c] = R[ra + c] + (R[rb + c] - R[ra + c]) * m;
      for (let c = 0; c < 3; c++) p[j * 3 + c] = P[pa + c] + (P[pb + c] - P[pa + c]) * m;
    }
    const ns = w.length;
    for (let s = 0; s < ns; s++) w[s] = take.w[a * ns + s] + (take.w[b * ns + s] - take.w[a * ns + s]) * m;
  }

  pose() {
    const { rig, q, p, q1, p1, w, w1, world } = this;
    this.sample(this.layers[0], q, p, w);
    for (let i = 1; i < this.layers.length; i++) {
      const l = this.layers[i];
      let k = l.fade ? Math.min(1, l.age / l.fade) : 1;
      k = k * k * (3 - 2 * k);
      this.sample(l, q1, p1, w1);
      for (let j = 0; j < rig.n; j++) {
        const o = j * 4;
        const s = q[o] * q1[o] + q[o + 1] * q1[o + 1] + q[o + 2] * q1[o + 2] + q[o + 3] * q1[o + 3] < 0 ? -1 : 1;
        for (let c = 0; c < 4; c++) q[o + c] += (q1[o + c] * s - q[o + c]) * k;
        for (let c = 0; c < 3; c++) p[j * 3 + c] += (p1[j * 3 + c] - p[j * 3 + c]) * k;
      }
      for (let s = 0; s < w.length; s++) w[s] += (w1[s] - w[s]) * k;
    }
    if (this.shut > 0) {
      for (const [j, to] of this.closed) {
        const o = j * 4;
        const s = q[o] * to[0] + q[o + 1] * to[1] + q[o + 2] * to[2] + q[o + 3] * to[3] < 0 ? -1 : 1;
        for (let c = 0; c < 4; c++) q[o + c] += (to[c] * s - q[o + c]) * this.shut;
      }
    }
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
      const [across, up] = this.give;
      if (j === this.neck) {
        this.turn(j, this.lookX * 0.45, this.lookY * 0.4);
        this.swing(j, X, Y, -across);
        this.swing(j, [root[2], root[6], root[10]], Y, up * 0.7);
      } else if (j === this.head) {
        this.turn(j, this.lookX * 0.55, this.lookY * 0.6);
        this.swing(j, X, Y, across * 0.6 + this.tilt);
      } else if (j === this.tail) {
        this.swing(j, X, Y, across * 0.8);
        this.swing(j, [root[2], root[6], root[10]], Y, -up * 1.1);
      }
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
    const s = this.scale;
    /* Unity's order: roll, then pitch, then yaw. */
    r[0] = (cy * cz + sy * sx * sz) * s;
    r[1] = (-cy * sz + sy * sx * cz) * s;
    r[2] = sy * cx * s;
    r[3] = this.x;
    r[4] = cx * sz * s;
    r[5] = cx * cz * s;
    r[6] = -sx * s;
    r[7] = this.y;
    r[8] = (-sy * cz + cy * sx * sz) * s;
    r[9] = (sy * sz + cy * sx * cz) * s;
    r[10] = cy * cx * s;
    r[11] = this.z;
    if (this.squash !== 1) {
      const up = this.squash;
      const out = 1 / Math.sqrt(up);
      for (let i = 0; i < 12; i++) if (i % 4 < 3) r[i] *= i % 4 === 1 ? up : out;
    }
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

  /* The eyes are there before the head is. They jump, as eyes do, and they stay in their sockets. */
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
      x = clamp(Math.atan2(dot(d, side), f), -0.42, 0.42);
      y = clamp(Math.atan2(dot(d, up), Math.hypot(f, dot(d, side))), -0.26, 0.26);
      if (Math.abs(x - this.eyeX) > 0.4 && this.blink > 0.5) this.blink = 0; // a long way to look, so they blink on the way
    }
    const k = 1 - Math.exp(-24 * this.dt);
    this.eyeX += (x - this.eyeX) * k;
    this.eyeY += (y - this.eyeY) * k;
    for (const j of this.eyes) {
      this.swing(j, ahead, side, this.eyeX);
      this.swing(j, ahead, up, this.eyeY);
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

  /* Blinks, brows and smiles: only the vertices a shape moves are touched, and only when it changes. */
  shape() {
    const { rig, w, lastW, shaped, face } = this;
    let same = true;
    for (let s = 0; s < w.length; s++) w[s] = Math.max(this.isLid[s] ? Math.max(w[s] * this.lids, this.shut) : w[s], face[s]);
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
