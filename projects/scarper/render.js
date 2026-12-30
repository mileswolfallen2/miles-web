// A small WebGL 2 renderer. Everything is an instance of a few simple meshes,
// drawn with one sun, soft shadows, fog, a sky and a sea of cloud below.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));
const angleDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);

// ---- 4x4 matrices, stored column by column ----
const Mat = {
  mul(a, b, out = new Float32Array(16)) {
    for (let c = 0; c < 4; c++) {
      const x = b[c * 4], y = b[c * 4 + 1], z = b[c * 4 + 2], w = b[c * 4 + 3];
      for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r] * x + a[4 + r] * y + a[8 + r] * z + a[12 + r] * w;
    }
    return out;
  },
  perspective(fov, aspect, near, far) {
    const f = 1 / Math.tan(fov / 2), d = near - far;
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / d, -1, 0, 0, (2 * far * near) / d, 0]);
  },
  ortho(size, near, far) {
    const d = near - far;
    return new Float32Array([1 / size, 0, 0, 0, 0, 1 / size, 0, 0, 0, 0, 2 / d, 0, 0, 0, (far + near) / d, 1]);
  },
  look(ex, ey, ez, tx, ty, tz, ux = 0, uy = 1, uz = 0) {
    let bx = ex - tx, by = ey - ty, bz = ez - tz, l = Math.hypot(bx, by, bz) || 1;
    bx /= l; by /= l; bz /= l;
    let rx = uy * bz - uz * by, ry = uz * bx - ux * bz, rz = ux * by - uy * bx;
    l = Math.hypot(rx, ry, rz) || 1;
    rx /= l; ry /= l; rz /= l;
    const vx = by * rz - bz * ry, vy = bz * rx - bx * rz, vz = bx * ry - by * rx;
    return new Float32Array([rx, vx, bx, 0, ry, vy, by, 0, rz, vz, bz, 0,
      -(rx * ex + ry * ey + rz * ez), -(vx * ex + vy * ey + vz * ez), -(bx * ex + by * ey + bz * ez), 1]);
  },
  // Move, then turn (yaw, pitch, roll), then scale
  place(x, y, z, pitch = 0, yaw = 0, roll = 0, sx = 1, sy = 1, sz = 1) {
    const cx = Math.cos(pitch), nx = Math.sin(pitch), cy = Math.cos(yaw), ny = Math.sin(yaw), cz = Math.cos(roll), nz = Math.sin(roll);
    return new Float32Array([
      (cy * cz + ny * nx * nz) * sx, cx * nz * sx, (-ny * cz + cy * nx * nz) * sx, 0,
      (-cy * nz + ny * nx * cz) * sy, cx * cz * sy, (ny * nz + cy * nx * cz) * sy, 0,
      ny * cx * sz, -nx * sz, cy * cx * sz, 0,
      x, y, z, 1]);
  },
};

// ---- Meshes, each filling a 1 x 1 x 1 box around the origin ----
const Meshes = (() => {
  const quad = (out, a, b, c, d, n) => { for (const p of [a, b, c, a, c, d]) out.push(...p, ...n); };
  const cube = () => {
    const o = [], h = 0.5;
    quad(o, [h, -h, h], [h, -h, -h], [h, h, -h], [h, h, h], [1, 0, 0]);
    quad(o, [-h, -h, -h], [-h, -h, h], [-h, h, h], [-h, h, -h], [-1, 0, 0]);
    quad(o, [-h, h, h], [h, h, h], [h, h, -h], [-h, h, -h], [0, 1, 0]);
    quad(o, [-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h], [0, -1, 0]);
    quad(o, [-h, -h, h], [h, -h, h], [h, h, h], [-h, h, h], [0, 0, 1]);
    quad(o, [h, -h, -h], [-h, -h, -h], [-h, h, -h], [h, h, -h], [0, 0, -1]);
    return o;
  };
  // Rises towards +x
  const wedge = () => {
    const o = [], h = 0.5, s = Math.SQRT1_2;
    quad(o, [h, -h, h], [h, -h, -h], [h, h, -h], [h, h, h], [1, 0, 0]);
    quad(o, [-h, -h, h], [h, h, h], [h, h, -h], [-h, -h, -h], [-s, s, 0]);
    quad(o, [-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h], [0, -1, 0]);
    o.push(-h, -h, h, 0, 0, 1, h, -h, h, 0, 0, 1, h, h, h, 0, 0, 1);
    o.push(h, -h, -h, 0, 0, -1, -h, -h, -h, 0, 0, -1, h, h, -h, 0, 0, -1);
    return o;
  };
  // Spin a profile of [radius, y, normal radius, normal y] around the y axis
  const lathe = (profile, n) => {
    const o = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2;
      const at = ([r, y, nr, ny], t) => [Math.cos(t) * r, y, Math.sin(t) * r, Math.cos(t) * nr, ny, Math.sin(t) * nr];
      for (let j = 0; j + 1 < profile.length; j++) {
        const p = profile[j], q = profile[j + 1];
        if (p[0] + q[0] === 0) continue;
        o.push(...at(p, a), ...at(q, a), ...at(q, b), ...at(p, a), ...at(q, b), ...at(p, b));
      }
    }
    return o;
  };
  const arc = (from, to, n, r, y0) => Array.from({ length: n + 1 }, (_, i) => {
    const t = lerp(from, to, i / n);
    return [Math.max(0, Math.cos(t) * r), y0 + Math.sin(t) * r, Math.cos(t), Math.sin(t)];
  });
  const H = Math.PI / 2;
  const torus = () => {
    const o = [], n = 40, m = 10, R = 0.44, r = 0.06;
    const at = (i, j) => {
      const a = (i / n) * 2 * Math.PI, b = (j / m) * 2 * Math.PI, c = Math.cos(b), s = Math.sin(b);
      return [Math.cos(a) * (R + r * c), Math.sin(a) * (R + r * c), r * s, Math.cos(a) * c, Math.sin(a) * c, s];
    };
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      o.push(...at(i, j), ...at(i + 1, j), ...at(i + 1, j + 1), ...at(i, j), ...at(i + 1, j + 1), ...at(i, j + 1));
    }
    return o;
  };
  const gem = () => {
    const o = [], ring = [0, 1, 2, 3, 4, 5].map((i) => [Math.cos(i * Math.PI / 3) * 0.5, 0.08, Math.sin(i * Math.PI / 3) * 0.5]);
    for (let i = 0; i < 6; i++) {
      const a = ring[i], b = ring[(i + 1) % 6], t = (i + 0.5) * Math.PI / 3;
      o.push(...b, Math.cos(t) * 0.75, 0.66, Math.sin(t) * 0.75, ...a, Math.cos(t) * 0.75, 0.66, Math.sin(t) * 0.75, 0, 0.5, 0, Math.cos(t) * 0.75, 0.66, Math.sin(t) * 0.75);
      o.push(...a, Math.cos(t) * 0.8, -0.6, Math.sin(t) * 0.8, ...b, Math.cos(t) * 0.8, -0.6, Math.sin(t) * 0.8, 0, -0.5, 0, Math.cos(t) * 0.8, -0.6, Math.sin(t) * 0.8);
    }
    return o;
  };
  return {
    cube: cube(), wedge: wedge(), gem: gem(), torus: torus(),
    sphere: lathe(arc(-H, H, 14, 0.5, 0), 24),
    capsule: lathe([...arc(-H, 0, 6, 0.25, -0.25), ...arc(0, H, 6, 0.25, 0.25)], 16),
    cone: lathe([[0, -0.5, 0, -1], [0.5, -0.5, 0, -1], [0.5, -0.5, 0.9, 0.44], [0, 0.5, 0.9, 0.44]], 16),
    cylinder: lathe([[0, -0.5, 0, -1], [0.5, -0.5, 0, -1], [0.5, -0.5, 1, 0], [0.5, 0.5, 1, 0], [0.5, 0.5, 0, 1], [0, 0.5, 0, 1]], 28),
  };
})();

// Surface looks, chosen per instance
const PLAIN = 0, STONE = 1, METAL = 2, DANGER = 3, CHEVRON = 4, SPRING = 5, CRACKED = 6, DISC = 7, BEAM = 8;

const SKY_GLSL = `
uniform vec3 uTop, uHorizon, uGlow, uSunDir;
uniform float uStars;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
vec3 sky(vec3 d) {
  vec3 c = mix(uHorizon, uTop, pow(clamp(d.y * 1.5 + 0.01, 0.0, 1.0), 0.5));
  float s = max(dot(d, uSunDir), 0.0);
  return c + uGlow * (pow(s, 6.0) * 0.28 + pow(s, 60.0) * 0.35);
}`;

const SCENE_VERT = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in mat4 iModel;
layout(location=6) in vec3 iSize;
layout(location=7) in vec3 iColour;
layout(location=8) in vec3 iTopColour;
layout(location=9) in vec4 iLook;
uniform mat4 uView, uSunView;
out vec3 vWorld, vNormal, vFace, vLocal, vShadow;
flat out vec3 vSize, vColour, vTopColour;
flat out vec4 vLook;
void main() {
  vec4 world = iModel * vec4(aPos, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(iModel) * (aNormal / (iSize * iSize)));
  vFace = aNormal; vLocal = aPos * iSize; vSize = iSize;
  vColour = iColour; vTopColour = iTopColour; vLook = iLook;
  vShadow = (uSunView * vec4(world.xyz + vNormal * 0.09, 1.0)).xyz * 0.5 + 0.5;
  gl_Position = uView * world;
}`;

const SCENE_FRAG = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vWorld, vNormal, vFace, vLocal, vShadow;
flat in vec3 vSize, vColour, vTopColour;
flat in vec4 vLook; // glow, pattern, alpha, extra
uniform vec3 uEye, uSun, uSkyLight, uGroundLight, uCloud;
uniform float uFog, uCloudY, uTime, uTexel;
uniform sampler2DShadow uShadow;
out vec4 result;
${SKY_GLSL}
float sunlight() {
  vec3 p = vShadow;
  if (p.x < 0.01 || p.x > 0.99 || p.y < 0.01 || p.y > 0.99 || p.z > 1.0) return 1.0;
  float s = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++)
    s += texture(uShadow, vec3(p.xy + vec2(x, y) * uTexel, p.z - 0.0009));
  vec2 edge = smoothstep(0.42, 0.49, abs(p.xy - 0.5));
  return mix(s / 9.0, 1.0, max(edge.x, edge.y));
}
void main() {
  int pat = int(vLook.y + 0.5);
  float glow = vLook.x, alpha = vLook.z;
  vec3 base = vColour;
  vec3 side = abs(vFace);
  bool top = vFace.y > 0.5;
  bool wedge = vLook.w > 0.5 && pat == ${STONE};
  vec2 uv, half2;
  if (side.y > 0.5) { uv = vLocal.xz; half2 = vSize.xz * 0.5; }
  else if (side.x > 0.5) { uv = vLocal.zy; half2 = vSize.zy * 0.5; }
  else { uv = vLocal.xy; half2 = vSize.xy * 0.5; }
  float edge = min(half2.x - abs(uv.x), half2.y - abs(uv.y));

  if (pat == ${STONE} || pat == ${CRACKED} || pat == ${METAL}) {
    bool still = pat == ${STONE};
    vec3 q = still ? vWorld : vLocal + 40.0;
    float grain = noise(q.xz * 0.4 + q.y * 0.3);
    if (top) {
      vec2 tile = floor(q.xz / 2.0 + 0.001);
      base = vTopColour * (0.95 + 0.09 * grain) * (mod(tile.x + tile.y, 2.0) > 0.5 ? 1.035 : 0.965);
    } else if (side.y < 0.5) {
      float surface = wedge ? (vLocal.x / vSize.x) * vSize.y : half2.y;
      float depth = surface - vLocal.y;
      float along = side.x > 0.5 ? q.z : q.x;
      float layer = q.y * 0.75 + 0.35 * sin(along * 0.35) + 0.15 * sin(along * 1.1);
      base *= 0.9 + 0.16 * hash(vec2(floor(layer), 3.0));
      base *= 1.0 - 0.10 * smoothstep(0.1, 0.0, abs(fract(layer) - 0.5) * 0.9);
      float lip = still ? 0.26 + 0.09 * sin(along * 1.9) + 0.05 * sin(along * 4.7 + 1.0) : 0.16;
      float below = smoothstep(lip - 0.02, lip + 0.02, depth);
      base = mix(vTopColour * 0.86, base * (1.0 - 0.28 * smoothstep(lip + 0.4, lip, depth)), below);
      base *= 1.0 - 0.18 * smoothstep(1.0, 14.0, depth);
    }
    if (pat == ${CRACKED}) {
      vec2 c = uv * 1.6 + 0.6 * vec2(noise(uv * 2.0), noise(uv * 2.0 + 9.0));
      vec2 g = abs(fract(c) - 0.5);
      base *= 1.0 - 0.4 * smoothstep(0.43, 0.48, max(g.x, g.y));
    }
    if (pat == ${METAL} && top) base *= 1.0 - 0.22 * step(edge, 0.42) * step(0.3, edge);
    if (!wedge || side.y > 0.5 || side.x > 0.5) base *= 1.0 + 0.2 * (1.0 - smoothstep(0.04, 0.09, edge));
  } else if (pat == ${DANGER}) {
    float stripe = fract((uv.x + uv.y) * 0.7);
    base = mix(base, vTopColour, step(0.5, stripe));
  } else if (pat == ${CHEVRON}) {
    if (top) {
      float s = fract(vLocal.x * 0.5 + abs(vLocal.z) * 0.45 - uTime * 2.2);
      float on = step(0.55, s) * step(0.3, edge);
      base = mix(vTopColour, vColour, on); glow *= on;
    } else base = vTopColour;
  } else if (pat == ${SPRING}) {
    if (top) {
      float r = max(abs(uv.x) / half2.x, abs(uv.y) / half2.y);
      float on = step(0.5, fract(r * 2.5 - uTime * 0.9)) * step(r, 0.92);
      base = mix(vTopColour, vColour, on); glow *= 0.4 + 0.6 * on;
    }
  } else if (pat == ${DISC}) {
    float r = length(uv / half2);
    float ring = vLook.w > 0.0 ? smoothstep(vLook.w - 0.02, vLook.w + 0.03, r) : 1.0;
    alpha *= smoothstep(1.0, 0.86, r) * ring;
    if (alpha < 0.01) discard;
  } else if (pat == ${BEAM}) {
    float up = vLocal.y / vSize.y + 0.5;
    alpha *= pow(1.0 - up, 1.6) * (0.8 + 0.2 * sin(up * 30.0 - uTime * 4.0));
  }

  vec3 lin = pow(max(base, 0.0), vec3(2.2));
  vec3 lit = lin;
  if (pat != ${DISC} && pat != ${BEAM}) {
    float facing = max(dot(vNormal, uSunDir), 0.0);
    vec3 fill = mix(uGroundLight, uSkyLight, vNormal.y * 0.5 + 0.5);
    lit = lin * (fill + uSun * facing * (facing > 0.0 ? sunlight() : 0.0)) + lin * glow;
  }
  vec3 ray = vWorld - uEye;
  float dist = length(ray);
  ray /= dist;
  vec3 haze = sky(normalize(vec3(ray.x, max(ray.y, 0.02), ray.z)));
  float fog = 1.0 - exp(-pow(dist * uFog, 1.6));
  float sink = smoothstep(uCloudY + 13.0, uCloudY + 0.5, vWorld.y) * 0.92;
  vec3 c = pow(lit, vec3(1.0 / 2.2));
  c = mix(c, uCloud, sink);
  result = vec4(mix(c, haze, fog), alpha);
}`;

const SHADOW_VERT = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=2) in mat4 iModel;
uniform mat4 uView;
void main() { gl_Position = uView * iModel * vec4(aPos, 1.0); }`;
const SHADOW_FRAG = `#version 300 es
precision mediump float; void main() {}`;

const SKY_VERT = `#version 300 es
uniform mat4 uInverse; out vec3 vRay;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0;
  vec4 far = uInverse * vec4(p, 1.0, 1.0);
  vRay = far.xyz / far.w; gl_Position = vec4(p, 1.0, 1.0);
}`;
// The sky, and the cloud sea where the ray points down far enough to reach it
const SKY_FRAG = `#version 300 es
precision highp float;
in vec3 vRay; uniform vec3 uEye, uCloud, uCloudDark; uniform float uTime, uCloudY; out vec4 result;
${SKY_GLSL}
float puffs(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; }
  return v;
}
void main() {
  vec3 d = normalize(vRay - uEye);
  vec3 c = sky(d);
  float s = max(dot(d, uSunDir), 0.0);
  c = mix(c, vec3(1.0) * 0.5 + uGlow * 0.5, smoothstep(0.9985, 0.9989, s) * step(0.0, d.y));
  if (uStars > 0.0 && d.y > 0.0) {
    vec2 g = vec2(atan(d.z, d.x) * 60.0, asin(d.y) * 60.0);
    vec2 cell = floor(g);
    float h = hash(cell);
    float r = length(fract(g) - 0.5 - 0.3 * (vec2(hash(cell + 3.0), hash(cell + 7.0)) - 0.5));
    c += uStars * step(0.93, h) * smoothstep(0.13, 0.02, r) * smoothstep(0.02, 0.25, d.y) * (0.6 + 0.4 * sin(uTime * 2.0 + h * 300.0));
  }
  float drop = uEye.y - uCloudY;
  if (d.y < 0.0 && drop > 0.0) {
    float t = drop / -d.y;
    vec2 p = uEye.xz + d.xz * t;
    float n = puffs(p * 0.045 + uTime * 0.035) * 0.65 + puffs(p * 0.013 - uTime * 0.012) * 0.55;
    vec3 cloud = mix(uCloudDark, uCloud, smoothstep(0.35, 0.75, n));
    c = mix(cloud, sky(normalize(vec3(d.x, 0.02, d.z))), 1.0 - exp(-pow(t * 0.0055, 1.5)));
  }
  result = vec4(c, 1.0);
}`;

const STRIDE = 29;

class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = (this.gl = canvas.getContext("webgl2", { alpha: false, antialias: true, powerPreference: "high-performance" }));
    if (!gl) throw new Error("WebGL 2 is not available");
    this.scale = 1;
    this.scene = this.program(SCENE_VERT, SCENE_FRAG);
    this.shade = this.program(SHADOW_VERT, SHADOW_FRAG);
    this.sky = this.program(SKY_VERT, SKY_FRAG);
    this.empty = gl.createVertexArray();
    this.batches = {};
    for (const name in Meshes) for (const layer of ["solid", "clear"]) this.batches[name + layer] = this.batch(Meshes[name]);
    this.shadowSize = 2048;
    this.shadowMap = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowMap);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, this.shadowSize, this.shadowSize);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.shadowBuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowBuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowMap, 0);
    gl.drawBuffers([gl.NONE]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  program(vert, frag) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const at = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const { name } = gl.getActiveUniform(p, i);
      at[name] = gl.getUniformLocation(p, name);
    }
    return { p, at };
  }
  batch(mesh) {
    const gl = this.gl, vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh), gl.STATIC_DRAW);
    for (const i of [0, 1]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, i * 12);
    }
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    let offset = 0;
    [4, 4, 4, 4, 3, 3, 3, 4].forEach((n, i) => {
      gl.enableVertexAttribArray(i + 2);
      gl.vertexAttribPointer(i + 2, n, gl.FLOAT, false, STRIDE * 4, offset * 4);
      gl.vertexAttribDivisor(i + 2, 1);
      offset += n;
    });
    gl.bindVertexArray(null);
    return { vao, buffer, verts: mesh.length / 6, data: new Float32Array(STRIDE * 64), n: 0, room: 0 };
  }

  begin() {
    for (const k in this.batches) this.batches[k].n = 0;
  }
  // Queue one mesh. m is its matrix; sx, sy, sz are the lengths of the matrix columns.
  add(mesh, m, sx, sy, sz, colour, { top = colour, glow = 0, look = PLAIN, alpha = 1, extra = 0, clear = alpha < 1 } = {}) {
    const b = this.batches[mesh + (clear ? "clear" : "solid")];
    if ((b.n + 1) * STRIDE > b.data.length) {
      const bigger = new Float32Array(b.data.length * 2);
      bigger.set(b.data);
      b.data = bigger;
    }
    const d = b.data;
    let o = b.n++ * STRIDE;
    d.set(m, o);
    o += 16;
    d[o] = sx; d[o + 1] = sy; d[o + 2] = sz;
    d[o + 3] = colour[0]; d[o + 4] = colour[1]; d[o + 5] = colour[2];
    d[o + 6] = top[0]; d[o + 7] = top[1]; d[o + 8] = top[2];
    d[o + 9] = glow; d[o + 10] = look; d[o + 11] = alpha; d[o + 12] = extra;
  }
  box(x, y, z, w, h, d, colour, opts) {
    const m = boxMatrix;
    m[0] = w; m[5] = h; m[10] = d; m[12] = x; m[13] = y; m[14] = z;
    this.add("cube", m, w, h, d, colour, opts);
  }

  resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2) * this.scale;
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr)), h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  // camera: { eye, target, fov, roll }; focus is where shadows matter most
  draw(theme, camera, focus, time) {
    const gl = this.gl;
    this.resize();
    const [ex, ey, ez] = camera.eye, [tx, ty, tz] = camera.target;
    const roll = camera.roll || 0;
    const fx = tx - ex, fz = tz - ez, fl = Math.hypot(fx, fz) || 1;
    const view = Mat.look(ex, ey, ez, tx, ty, tz, (-fz / fl) * Math.sin(roll), Math.cos(roll), (fx / fl) * Math.sin(roll));
    const project = Mat.perspective(camera.fov, this.canvas.width / this.canvas.height, 0.1, 900);
    const vp = Mat.mul(project, view);
    this.viewProjection = vp;

    for (const k in this.batches) {
      const b = this.batches[k];
      if (!b.n) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, b.buffer);
      if (b.data.length > b.room) {
        gl.bufferData(gl.ARRAY_BUFFER, b.data.byteLength, gl.DYNAMIC_DRAW);
        b.room = b.data.length;
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, b.data, 0, b.n * STRIDE);
    }

    // Shadows: look from the sun, snapped to whole texels so edges don't shimmer
    const [lx, ly, lz] = theme.sunDir, reach = 46;
    let sunView = Mat.look(lx * 150, ly * 150, lz * 150, 0, 0, 0);
    const step = (reach * 2) / this.shadowSize;
    const snap = (row) => Math.round((sunView[row] * focus[0] + sunView[4 + row] * focus[1] + sunView[8 + row] * focus[2]) / step) * step;
    const sx = snap(0), sy = snap(1), sz = sunView[2] * focus[0] + sunView[6] * focus[1] + sunView[10] * focus[2];
    sunView[12] = -sx; sunView[13] = -sy; sunView[14] = -sz - 150;
    sunView = Mat.mul(Mat.ortho(reach, 20, 280), sunView);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowBuffer);
    gl.viewport(0, 0, this.shadowSize, this.shadowSize);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.shade.p);
    gl.uniformMatrix4fv(this.shade.at.uView, false, sunView);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 2);
    this.drawLayer("solid");
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    const shared = (at) => {
      gl.uniform3fv(at.uTop, theme.skyTop); gl.uniform3fv(at.uHorizon, theme.horizon);
      gl.uniform3fv(at.uGlow, theme.glow); gl.uniform3fv(at.uSunDir, theme.sunDir);
      gl.uniform3fv(at.uEye, camera.eye); gl.uniform3fv(at.uCloud, theme.cloud);
      gl.uniform1f(at.uTime, time); gl.uniform1f(at.uCloudY, CLOUD_Y); gl.uniform1f(at.uStars || null, theme.stars);
    };
    gl.useProgram(this.sky.p);
    gl.disable(gl.DEPTH_TEST);
    shared(this.sky.at);
    gl.uniform3fv(this.sky.at.uCloudDark, theme.cloudDark);
    gl.uniformMatrix4fv(this.sky.at.uInverse, false, invert(vp));
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);

    const { p, at } = this.scene;
    gl.useProgram(p);
    shared(at);
    gl.uniformMatrix4fv(at.uView, false, vp);
    gl.uniformMatrix4fv(at.uSunView, false, sunView);
    gl.uniform3fv(at.uSun, theme.sun); gl.uniform3fv(at.uSkyLight, theme.skyLight); gl.uniform3fv(at.uGroundLight, theme.groundLight);
    gl.uniform1f(at.uFog, theme.fog); gl.uniform1f(at.uTexel, 1.1 / this.shadowSize);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowMap);
    gl.uniform1i(at.uShadow, 0);
    this.drawLayer("solid");
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    this.drawLayer("clear");
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }
  drawLayer(layer) {
    for (const name in Meshes) {
      const b = this.batches[name + layer];
      if (!b.n) continue;
      this.gl.bindVertexArray(b.vao);
      this.gl.drawArraysInstanced(this.gl.TRIANGLES, 0, b.verts, b.n);
    }
  }
  // The direction from the camera through a point on screen
  ray(px, py, camera) {
    const inv = invert(this.viewProjection);
    const x = (px / this.canvas.clientWidth) * 2 - 1, y = 1 - (py / this.canvas.clientHeight) * 2;
    const w = inv[3] * x + inv[7] * y + inv[11] + inv[15];
    const d = [0, 1, 2].map((r) => (inv[r] * x + inv[4 + r] * y + inv[8 + r] + inv[12 + r]) / w - camera.eye[r]);
    const l = Math.hypot(...d);
    return d.map((v) => v / l);
  }
}
const boxMatrix = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function invert(m) {
  const a = Array.from(m), out = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (let i = 0; i < 4; i++) {
    let p = i;
    for (let r = i + 1; r < 4; r++) if (Math.abs(a[i * 4 + r]) > Math.abs(a[i * 4 + p])) p = r;
    for (let c = 0; c < 4; c++) {
      [a[c * 4 + i], a[c * 4 + p]] = [a[c * 4 + p], a[c * 4 + i]];
      [out[c * 4 + i], out[c * 4 + p]] = [out[c * 4 + p], out[c * 4 + i]];
    }
    const d = 1 / a[i * 4 + i];
    for (let c = 0; c < 4; c++) { a[c * 4 + i] *= d; out[c * 4 + i] *= d; }
    for (let r = 0; r < 4; r++) if (r !== i) {
      const f = a[i * 4 + r];
      for (let c = 0; c < 4; c++) { a[c * 4 + r] -= f * a[c * 4 + i]; out[c * 4 + r] -= f * out[c * 4 + i]; }
    }
  }
  return new Float32Array(out);
}
