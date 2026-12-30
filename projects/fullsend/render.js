// A small WebGL renderer: flat-shaded triangles, one sun with shadows, fog.

// ---- 4x4 matrices, stored column by column ----
function matMul(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    }
  }
  return out;
}
function matPerspective(fov, aspect, near, far) {
  const f = 1 / Math.tan(fov / 2);
  const d = near - far;
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / d, -1, 0, 0, (2 * far * near) / d, 0]);
}
function matBox(size, depth) {
  return new Float32Array([1 / size, 0, 0, 0, 0, 1 / size, 0, 0, 0, 0, -1 / depth, 0, 0, 0, 0, 1]);
}
function matLook(eye, target, up) {
  const back = norm(sub(eye, target));
  const right = norm(cross(up, back));
  const top = cross(back, right);
  return new Float32Array([
    right[0], top[0], back[0], 0,
    right[1], top[1], back[1], 0,
    right[2], top[2], back[2], 0,
    -dot(right, eye), -dot(top, eye), -dot(back, eye), 1,
  ]);
}
// Where something is and which way it faces
function matPlace(p, { right, up, back }) {
  return new Float32Array([...right, 0, ...up, 0, ...back, 0, ...p, 1]);
}

const VERTEX = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 colour;
uniform mat4 camera, model, sunView;
out vec3 vWorld, vNormal, vColour, vShadow;
void main() {
  vec4 world = model * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = mat3(model) * normal;
  vColour = colour;
  // Nudge off the surface so it doesn't shade itself
  vShadow = (sunView * vec4(world.xyz + normalize(vNormal) * 0.12, 1.0)).xyz * 0.5 + 0.5;
  gl_Position = camera * world;
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vWorld, vNormal, vColour, vShadow;
uniform vec3 eye, sun, light, shade, fogColour;
uniform float fog, alpha, texel;
uniform sampler2DShadow shadowMap;
out vec4 result;
float lit() {
  vec2 edge = abs(vShadow.xy - 0.5);
  if (max(edge.x, edge.y) > 0.49 || vShadow.z > 1.0) return 1.0;
  float sum = 0.0;
  for (int x = -1; x <= 1; x++)
    for (int y = -1; y <= 1; y++)
      sum += texture(shadowMap, vec3(vShadow.xy + vec2(x, y) * texel, vShadow.z - 0.0006));
  float fade = smoothstep(0.40, 0.49, max(edge.x, edge.y));
  return mix(sum / 9.0, 1.0, fade);
}
void main() {
  vec3 n = normalize(vNormal);
  vec3 base = pow(vColour, vec3(2.2));
  float facing = max(dot(n, sun), 0.0);
  vec3 bright = light * facing * (facing > 0.0 ? lit() : 0.0);
  vec3 soft = shade * (0.72 + 0.28 * n.y);
  vec3 colour = base * (soft * 0.85 + bright * 0.76);
  colour = pow(colour, vec3(1.0 / 2.2));
  float away = distance(vWorld, eye);
  colour = mix(fogColour, colour, exp(-away * fog));
  result = vec4(colour, alpha);
}`;

const SKY_VERTEX = `#version 300 es
out vec2 spot;
void main() {
  spot = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(spot, 1.0, 1.0);
}`;

const SKY_FRAGMENT = `#version 300 es
precision highp float;
in vec2 spot;
uniform vec3 right, up, ahead, sun, sky, horizon;
uniform vec2 spread;
out vec4 result;
void main() {
  vec3 dir = normalize(ahead + right * spot.x * spread.x + up * spot.y * spread.y);
  vec3 colour = mix(horizon, sky, smoothstep(0.0, 0.62, dir.y));
  colour = mix(colour, vec3(1.0, 0.98, 0.9), smoothstep(0.9988, 0.9992, dot(dir, sun)));
  result = vec4(colour, 1.0);
}`;

const FLOATS = 9;            // numbers per corner in a mesh
const SHADOW_SIZE = 2048;
const NOWHERE = matPlace([0, 0, 0], { right: [1, 0, 0], up: [0, 1, 0], back: [0, 0, 1] });

class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = (this.gl = canvas.getContext("webgl2", { antialias: true, alpha: false }));
    if (!gl) throw new Error("no-webgl");
    this.main = this.program(VERTEX, FRAGMENT);
    this.sky = this.program(SKY_VERTEX, SKY_FRAGMENT);
    this.empty = gl.createVertexArray();

    this.shadow = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadow);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.shadowTarget = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadow, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  program(vertex, fragment) {
    const gl = this.gl;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    const at = {};
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const { name } = gl.getActiveUniform(program, i);
      at[name] = gl.getUniformLocation(program, name);
    }
    return { program, at };
  }

  // Send a mesh to the graphics card. Pass `old` to reuse its memory.
  upload(array, old = null) {
    const gl = this.gl;
    const shape = old || { vao: gl.createVertexArray(), buffer: gl.createBuffer() };
    gl.bindVertexArray(shape.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, shape.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, array, old ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, FLOATS * 4, i * 12);
    }
    shape.count = array.length / FLOATS;
    return shape;
  }

  resize() {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(this.canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(this.canvas.clientHeight * ratio));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    return width / height;
  }

  // view: { eye, target, up, fov }, focus: what the shadows centre on
  // things: [{ shape, place, alpha, shadow }]
  draw({ view, theme, things, focus, reach, fog = 0.0016 }) {
    const gl = this.gl;
    const aspect = this.resize();
    const sun = norm(theme.sun);

    // Snap the shadow camera to whole pixels so edges don't crawl.
    let sunView = matLook(sun, [0, 0, 0], [0, 1, 0]);
    const snap = (reach * 2) / SHADOW_SIZE;
    for (let i = 0; i < 3; i++) {
      const at = sunView[i] * focus[0] + sunView[4 + i] * focus[1] + sunView[8 + i] * focus[2] + sunView[12 + i];
      sunView[12 + i] -= Math.round(at / snap) * snap;
    }
    sunView = matMul(matBox(reach, reach + 160), sunView);

    const { at, program } = this.main;
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.uniformMatrix4fv(at.sunView, false, sunView);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(at.shadowMap, 0);

    // First pass: what can the sun see?
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
    gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(at.camera, false, sunView);
    for (const thing of things) if (thing.shadow !== false) this.drawThing(thing);

    // Second pass: the real picture
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, this.shadow);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    const ahead = norm(sub(view.target, view.eye));
    const right = norm(cross(ahead, view.up));
    const up = cross(right, ahead);
    const tall = Math.tan(view.fov / 2);
    const sky = this.sky;
    gl.useProgram(sky.program);
    gl.depthMask(false);
    gl.disable(gl.DEPTH_TEST);
    gl.uniform3fv(sky.at.right, right);
    gl.uniform3fv(sky.at.up, up);
    gl.uniform3fv(sky.at.ahead, ahead);
    gl.uniform3fv(sky.at.sun, sun);
    gl.uniform3fv(sky.at.sky, rgb(theme.sky));
    gl.uniform3fv(sky.at.horizon, rgb(theme.horizon));
    gl.uniform2f(sky.at.spread, tall * aspect, tall);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);

    gl.useProgram(program);
    const camera = matMul(matPerspective(view.fov, aspect, 0.25, 2400), matLook(view.eye, view.target, view.up));
    gl.uniformMatrix4fv(at.camera, false, camera);
    gl.uniform3fv(at.eye, view.eye);
    gl.uniform3fv(at.sun, sun);
    gl.uniform3fv(at.light, theme.light);
    gl.uniform3fv(at.shade, theme.shade);
    gl.uniform3fv(at.fogColour, rgb(theme.horizon));
    gl.uniform1f(at.fog, fog);
    gl.uniform1f(at.texel, 1 / SHADOW_SIZE);
    for (const thing of things) if (!(thing.alpha < 1)) this.drawThing(thing);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    for (const thing of things) if (thing.alpha < 1) this.drawThing(thing);
  }

  drawThing({ shape, place = NOWHERE, alpha = 1, flat = false }) {
    const gl = this.gl;
    if (!shape.count) return;
    gl.uniformMatrix4fv(this.main.at.model, false, place);
    gl.uniform1f(this.main.at.alpha, alpha);
    if (flat) gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(shape.vao);
    gl.drawArrays(gl.TRIANGLES, 0, shape.count);
    if (flat) gl.enable(gl.CULL_FACE);
  }
}
