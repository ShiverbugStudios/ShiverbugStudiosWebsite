/* What Koopa and Kiko do when nobody asks anything of them, and what they make of a visitor.

   An act is a generator. It yields how many seconds to wait, or a question to wait on until the answer is yes. stage.js brings
   the two of them back together by itself, so an act can stop anywhere: when it is over, or when the visitor does something. */

const REST = [4.5, 7.5]; // seconds between one act and the next
const NAP = 55; // seconds without a sign of the visitor before they nod off
const LINGER = 0.25; // how long the pointer rests somewhere before one of them goes to see
const BREAK = 0.7; // and how long before they leave what they were doing for it
const STILL = 1.3; // how long the visitor is still before they think of something to do
const BORED = 2.6; // and how long after it last moved they lose interest

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* The ends of the water where he can be out of it, and which way there is more of it. */
function room({ koopa, W, far, shore }) {
  const left = Math.max(far * 0.95, shore);
  const right = W - far * 0.95;
  const way = koopa.x - left > right - koopa.x ? -1 : 1;
  return { left, right, way, to: way < 0 ? left : right, from: way < 0 ? right : left };
}

/* A place in the air: across the page in pixels, up from the water and back from the reader in metres. */
const aloft = (s) => (x, up, z) => {
  const at = clamp(x, s.shore, s.W - s.far * 0.7);
  return [at, Math.max(s.line - s.far * up, s.ceiling(at)), z];
};

const ACTS = {
  /* Out of the water together, and down on her wings. */
  *leap(s) {
    const { koopa, W, far, line } = s;
    const way = koopa.x > W / 2 + 1 ? -1 : 1;
    const run = Math.min(far * 1.5, (way < 0 ? koopa.x : W - koopa.x) * 0.36);
    koopa.want = { x: koopa.x + way * run, y: line, pace: 1.15, hold: 1 };
    s.headroom(koopa.x + way * (run + far * 2.5));
    s.brace = true;
    yield 0.5;
    s.leap();
    yield () => koopa.state === 'swim';
    yield 0.5;
  },

  /* He rolls away behind the words and jumps out at the far side. She flies over to meet him. */
  *under(s) {
    const { koopa, kiko, far, line, deep } = s;
    const { way, to, from } = room(s);
    const sky = aloft(s);
    kiko.stay = true;
    s.hopOff();
    const run = Math.abs(to - koopa.x);
    s.soar([sky(koopa.x - way * far * 0.5, 1.05, 0.7), sky(koopa.x + way * run * 0.2, 1.15, 1.5), sky(koopa.x + way * run * 0.6, 1, 1.3), sky(to - way * far * 0.4, 0.95, 0.5), sky(to + way * far * 0.1, 0.8, 0)], 2.7);
    if (run < far * 2) {
      koopa.want = { x: from, y: deep, hold: 1 };
      yield () => Math.abs(koopa.x - from) < far * 0.3;
    } else {
      koopa.want = { x: koopa.x + way * far * 0.6, y: deep, hold: 1 };
      yield () => koopa.y > line + far * 0.35;
    }
    s.boost();
    const spring = Math.max(far * 1.5, Math.min(far * 2, Math.abs(to - from) * 0.5));
    if (s.clear) {
      /* The sky over there is full of words, so he goes all the way under them, turns round and jumps on this side. */
      koopa.want = { x: far * 1.1, y: deep, pace: 1.8, hold: 1 };
      yield () => koopa.x < far * 1.7;
      koopa.want = { x: s.meetX, y: deep, pace: 1.8, hold: 1 };
      yield () => koopa.x > s.meetX - far * 2;
      s.boost();
    } else {
      koopa.want = { x: to, y: deep, pace: 1.8, hold: 1 };
      yield () => Math.abs(to - koopa.x) < spring;
    }
    koopa.want = { x: koopa.x + Math.sign(koopa.vx) * far * 0.9, y: line - far * 0.8, pace: 1.7, breach: true };
    yield () => koopa.state === 'leap';
    yield () => koopa.state === 'swim';
    kiko.stay = false;
    yield () => s.riding;
    yield 0.4;
  },

  /* A turn about the sky, a roll, and down into the sea beak first. She tips up to see what is down there, and he comes for her. */
  *flight(s) {
    const { koopa, kiko, W, far, line } = s;
    const { way, to } = room(s);
    const run = Math.min(Math.abs(to - koopa.x), far * 4.2);
    const place = aloft(s);
    const sky = (m, up, z) => place(koopa.x + way * run * m, up, z);
    kiko.stay = true;
    s.hopOff();
    const drop = run < far * 2.4 ? 1 : 0.6; // where she goes in, clear of him
    s.soar([sky(-0.3, 1.0, 0.7), sky(-0.12, 1.15, 1.7), sky(0.35, 1.1, 1.8), sky(0.8, 1.0, 1.1), sky(1, 0.9, 0), sky(drop + 0.24, 0.85, -0.7), sky(drop, 1.15, -0.2)], 4.6);
    yield 1.5;
    kiko.a.play('dash', { fade: 0.12, restart: true, then: 'glide' });
    yield () => !kiko.path;
    s.plunge();
    yield () => kiko.state === 'float';
    yield 0.9;
    koopa.want = { x: kiko.x - way * far * 1.15, y: line, hold: 9 };
    kiko.a.play('dabble', { fade: 0.35, at: 1.1, speed: 1.15, then: 'float' });
    yield 4;
    yield () => kiko.a.playing !== 'dabble';
    koopa.want = null;
    kiko.stay = false;
    yield () => s.riding;
    yield 0.4;
  },

  *dance(s) {
    s.dance();
    yield () => !(s.dancing > 0);
  },

  /* He spins along the water on his shell like a stone, and she goes after him. */
  *skim(s) {
    const { koopa, kiko, far, line } = s;
    const { way, to, from } = room(s);
    const sky = aloft(s);
    kiko.stay = true;
    s.hopOff();
    s.soar([sky(koopa.x - way * far * 0.4, 1.05, 0.5), sky(koopa.x - way * far * 0.2, 1.2, 1.1), sky((koopa.x + to) / 2, 1.1, 1), sky(to - way * far * 0.8, 0.9, 0.3)], 2.8);
    if (Math.abs(to - koopa.x) < far * 2) {
      koopa.want = { x: from, y: line, hold: 1 };
      yield () => Math.abs(koopa.x - from) < far * 0.3;
    }
    koopa.want = { x: koopa.x + way * far * 2, y: line, hold: 1 };
    yield 0.45;
    s.skim(way, clamp(Math.abs(to - koopa.x) / far / 1.5, 0.7, 2.7));
    yield () => koopa.state === 'swim';
    kiko.stay = false;
    yield () => s.riding;
    yield 0.4;
  }
};
const FIRST = ['leap', 'under', 'flight', 'dance', 'skim']; // in this order the first time

export class Acts {
  constructor(stage) {
    this.s = stage;
    this.now = null; // the act that is on
    this.wait = 0;
    this.t = 0;
    this.rest = 1.8;
    this.alone = 0;
    this.list = [...FIRST];
    this.at = null; // where the pointer is, when there is nothing there to press
    this.after = null; // which of them has gone to it
    this.glad = 0;
    this.last = null; // the act before
    this.over = null; // which of them the pointer is on
    this.greeted = false; // whether she has said something to the pointer
  }

  get busy() {
    return Boolean(this.now || this.after);
  }

  step(dt) {
    const { s } = this;
    this.alone += dt;
    this.glad -= dt;
    if (s.mode === 'apart') {
      /* She calls to him, and then it all tips over. */
      this.t += dt;
      if (this.t > 0.7 && !this.called) {
        this.called = true;
        s.squawk();
      }
      if (this.t > 1.7) s.meet();
      return;
    }
    if (s.mode !== 'live') return;
    if (this.at) this.follow(dt);
    if (this.now) this.go(dt);
    else if (!this.after && s.home && !s.sleeping) {
      this.rest -= dt;
      if (this.rest > 0 || this.alone < STILL) return;
      if (this.alone > NAP) s.sleep();
      else this.start(this.next());
    }
  }

  next() {
    if (!this.list.length) {
      this.list = [...FIRST].sort(() => Math.random() - 0.5);
      if (this.list[0] === this.last) this.list.push(this.list.shift());
    }
    return this.list.shift();
  }

  start(name) {
    this.last = name;
    this.now = ACTS[name](this.s);
    this.wait = 0;
    this.t = 0;
    this.s.onstate(name);
  }

  /* On to the next step of an act once its wait is over. No question is waited on for ever. */
  go(dt) {
    this.t += dt;
    const { wait } = this;
    if (typeof wait === 'number' ? this.t < wait : !wait() && this.t < 6) return;
    this.t = 0;
    const { value, done } = this.now.next();
    if (done) this.stop();
    else this.wait = value;
  }

  stop() {
    this.now = null;
    this.after = null;
    this.rest = REST[0] + Math.random() * (REST[1] - REST[0]);
    this.s.free();
  }

  /* ---------- the visitor ---------- */

  /* Any sign of them. */
  here() {
    this.alone = 0;
    if (!this.s.sleeping) return;
    this.s.wake();
    this.rest = 2.5;
  }

  /* The pointer moved. `open` is whether there is nothing under it to press or to read. */
  point(x, y, open) {
    const { s } = this;
    const was = s.look;
    this.here();
    s.look = { x, y, age: 0, at: s.clock };
    if (s.mode === 'live' && was?.at) this.ripple(was, x, y);
    this.at = open ? { x, y, t: 0 } : null;
    const over = open && s.mode === 'live' ? this.under(x, y) : null;
    if (over && over !== this.over && over.state !== 'fly') s.ring(over.x, 0.5);
    this.over = over;
    if (!this.after) return;
    if (open) this.lead();
    else this.stop();
  }

  /* It is a hand in the water: a wave where it goes through the surface, a wake along it, and bubbles below. */
  ripple(was, x, y) {
    const { s } = this;
    const { U } = s;
    const top = s.surface(x);
    const fast = Math.min(12, Math.hypot(x - was.x, y - was.y) / U / Math.max(0.008, s.clock - was.at));
    if ((was.y - top) * (y - top) < 0) {
      s.push(x, clamp(((y - was.y) / U) * 4, -1.4, 1.4), 3);
      if (fast > 3) s.splash(x, clamp(fast * 0.45, 2.1, 4));
    } else if (Math.abs(y - top) < U * 0.16 && fast > 1) s.push(x, fast * 0.05, 2.5);
    if (y > top + U * 0.15 && Math.random() < fast * 0.03) s.dot(x, y, (x - was.x) * 2, -U * (0.4 + Math.random() * 0.4), 0.006 + Math.random() * 0.014, 'bubble');
  }

  /* Which of them is there. */
  under(x, y) {
    const { koopa, kiko, U } = this.s;
    const tall = kiko.state === 'float' ? 0.25 : 0.55;
    if (Math.hypot(x - kiko.x, y - (kiko.y - U * tall)) < U * 0.5) return kiko;
    return Math.hypot((x - koopa.x) * 0.75, y - koopa.y) < U * 0.45 ? koopa : null;
  }

  /* Once it rests, she goes to it in the sky and he does in the sea. */
  follow(dt) {
    const { s, at } = this;
    at.t += dt;
    if (this.after) {
      if (this.after === s.kiko && !this.greeted && at.t > 0.5 && Math.hypot(s.kiko.vx, s.kiko.vy) < s.U * 0.4) {
        this.greeted = true;
        s.squawk();
      }
      if (at.t < BORED) return;
      this.at = null;
      this.stop();
    } else if (at.t > (this.now ? BREAK : LINGER) && (this.now || s.home) && s.riding && s.koopa.state === 'swim') {
      const { x, y } = s.kiko;
      if (Math.hypot(at.x - x, at.y - (y - s.U * 0.5)) > s.far * 1.1) {
        this.now = null;
        this.lead();
      } else this.at = null;
    }
  }

  /* As near to the pointer as each of them can get. */
  lead() {
    const { s, at } = this;
    const { koopa, kiko, far } = s;
    const who = at.y < s.line - far * 0.15 ? kiko : koopa;
    if (this.after !== who) {
      s.free();
      this.after = who;
      this.way = at.x < who.x ? -1 : 1;
      this.greeted = false;
      if (who === kiko) s.hopOff();
      else if (at.y > s.line + far * 0.4 && Math.abs(at.x - who.x) > far * 1.6) s.boost();
    }
    if (Math.abs(at.x - who.x) > far * 0.9) this.way = at.x < who.x ? -1 : 1;
    if (who === kiko) kiko.want = { x: at.x - this.way * far * 0.62, y: at.y + far * 0.85, hold: 99 };
    else koopa.want = { x: at.x - this.way * far * 0.8, y: this.depth(at.x, at.y), hold: 99 };
  }

  /* Along the top with her on his back, or properly under without her. Never half and half, or he would drag her through the
     water. Where there are words above it he stays under. */
  depth(x, y) {
    const { line, far, deep, clear } = this.s;
    return y < line + far * 0.4 && x > clear ? line : clamp(y, Math.min(deep, line + far * 0.55), deep);
  }

  /* A click or a tap: on one of them, or somewhere for one of them to go. */
  press(x, y) {
    const { s } = this;
    const { koopa, kiko, U, far } = s;
    this.here();
    s.look = { x, y, age: 0 };
    if (s.mode === 'apart') s.meet();
    if (s.mode !== 'live') return;
    this.stop();
    const top = s.surface(x);
    const over = this.under(x, y);
    if (over === kiko) s.squawk();
    else if (over) s.leap();
    else if (y < top - U * 0.05) {
      s.hopOff();
      kiko.want = { x, y: y + far * 0.6, hold: 1.6, pace: 1.35 };
    } else {
      s.splash(x, 4);
      koopa.want = { x, y: this.depth(x, y), hold: 1, pace: 1.35 };
    }
  }

  /* A link is pointed at, or reached with the keyboard. They look, and when it leads to their own game they are glad. */
  notice(x, y, glad) {
    const { s } = this;
    this.here();
    s.look = { x, y, age: 0 };
    this.at = null;
    if (this.after) this.stop();
    if (!glad || this.glad > 0 || s.mode !== 'live') return;
    this.glad = 6;
    s.cheer();
  }

  /* The page is moving, and they look where the visitor is going. */
  scroll(by) {
    const { s } = this;
    this.here();
    this.at = null;
    if (this.after) this.stop();
    if (Math.abs(by) < 2) return;
    s.look = { x: s.W / 2, y: by > 0 ? s.H * 1.5 : -s.H * 0.3, age: 4 };
    if (s.mode === 'live') s.slop(by);
  }

  /* The visitor went away and has come back. */
  back() {
    this.here();
    if (this.now || this.s.mode !== 'live') return;
    this.s.squawk();
    this.list.unshift('leap');
    this.rest = 1.1;
  }
}

/* At the foot of a page. They are asleep until someone comes, they watch what is done there, and they nod off again. */
export class Dozing extends Acts {
  constructor(stage) {
    super(stage);
    this.list = [];
    this.stir = 1.1; // seconds after the visitor arrives
  }

  step(dt) {
    const { s } = this;
    this.alone += dt;
    this.glad -= dt;
    if (this.now) this.go(dt);
    else if (s.sleeping && this.stir > 0) {
      this.stir -= dt;
      if (this.stir <= 0) this.here();
    } else if (!s.sleeping && s.home && this.alone > 14) s.sleep();
  }

  here() {
    this.alone = 0;
    this.stir = 0;
    if (!this.s.sleeping) return;
    this.s.wake();
    this.s.squawk();
  }

  point(x, y) {
    const { s } = this;
    const was = s.look;
    this.here();
    s.look = { x, y, age: 0, at: s.clock };
    if (was?.at) this.ripple(was, x, y);
    const over = this.under(x, y);
    if (over && over !== this.over && over.state !== 'fly') s.ring(over.x, 0.5);
    this.over = over;
  }

  press(x, y) {
    const { koopa, U } = this.s;
    this.point(x, y);
    if (!this.now && Math.abs(x - koopa.x) < U * 0.8 && y > koopa.y - U * 1.2) this.start('leap');
  }

  scroll() {}

  back() {
    this.here();
  }
}
