/* The surface of the sea on the first screen, as a row of springs: push one down and the push travels. */
export const COLS = 256; // how many springs there are

export class Water {
  constructor() {
    this.h = new Float32Array(COLS);
    this.v = new Float32Array(COLS);
    this.t = 0;
    this.swell = 1; // how big the waves are that are always there
    this.out = new Float32Array(COLS);
  }

  push(u, force, width = 5) {
    const c = u * COLS;
    for (let i = Math.max(1, (c - width * 3) | 0); i < Math.min(COLS - 1, c + width * 3); i++) this.v[i] += force * Math.exp(-(((i - c) / width) ** 2));
  }

  step(dt) {
    const { h, v } = this;
    this.t += dt;
    const n = Math.max(1, Math.round(dt * 240));
    for (let k = 0; k < n; k++) {
      for (let i = 1; i < COLS - 1; i++) v[i] += (h[i - 1] + h[i + 1] - 2 * h[i]) * 0.22 - h[i] * 0.0011;
      for (let i = 1; i < COLS - 1; i++) {
        v[i] *= 0.9935;
        h[i] += v[i];
      }
      h[0] = h[1];
      h[COLS - 1] = h[COLS - 2];
    }
    for (let i = 0; i < COLS; i++) this.out[i] = h[i] + (Math.sin(i * 0.11 + this.t * 1.15) * 2 + Math.sin(i * 0.047 - this.t * 0.8) * 3) * this.swell;
  }

  /* How fast it is rising there. */
  speed(u) {
    return this.v[Math.min(COLS - 1, Math.max(0, (u * COLS) | 0))];
  }

  at(u) {
    const f = Math.min(1, Math.max(0, u)) * (COLS - 1);
    const i = f | 0;
    const next = this.out[Math.min(COLS - 1, i + 1)];
    return this.out[i] + (next - this.out[i]) * (f - i);
  }
}
