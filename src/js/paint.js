/* Draws the first screen with WebGL2, and nothing but the browser: the sky and the sea, the two heroes, drops, bubbles and rings. */

import { COLS } from './water.js';

const DEPTH = 9; // metres from the eye to the stage: long, so nothing bends at the edges
const ABOVE = 0.16; // how far the eye looks down on them, in radians
const RINGS = 6; // the most rings on the water at once
const DOT = 6; // numbers for each drop
const SHADE = 1024; // how fine the shadows are
const BOTH = ['koopa', 'kiko'];
const TOGETHER = [BOTH];
const APART = [['koopa'], ['kiko']];

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const WATER = `
uniform vec2 uPivot; uniform vec4 uLine; uniform sampler2D uWave;
/* Pixels below the water at a point: positive in the sea. uLine is cos, sin, half the span, how level it is. */
float below(vec2 p, out float slope) {
  vec2 d = p - uPivot;
  float u = (d.x * uLine.x + d.y * uLine.y) / (2. * uLine.z) + .5;
  float e = 1. / ${COLS}.;
  float h = texture(uWave, vec2(u, .5)).r;
  slope = (texture(uWave, vec2(u + e, .5)).r - texture(uWave, vec2(u - e, .5)).r) * uLine.w;
  return d.y * uLine.x - d.x * uLine.y + h * uLine.w;
}`;

const SEA_VS = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
const SEA_FS = `#version 300 es
precision highp float;
uniform vec3 uRes; uniform vec3 uSky; uniform vec3 uSea; uniform vec4 uRing[${RINGS}]; ${WATER}
out vec4 o;
void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y * uRes.z - gl_FragCoord.y) / uRes.z;
  float slope; float b = below(p, slope);
  float edge = .5 / uRes.z;
  vec3 c = mix(uSky, uSea, smoothstep(-edge, edge, b));
  float crest = clamp(abs(slope) * .16 - .12, 0., 1.) * 5.;
  c = mix(c, vec3(1.), smoothstep(-edge, edge, b) * (1. - smoothstep(crest - edge, crest + edge, b)) * step(.05, crest));
  /* Rings on the water: x, how wide, how strong and how thick. The sea is seen from a little above, so they lie nearly flat. */
  for (int i = 0; i < ${RINGS}; i++) {
    vec4 r = uRing[i];
    if (r.z <= 0. || b < 0. || b > r.y * .3) continue;
    vec2 d = vec2(p.x - r.x, b / .2); float l = max(length(d), 1.);
    float off = abs(l - r.y) / length(vec2(d.x, d.y / .2) / l);
    c = mix(c, vec3(1.), r.z * (1. - smoothstep(r.w - edge, r.w + edge * 2., off)));
  }
  o = vec4(c, 1.);
}`;

const HERO_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec2 aUv;
layout(location=3) in uvec4 aBone; layout(location=4) in vec4 aWeight;
uniform vec4 uPal[186]; uniform vec3 uView; uniform vec4 uTilt; uniform float uSheet; uniform mat4 uLight; uniform bool uCast;
out vec3 vN; out vec2 vT; out vec4 vL; out float vNear;
void main() {
  vec4 v = vec4(aPos, 1.); vec4 a = vec4(0.), b = vec4(0.), c = vec4(0.);
  for (int i = 0; i < 4; i++) { int k = int(aBone[i]) * 3; float w = aWeight[i]; a += uPal[k] * w; b += uPal[k + 1] * w; c += uPal[k + 2] * w; }
  vec3 q = vec3(dot(a, v), dot(b, v), dot(c, v));
  vec3 n = vec3(dot(a.xyz, aNrm), dot(b.xyz, aNrm), dot(c.xyz, aNrm));
  vNear = max(0., -q.z);
  /* The eye sits a little above them. */
  float cs = cos(uTilt.w), sn = sin(uTilt.w);
  q -= uTilt.xyz; q = vec3(q.x, q.y * cs + q.z * sn, q.z * cs - q.y * sn) + uTilt.xyz;
  n = vec3(n.x, n.y * cs + n.z * sn, n.z * cs - n.y * sn);
  vN = n; vT = vec2((aUv.x + uSheet) * .5, 1. - aUv.y);
  vL = uLight * vec4(q, 1.);
  if (uCast) { gl_Position = vL; return; }
  float w = 1. + q.z / uView.z;
  gl_Position = vec4(q.x * uView.x, q.y * uView.y, q.z / 5. * w, w);
}`;
const HERO_FS = `#version 300 es
precision highp float; precision highp sampler2DShadow;
uniform sampler2D uMap; uniform sampler2DShadow uShade; uniform vec3 uRes; uniform vec3 uSky; uniform vec3 uSea; uniform vec3 uSun; uniform bool uCast; uniform vec2 uFoam; ${WATER}
in vec3 vN; in vec2 vT; in vec4 vL; in float vNear; out vec4 o;
float shade(vec3 n) {
  vec3 p = vL.xyz * .5 + .5; p.z -= .006 + .012 * (1. - max(dot(n, uSun), 0.));
  float s = 0.; float e = 1.1 / 1024.;
  s += texture(uShade, p + vec3(-e, -e * .4, 0.)); s += texture(uShade, p + vec3(e, e * .4, 0.));
  s += texture(uShade, p + vec3(-e * .4, e, 0.)); s += texture(uShade, p + vec3(e * .4, -e, 0.));
  return s * .25;
}
/* Light coming down through the waves, as a net. */
float net(vec2 q, float t) {
  vec2 i = q; float c = 0.;
  for (int n = 1; n < 4; n++) {
    float s = t * (1. - 2.5 / float(n));
    i = q + vec2(cos(s - i.x) + sin(s + i.y), sin(s - i.y) + cos(s + i.x));
    c += 1. / length(vec2(q.x / (sin(i.x + s) * 200.), q.y / (cos(i.y + s) * 200.)));
  }
  return clamp(pow(1.17 - pow(c / 3., 1.4) * .001, 8.), 0., 1.);
}
void main() {
  if (uCast) { o = vec4(1.); return; }
  vec3 n = normalize(vN);
  vec3 base = texture(uMap, vT).rgb;
  /* As in the game, nothing on them shines. The colours were matched to pictures of them there. */
  float d = dot(n, uSun);
  float key = smoothstep(-.35, 1., d) * mix(1., shade(n), step(-.2, d));
  float up = n.y * .5 + .5;
  vec3 c = base * (mix(vec3(.38, .37, .41), vec3(.58, .54, .55), up) + key * vec3(.76, .62, .46));
  c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, 1.03);
  c = pow(clamp(c, 0., 1.), vec3(1. / 2.2));
  vec2 p = vec2(gl_FragCoord.x, uRes.y * uRes.z - gl_FragCoord.y) / uRes.z;
  /* The sea comes towards the reader, so it meets the near side of them lower on the page, and the line goes round them. */
  float slope; float b = below(p, slope) - vNear * uFoam.y * ${ABOVE} * uLine.w;
  float wet = smoothstep(0., .8, b) * uLine.w;
  if (wet > 0.) c += net(vec2(p.x, b * 1.6) / uFoam.y * 4.2, uFoam.x * .9) * wet * (n.y * .5 + .5) * .3;
  c = mix(c, uSea, wet * mix(.36, .74, smoothstep(0., uFoam.y * 1.3, b)));
  float line = uFoam.y * .0075 + .5;
  c = mix(c, vec3(1.), (1. - smoothstep(line - .5, line + .6, abs(b - line))) * uLine.w * .92);
  o = vec4(c, 1.);
}`;

const DOT_VS = `#version 300 es
layout(location=0) in vec4 aDot; layout(location=1) in vec2 aTail; uniform vec3 uRes; out vec2 vP; out float vA; out float vR; out float vL;
void main() {
  /* A drop has a tail behind it, as long as it is fast. */
  float l = length(aTail); vec2 along = l > .01 ? aTail / l : vec2(1., 0.);
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1); float r = aDot.z + 1.;
  vP = vec2(mix(-r, r + l, c.x), mix(-r, r, c.y)); vR = aDot.z; vA = aDot.w; vL = l;
  vec2 p = aDot.xy + along * vP.x + vec2(-along.y, along.x) * vP.y; gl_Position = vec4(p.x / uRes.x * 2. - 1., 1. - p.y / uRes.y * 2., 0., 1.);
}`;
const DOT_FS = `#version 300 es
precision highp float; in vec2 vP; in float vA; in float vR; in float vL; out vec4 o;
void main() {
  float k = vL > .01 ? clamp(vP.x / vL, 0., 1.) : 0.; float r = vR * (1. - k * .75);
  float a = vA * (1. - smoothstep(r - .7, r + .7, length(vP - vec2(k * vL, 0.)))); o = vec4(vec3(a), a);
}`;

/* A program is only asked how it went once it has finished, so that it never holds up the page while it compiles. */
function program(gl, vs, fs) {
  const p = gl.createProgram();
  const parts = [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs]
  ].map(([type, src]) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
    return s;
  });
  gl.linkProgram(p);
  return { p, parts, at: {} };
}

function finish(gl, prog) {
  const { p, parts, at } = prog;
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(parts.map((s) => gl.getShaderInfoLog(s)).join('') || gl.getProgramInfoLog(p));
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const u = gl.getActiveUniform(p, i).name.replace('[0]', '');
    at[u] = gl.getUniformLocation(p, u);
  }
  return prog;
}

/* The canvas and its programs, started as soon as there is a canvas, while the heroes are still on their way. Where the browser
   can compile beside the page, it is asked now and then whether it has finished; elsewhere it is simply asked to finish. */
export function prepare(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'low-power' });
  if (!gl) return Promise.reject(new Error('no webgl2'));
  const later = gl.getExtension('KHR_parallel_shader_compile');
  const progs = [
    [SEA_VS, SEA_FS],
    [HERO_VS, HERO_FS],
    [DOT_VS, DOT_FS]
  ].map(([vs, fs]) => program(gl, vs, fs));
  return new Promise((done, wrong) => {
    const check = () => {
      if (gl.isContextLost()) return wrong(new Error('webgl lost'));
      if (later && !progs.every(({ p }) => gl.getProgramParameter(p, later.COMPLETION_STATUS_KHR))) return setTimeout(check, 8);
      try {
        done({ gl, progs: progs.map((prog) => finish(gl, prog)) });
      } catch (e) {
        wrong(e);
      }
    };
    check();
  });
}

const SUN = (() => {
  const v = [-0.42, 0.78, -0.62];
  const l = Math.hypot(...v);
  return v.map((x) => x / l);
})();

/* A square view from the sun, `r` metres each way about a point. */
function light(sun, c, r) {
  const f = sun.map((x) => -x);
  const rt = [f[2], 0, -f[0]];
  const l = Math.hypot(...rt);
  rt[0] /= l;
  rt[2] /= l;
  const up = [f[1] * rt[2] - f[2] * rt[1], f[2] * rt[0] - f[0] * rt[2], f[0] * rt[1] - f[1] * rt[0]];
  const m = new Float32Array(16);
  [rt, up, f].forEach((v, i) => {
    const s = 1 / (i === 2 ? r * 1.6 : r);
    m[i] = v[0] * s;
    m[4 + i] = v[1] * s;
    m[8 + i] = v[2] * s;
    m[12 + i] = -(v[0] * c[0] + v[1] * c[1] + v[2] * c[2]) * s;
  });
  m[15] = 1;
  return m;
}

export class Painter {
  /* ready: what prepare() gave. wave: the heights along the water, which the stage goes on changing. colours: the sky's and the
     sea's, as the page has them. */
  constructor(ready, rigs, sheet, wave, colours) {
    this.colours = colours;
    const { gl } = ready;
    this.gl = gl;
    this.dotData = new Float32Array(DOT * 160);
    this.rings = new Float32Array(4 * RINGS);
    [this.pSea, this.pHero, this.pDot] = ready.progs;
    const buffer = (data, loc, n, type, norm, use) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, use || gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      if (norm === 'int') gl.vertexAttribIPointer(loc, n, type, 0, 0);
      else gl.vertexAttribPointer(loc, n, type, !!norm, 0, 0);
      return b;
    };
    this.mesh = {};
    for (const who of BOTH) {
      const r = rigs[who];
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const pos = buffer(r.pos, 0, 3, gl.FLOAT, false, gl.DYNAMIC_DRAW);
      buffer(r.nrm, 1, 4, gl.BYTE, true);
      buffer(r.uv, 2, 2, gl.FLOAT, false);
      buffer(r.bone, 3, 4, gl.UNSIGNED_BYTE, 'int');
      buffer(r.weight, 4, 4, gl.UNSIGNED_BYTE, true);
      const e = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, e);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, r.idx, gl.STATIC_DRAW);
      this.mesh[who] = { vao, pos, n: r.idx.length };
    }
    this.dotVao = gl.createVertexArray();
    gl.bindVertexArray(this.dotVao);
    this.dotBuf = buffer(this.dotData, 0, 4, gl.FLOAT, false, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, DOT * 4, 0);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, DOT * 4, 16);
    gl.vertexAttribDivisor(0, 1);
    gl.vertexAttribDivisor(1, 1);
    this.empty = gl.createVertexArray();
    gl.bindVertexArray(null);
    const tex = (unit, target, make) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(target, t);
      make();
      return t;
    };
    tex(0, gl.TEXTURE_2D, () => {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    });
    tex(1, gl.TEXTURE_2D, () => {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, COLS, 1, 0, gl.RED, gl.FLOAT, wave);
      for (const [k, v] of [
          [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
          [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
          [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
          [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]
        ]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    });
    /* What the sun sees: one view of the two of them together, or one of each while they are apart. */
    this.shade = [2, 3].map((unit) => {
      const t = tex(unit, gl.TEXTURE_2D, () => {
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, SHADE, SHADE);
        for (const [k, v] of [
            [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
            [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
            [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
            [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
            [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE]
          ]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      });
      const into = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, into);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0);
      return { unit, into };
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.frontFace(gl.CW);
    gl.enable(gl.CULL_FACE);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    /* What never changes is said once. */
    for (const { p, at } of [this.pSea, this.pHero]) {
      gl.useProgram(p);
      gl.uniform1i(at.uWave, 1);
      gl.uniform3fv(at.uSky, colours[0]);
      gl.uniform3fv(at.uSea, colours[1]);
    }
    gl.uniform1i(this.pHero.at.uMap, 0);
    gl.uniform3fv(this.pHero.at.uSun, SUN);
  }

  /* One frame, from where everything on the stage is now. */
  draw(stage) {
    const { gl } = this;
    const { W, H, U, dpr, angle } = stage;
    const a = (angle * Math.PI) / 180;
    const water = ({ p, at }) => {
      gl.useProgram(p);
      gl.uniform2f(at.uPivot, stage.mid, stage.line);
      gl.uniform4f(at.uLine, Math.cos(a), Math.sin(a), stage.span, stage.level);
      gl.uniform3f(at.uRes, W, H, dpr);
    };
    gl.activeTexture(gl.TEXTURE1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, COLS, 1, gl.RED, gl.FLOAT, stage.water.out);
    for (const who of BOTH) {
      const act = stage[who].a;
      if (act.dirty) {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.mesh[who].pos);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, act.shaped);
        act.dirty = false;
      }
    }

    /* The shadows first, so that the picture itself is begun once and never set aside. */
    const h = this.pHero;
    water(h);
    gl.uniform3f(h.at.uView, (2 * U) / W, (2 * U) / H, DEPTH);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.viewport(0, 0, SHADE, SHADE);
    gl.uniform1i(h.at.uCast, 1);
    const groups = (stage.riding || stage.pushing || stage.kiko.state === 'hop' ? TOGETHER : APART).map((group, i) => {
      const lead = stage[group[0]].a;
      const pair = group.length > 1;
      const centre = [lead.x, lead.y + (pair ? 0.85 : group[0] === 'kiko' ? 0.8 : 0.2), lead.z];
      const from = { group, centre, sun: light(SUN, centre, pair ? 1.75 : 1.35), shade: this.shade[i] };
      this.aim(stage, from);
      gl.uniform1i(h.at.uShade, this.shade[1 - i].unit); // never the one that is being drawn into
      gl.bindFramebuffer(gl.FRAMEBUFFER, from.shade.into);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      for (const who of group) this.hero(stage, who);
      return from;
    });

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, Math.round(W * dpr), Math.round(H * dpr));
    this.sea(stage, water);
    this.drops(stage, true);
    gl.useProgram(h.p);
    gl.uniform1i(h.at.uCast, 0);
    for (const from of groups) {
      this.aim(stage, from);
      gl.uniform1i(h.at.uShade, from.shade.unit);
      for (const who of from.group) this.hero(stage, who);
    }
    this.drops(stage, false);
  }

  /* Where the eye and the sun are, for whoever is drawn next. */
  aim({ H, U, line }, { centre, sun }) {
    const { at } = this.pHero;
    this.gl.uniformMatrix4fv(at.uLight, false, sun);
    this.gl.uniform4f(at.uTilt, centre[0], (H / 2 - line) / U, 0, ABOVE);
  }

  /* The sky and the sea. Once the line lies level they are two flat colours, and only the strip where the waves and the rings are
     is worked out dot by dot. */
  sea(stage, water) {
    const { gl } = this;
    const { H, dpr, line } = stage;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    /* All of the canvas, even the part that isn't used when fewer dots are drawn: a little of it shows at the edges. */
    gl.clearColor(...this.colours[0], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.rings.fill(0);
    let deep = 7; // the white on a steep wave is up to 5 pixels thick
    stage.rings.forEach((r, i) => {
      if (i >= RINGS) return;
      this.rings.set([r.x, r.wide, r.strong, r.thick], i * 4);
      deep = Math.max(deep, r.wide * 0.3 + 2);
    });
    if (stage.level === 1) {
      let high = -Infinity;
      let low = Infinity;
      for (const y of stage.water.out) {
        if (y > high) high = y;
        if (y < low) low = y;
      }
      /* Counted up from the foot of the canvas, as the graphics card does. */
      const all = Math.round(H * dpr);
      const top = clamp(Math.ceil((H - line + high + 2) * dpr), 0, all);
      const foot = clamp(Math.floor((H - line + low - deep) * dpr), 0, all);
      const wide = Math.round(stage.W * dpr);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, 0, wide + 2, Math.max(foot, Math.round((H - line) * dpr)));
      gl.clearColor(...this.colours[1], 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.scissor(0, foot, wide, top - foot);
    }
    water(this.pSea);
    gl.uniform4fv(this.pSea.at.uRing, this.rings);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
  }

  /* Drops and bubbles: half of them behind the two of them, and half in front. */
  drops({ dots, W, H, dpr }, back) {
    const { gl } = this;
    const some = dots.filter((d) => d.back === back);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    if (some.length) {
      some.forEach((d, i) => {
        const tail = d.kind === 'drop' ? -0.022 : 0;
        this.dotData.set([d.x, d.y, d.r * Math.min(1, d.left * 6), d.kind === 'drop' ? 1 : 0.85, d.vx * tail, d.vy * tail], i * DOT);
      });
      gl.enable(gl.BLEND);
      gl.useProgram(this.pDot.p);
      gl.uniform3f(this.pDot.at.uRes, W, H, dpr);
      gl.bindVertexArray(this.dotVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dotBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.dotData, 0, some.length * DOT);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, some.length);
      gl.disable(gl.BLEND);
    }
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }

  hero(stage, who) {
    const { gl } = this;
    const m = this.mesh[who];
    gl.uniform4fv(this.pHero.at.uPal, stage[who].a.palette);
    gl.uniform2f(this.pHero.at.uFoam, stage.clock, stage.U);
    gl.uniform1f(this.pHero.at.uSheet, who === 'kiko' ? 1 : 0);
    gl.bindVertexArray(m.vao);
    gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0);
  }
}
