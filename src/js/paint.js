/* Draws the first screen with WebGL2, and nothing but the browser: the sky and the sea, the two heroes, drops, bubbles and rings. */

import { COLS } from './water.js';

const DEPTH = 9; // metres from the eye to the stage: long, so nothing bends at the edges
const ABOVE = 0.16; // how far the eye looks down on them, in radians
const RINGS = 6; // the most rings on the water at once
const DOT = 6; // numbers for each drop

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
uniform sampler2D uMap; uniform sampler2DShadow uShade; uniform vec3 uRes; uniform vec3 uSky; uniform vec3 uSea; uniform vec3 uSun; uniform bool uCast; uniform vec4 uWet; ${WATER}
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
  float d = dot(n, uSun);
  float key = smoothstep(-.12, .92, d) * mix(1., shade(n), step(-.2, d));
  float up = n.y * .5 + .5;
  vec3 fill = mix(mix(vec3(.3, .62, .7), uSea * .9 + .1, .35), mix(vec3(1.), uSky * uSky + .12, .35), up) * .56;
  vec3 c = base * (fill + key * vec3(.92, .87, .8));
  float rim = pow(1. - max(-n.z, 0.), 3.2);
  c += base * rim * mix(uSea * .5, vec3(1., .92, .7), up) * .34;
  /* Water on them shines. uWet is how wet they are, the time, and how many pixels a metre is. */
  c += vec3(1., .98, .92) * pow(max(dot(n, normalize(uSun + vec3(0., 0., -1.))), 0.), 42.) * uWet.x * step(-.2, d);
  c = pow(clamp(c, 0., 1.), vec3(1. / 2.2));
  vec2 p = vec2(gl_FragCoord.x, uRes.y * uRes.z - gl_FragCoord.y) / uRes.z;
  /* The sea comes towards the reader, so it meets the near side of them lower on the page, and the line goes round them. */
  float slope; float b = below(p, slope) - vNear * uWet.z * ${ABOVE} * uLine.w;
  float wet = smoothstep(0., .8, b) * uLine.w;
  if (wet > 0.) c += net(vec2(p.x, b * 1.6) / uWet.z * 4.2, uWet.y * .9) * wet * (n.y * .5 + .5) * .3;
  c = mix(c, uSea, wet * mix(.36, .74, smoothstep(0., uWet.z * 1.3, b)));
  float line = uWet.z * .0075 + .5;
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

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs]
    ]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
  }
  gl.linkProgram(p);
  const at = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const u = gl.getActiveUniform(p, i).name.replace('[0]', '');
    at[u] = gl.getUniformLocation(p, u);
  }
  return { p, at };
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
  /* wave: the heights along the water, which the stage goes on changing. colours: the sky's and the sea's, as the page has them. */
  constructor(canvas, rigs, sheet, wave, colours) {
    this.colours = colours;
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('no webgl2');
    this.gl = gl;
    this.dotData = new Float32Array(DOT * 160);
    this.rings = new Float32Array(4 * RINGS);
    this.pSea = program(gl, SEA_VS, SEA_FS);
    this.pHero = program(gl, HERO_VS, HERO_FS);
    this.pDot = program(gl, DOT_VS, DOT_FS);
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
    for (const who of ['koopa', 'kiko']) {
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
    const shade = tex(2, gl.TEXTURE_2D, () => {
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, 1024, 1024);
      for (const [k, v] of [
          [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
          [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
          [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
          [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
          [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE]
        ]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    });
    this.shadeBuf = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadeBuf);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shade, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.frontFace(gl.CW);
    gl.enable(gl.CULL_FACE);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /* One frame, from where everything on the stage is now. */
  draw(stage) {
    const { gl } = this;
    const { W, H, U, dpr, angle } = stage;
    const a = (angle * Math.PI) / 180;
    const water = (p) => {
      gl.uniform2f(p.at.uPivot, stage.mid, stage.line);
      gl.uniform4f(p.at.uLine, Math.cos(a), Math.sin(a), stage.span, stage.level);
      gl.uniform1i(p.at.uWave, 1);
      gl.uniform3f(p.at.uRes, W, H, dpr);
      gl.uniform3fv(p.at.uSky, this.colours[0]);
      gl.uniform3fv(p.at.uSea, this.colours[1]);
    };
    gl.activeTexture(gl.TEXTURE1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, COLS, 1, gl.RED, gl.FLOAT, stage.water.out);
    const cast = stage.riding || stage.kiko.state === 'hop' ? [
      ['koopa', 'kiko']
    ] : [
      ['koopa'],
      ['kiko']
    ];
    for (const who of ['koopa', 'kiko']) {
      const act = stage[who].a;
      if (act.dirty) {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.mesh[who].pos);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, act.shaped);
        act.dirty = false;
      }
    }
    const dotsAcross = Math.round(W * dpr);
    const dotsDown = Math.round(H * dpr);
    gl.viewport(0, 0, dotsAcross, dotsDown);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.pSea.p);
    water(this.pSea);
    this.rings.fill(0);
    stage.rings.forEach((r, i) => i < RINGS && this.rings.set([r.x, r.wide, r.strong, r.thick], i * 4));
    gl.uniform4fv(this.pSea.at.uRing, this.rings);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    this.drops(stage, true);
    const p = this.pHero;
    gl.useProgram(p.p);
    water(p);
    gl.uniform1i(p.at.uMap, 0);
    gl.uniform1i(p.at.uShade, 2);
    gl.uniform3f(p.at.uView, (2 * U) / W, (2 * U) / H, DEPTH);
    const sun = SUN;
    gl.uniform3fv(p.at.uSun, sun);
    for (const group of cast) {
      const lead = stage[group[0]].a;
      const centre = [lead.x, lead.y + (group.length > 1 ? 0.85 : group[0] === 'kiko' ? 0.8 : 0.2), lead.z];
      gl.uniformMatrix4fv(p.at.uLight, false, light(sun, centre, group.length > 1 ? 1.75 : 1.35));
      gl.uniform4f(p.at.uTilt, centre[0], (H / 2 - stage.line) / U, 0, ABOVE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadeBuf);
      gl.viewport(0, 0, 1024, 1024);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniform1i(p.at.uCast, 1);
      gl.activeTexture(gl.TEXTURE2);
      const shade = gl.getParameter(gl.TEXTURE_BINDING_2D);
      gl.bindTexture(gl.TEXTURE_2D, null);
      for (const who of group) this.hero(stage, who);
      gl.bindTexture(gl.TEXTURE_2D, shade);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, dotsAcross, dotsDown);
      gl.uniform1i(p.at.uCast, 0);
      for (const who of group) this.hero(stage, who);
    }
    this.drops(stage, false);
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
    gl.uniform4f(this.pHero.at.uWet, stage[who].wet, stage.clock, stage.U, 0);
    gl.uniform1f(this.pHero.at.uSheet, who === 'kiko' ? 1 : 0);
    gl.bindVertexArray(m.vao);
    gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0);
  }
}
