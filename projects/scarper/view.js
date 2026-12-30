// Drawing: the world, the goat, dust, the camera, and the plan maps.

const INK = hex("#1b2350"), SCARF = hex("#ff4b30"), PALE = hex("#cfdaf0"), WHITE = [1, 1, 1], GOLD = hex("#ffc931"), HOT = hex("#e5243f");
const calm = matchMedia("(prefers-reduced-motion: reduce)");

// Ramps and strips are modelled pointing right; turn them to face r
const turnOf = (r) => (-r * Math.PI) / 2;

const Backdrop = {
  // Far-off pillars, the same every time for a given level
  make(world) {
    let seed = world.level.name.length * 97 + world.objects.length;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const s = world.solids;
    const lo = (k) => Math.min(-10, ...s.map((o) => o[k])), hi = (k) => Math.max(10, ...s.map((o) => o[k]));
    const x0 = lo("x0") - 30, x1 = hi("x1") + 30, z0 = lo("z0") - 30, z1 = hi("z1") + 30;
    const out = [];
    for (let i = 0; i < 90; i++) {
      const x = lerp(x0 - 170, x1 + 170, rand()), z = lerp(z0 - 170, z1 + 170, rand());
      const w = 8 + rand() * 20, d = 8 + rand() * 20, top = -6 + rand() * rand() * 62, c = rand() < 0.22 ? 1 : 0;
      if (x + w / 2 > x0 && x - w / 2 < x1 && z + d / 2 > z0 && z - d / 2 < z1) continue;
      out.push([x, (top - 40) / 2, z, w, top + 40, d, c]);
      if (rand() < 0.5) out.push([x + w * 0.4, (top - 50) / 2, z + d * 0.35, w * 0.7, top + 30, d * 0.6, c]);
    }
    return out;
  },
};

function drawWorld(R, world, theme, time, { a = 1, editing = false } = {}) {
  world.backdrop ||= Backdrop.make(world);
  for (const [x, y, z, w, h, d, c] of world.backdrop) R.box(x, y, z, w, h, d, theme.far[c][0], { top: theme.far[c][1], look: STONE });
  for (const o of world.objects) {
    const { t, x, y, z, w, h, d } = o;
    if (t === "block") {
      const [side, top] = theme.blocks[o.def.c || 0] || theme.blocks[0];
      R.box(x, y, z, w, h, d, side, { top, look: STONE });
    } else if (t === "ramp") {
      const [side, top] = theme.blocks[o.def.c || 0] || theme.blocks[0], along = DIRS[o.r][0] ? w : d, across = DIRS[o.r][0] ? d : w;
      R.add("wedge", Mat.place(x, y, z, 0, turnOf(o.r), 0, along, h, across), along, h, across, side, { top, look: STONE, extra: 1 });
    } else if (t === "mover") {
      const mx = x - o.mx * (1 - a), my = y - o.my * (1 - a), mz = z - o.mz * (1 - a);
      R.box(mx, my, mz, w, h, d, theme.blocks[3][0], { top: theme.blocks[2][1], look: METAL });
      R.box(mx, my - h / 2 - 0.12, mz, w * 0.4, 0.24, d * 0.4, SCARF, { glow: 0.7 });
    } else if (t === "crumble") {
      let py = y, s = 1, shake = 0;
      if (o.timer && !o.off) shake = 0.05;
      if (o.off) { const f = o.timer - 0.55; if (f > 0.5) continue; py -= f * f * 40; s = 1 - f * 1.6; }
      R.box(x + shake * Math.sin(time * 90), py, z + shake * Math.cos(time * 77), w * s, h * s, d * s, theme.blocks[2][0], { top: theme.blocks[2][1], look: CRACKED });
    } else if (t === "bounce") {
      const since = o.hit === undefined ? 9 : world.time - o.hit;
      const lift = since < 0.6 ? Math.sin(since * 26) * Math.exp(-since * 7) * 0.35 : 0;
      R.box(x, y + lift / 2, z, w, h + lift, d, GOLD, { top: hex("#7a3df0"), look: SPRING, glow: 0.35 });
    } else if (t === "boost") {
      const along = DIRS[o.r][0] ? w : d, across = DIRS[o.r][0] ? d : w;
      R.add("cube", Mat.place(x, y, z, 0, turnOf(o.r), 0, along, h, across), along, h, across, hex("#5af2ff"), { top: INK, look: CHEVRON, glow: 0.8 });
    } else if (t === "spikes") drawSpikes(R, o);
    else if (t === "crystal") {
      const s = o.off ? 0.35 : 1 + 0.06 * Math.sin(time * 4 + x);
      R.add("gem", Mat.place(x, y + Math.sin(time * 2 + z) * 0.12, z, 0, time * 1.4, 0.15, s, 1.4 * s, s), s, 1.4 * s, s, o.off ? PALE : SCARF, { glow: o.off ? 0 : 0.75, alpha: o.off ? 0.5 : 1 });
    } else if (t === "shard") {
      if (!o.off) R.add("gem", Mat.place(x, y + Math.sin(time * 2.4 + x + z) * 0.1, z, 0, time * 2.2 + z, 0, 0.55, 0.8, 0.55), 0.55, 0.8, 0.55, GOLD, { glow: 0.55 });
    } else if (t === "check") {
      const lit = o.off;
      R.add("cylinder", Mat.place(x, o.y0 + 0.05, z, 0, 0, 0, 2.6, 0.1, 2.6), 2.6, 0.1, 2.6, lit ? SCARF : WHITE, { glow: lit ? 0.5 : 0 });
      const [dx, dz] = DIRS[(o.r + 1) % 4], px = x + dx * 1.7, pz = z + dz * 1.7;
      R.box(px, o.y0 + 1.3, pz, 0.1, 2.6, 0.1, WHITE);
      for (let i = 0; i < 4; i++) {
        const wave = Math.sin(time * 6 - i * 0.9) * 0.05 * (i + 1), up = lit ? 2.25 : 1.1;
        R.box(px + (dz ? 0 : wave) - dx * (0.2 + i * 0.26), o.y0 + up, pz + (dx ? 0 : wave) - dz * (0.2 + i * 0.26), dx ? 0.27 : 0.05, 0.62 - i * 0.12, dz ? 0.27 : 0.05, lit ? SCARF : PALE, { glow: lit ? 0.3 : 0 });
      }
    } else if (t === "sign") {
      const yaw = yawOf(o.r);
      R.box(x, o.y0 + 0.5, z, 0.12, 1, 0.12, hex("#6b4a3a"));
      R.add("cube", Mat.place(x, o.y0 + 1.15, z, 0, yaw, 0, 1.3, 0.8, 0.12), 1.3, 0.8, 0.12, WHITE, { glow: 0.1 });
      R.add("cube", Mat.place(x, o.y0 + 1.23, z, 0, yaw, 0, 0.14, 0.36, 0.16), 0.14, 0.36, 0.16, SCARF);
      R.add("cube", Mat.place(x, o.y0 + 0.93, z, 0, yaw, 0, 0.14, 0.13, 0.16), 0.14, 0.13, 0.16, SCARF);
    } else if (t === "goal") {
      R.add("cylinder", Mat.place(x, o.y0 + 0.08, z, 0, 0, 0, 4.4, 0.16, 4.4), 4.4, 0.16, 4.4, WHITE);
      const s = 4.4, up = o.y0 + 2.3 + Math.sin(time * 1.6) * 0.08;
      R.add("torus", Mat.place(x, up, z, 0, yawOf(o.r) + Math.sin(time * 0.8) * 0.12, time * 0.5, s, s, s), s, s, s, SCARF, { glow: 0.5 });
      R.add("cylinder", Mat.place(x, o.y0 + 20, z, 0, 0, 0, 2.6, 40, 2.6), 2.6, 40, 2.6, hex("#fff1c9"), { look: BEAM, alpha: 0.4, clear: true });
    } else if (t === "spawn" && editing) {
      R.add("cylinder", Mat.place(x, y, z, 0, 0, 0, 2, 0.2, 2), 2, 0.2, 2, INK);
      const [dx, dz] = DIRS[o.r];
      R.add("cone", Mat.place(x + dx * 0.3, y + 0.35, z + dz * 0.3, Math.PI / 2, yawOf(o.r), 0, 0.9, 1.4, 0.9), 0.9, 1.4, 0.9, SCARF, { glow: 0.3 });
    }
  }
}
function drawSpikes(R, o) {
  const { x, y, z, w, h, d } = o, dark = hex("#4a1030");
  if (Math.min(w, d) < 0.6) {
    // Thin and tall: a wall of thorns
    const thinX = w < d, len = thinX ? d : w, nu = clamp(Math.round(len / 0.8), 1, 14), nv = clamp(Math.round(h / 0.8), 1, 14);
    R.box(x, y, z, thinX ? w * 0.4 : w, h, thinX ? d : d * 0.4, dark);
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const u = -len / 2 + (i + 0.5) * (len / nu), v = -h / 2 + (j + 0.5) * (h / nv);
      const thick = (thinX ? w : d) + 0.35, sx = thinX ? thick : 0.42, sz = thinX ? 0.42 : thick;
      R.add("gem", Mat.place(x + (thinX ? 0 : u), y + v, z + (thinX ? u : 0), 0, 0, 0, sx, 0.42, sz), sx, 0.42, sz, HOT, { glow: 0.3 });
    }
    return;
  }
  const nx = clamp(Math.round(w / 0.75), 1, 16), nz = clamp(Math.round(d / 0.75), 1, 16), sx = w / nx, sz = d / nz;
  R.box(x, o.y0 + h * 0.08, z, w, h * 0.16, d, dark);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const high = h * ((i + j) % 2 ? 1 : 0.82);
    R.add("cone", Mat.place(o.x0 + (i + 0.5) * sx, o.y0 + high / 2, o.z0 + (j + 0.5) * sz, 0, 0, 0, sx * 0.8, high, sz * 0.8), sx * 0.8, high, sz * 0.8, HOT, { glow: 0.3 });
  }
}

// ---- The goat ----
class Goat {
  constructor() {
    this.pose = { pitch: 0, roll: 0, legL: 0, legR: 0, armL: 0, armR: 0, spread: 0.1, head: 0, drop: 0 };
    this.stretch = 1; this.stretchV = 0; this.flip = 0; this.flipLeft = 0; this.phase = 0; this.yaw = 0; this.idle = 0; this.blink = 2;
    this.scarf = Array.from({ length: 9 }, () => ({ x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0 }));
    this.fresh = true;
  }
  react(e) {
    if (/jump|bounce/.test(e.k)) this.stretchV += 7;
    if (e.k === "land") this.stretchV -= clamp(e.impact * 0.42, 2, 11);
    if (e.k === "slamland") this.stretchV -= 14;
    if (e.k === "slamjump" || e.k === "bounce" || e.k === "slidejump") { this.flip = 0; this.flipLeft = Math.PI * 2; }
  }
  update(dt, p, at) {
    this.at = at;
    const speed = p.speed, run = clamp(speed / 11, 0, 1.3);
    this.idle += dt;
    this.blink -= dt;
    if (this.blink < -0.12) this.blink = 1.5 + Math.random() * 3;
    this.yaw += angleDiff(this.yaw, p.yaw) * (1 - Math.exp(-22 * dt));
    const lastStep = Math.floor(this.phase / Math.PI);
    if ((p.grounded && !p.sliding) || p.wallRunning) this.phase += dt * (speed > 0.5 ? 5 + speed * 1.15 : 0);
    this.stepped = Math.floor(this.phase / Math.PI) !== lastStep && speed > 2;
    const s = Math.sin(this.phase);
    let to = { pitch: 0, roll: 0, legL: 0, legR: 0, armL: 0.1, armR: 0.1, spread: 0.12, head: 0, drop: 0 }, rate = 16;
    if (p.climb) to = { ...to, pitch: 0.35, armL: -2.4, armR: -2.4, legL: -0.9, legR: 0.4 };
    else if (p.dashing > 0) { to = { ...to, pitch: 1.15, armL: 0.9, armR: 0.9, legL: 0.25, legR: -0.1, head: -0.9 }; rate = 40; }
    else if (p.sliding || (p.grounded && p.height < 1)) { to = { ...to, pitch: -0.95, legL: -0.75, legR: -0.25, armL: 0.9, armR: -0.7, spread: 0.5, head: 0.75, drop: -0.16 }; rate = 24; }
    else if (p.wallRunning) {
      const side = p.wall ? p.wall.nx * Math.cos(p.yaw) - p.wall.nz * Math.sin(p.yaw) : 0;
      to = { ...to, pitch: 0.25, roll: -side * 0.5, legL: s, legR: -s, armL: -s * 0.8, armR: s * 0.8, spread: 0.35, head: -0.15 };
      rate = 26;
    } else if (p.wallSliding) to = { ...to, pitch: -0.12, armL: -2.5, armR: -2.1, legL: -0.8, legR: -0.35, head: 0.2 };
    else if (p.slamming) to = { ...to, pitch: 0.1, legL: -1.2, legR: -1.2, armL: -2.9, armR: -2.9, spread: 0.3 };
    else if (p.grounded) {
      const lean = clamp(speed / 11, 0, 1.6) * 0.2;
      to = { ...to, pitch: lean, legL: s * run * 1.05, legR: -s * run * 1.05, armL: -s * run * 1.1, armR: s * run * 1.1, spread: 0.14 + run * 0.12, head: -lean * 0.7, drop: Math.abs(Math.cos(this.phase)) * run * 0.07 };
      if (speed < 0.5) { to.armL = to.armR = 0.08 + Math.sin(this.idle * 2.2) * 0.05; to.head = Math.sin(this.idle * 1.1) * 0.05; }
      rate = 28;
    } else if (p.vy > 2) to = { ...to, pitch: 0.12, legL: -0.95, legR: 0.55, armL: 0.7, armR: -1.5, spread: 0.4 };
    else {
      const flap = Math.sin(this.idle * 16) * clamp(-p.vy / 40, 0, 0.35);
      to = { ...to, pitch: 0.05, legL: -0.45, legR: 0.35, armL: -1.7 + flap, armR: -1.7 - flap, spread: 0.7, head: 0.15 };
      rate = 9;
    }
    for (const k in to) this.pose[k] = damp(this.pose[k], to[k], rate, dt);
    if (this.flipLeft > 0) {
      const turn = Math.min(this.flipLeft, dt * 13);
      this.flip += turn; this.flipLeft -= turn;
      if (p.grounded || p.wall || p.dashing > 0 || p.slamming) this.flipLeft = 0;
    }
    if (this.flipLeft <= 0) this.flip = 0;
    const tall = p.slamming ? 1.18 : 1;
    this.stretchV += ((tall - this.stretch) * 420 - this.stretchV * 24) * dt;
    this.stretch = clamp(this.stretch + this.stretchV * dt, 0.6, 1.4);
    this.canDash = p.canDash;
    this.moveScarf(dt, p, at);
  }
  moveScarf(dt, p, at) {
    const back = 0.2, lean = this.pose.pitch, nx = Math.sin(this.yaw), nz = Math.cos(this.yaw);
    const forward = Math.sin(lean) * 0.75 - back, high = p.height < 1 ? 0.75 : 0.45 + Math.cos(lean) * 0.72;
    const root = { x: at[0] + nx * forward, y: at[1] + high, z: at[2] + nz * forward }, S = this.scarf;
    if (this.fresh || Math.hypot(S[0].x - root.x, S[0].y - root.y, S[0].z - root.z) > 6) {
      S.forEach((q, i) => { q.x = q.px = root.x - nx * i * 0.15; q.y = q.py = root.y - i * 0.03; q.z = q.pz = root.z - nz * i * 0.15; });
      this.fresh = false;
    }
    const steps = Math.max(1, Math.round(dt * 120)), h = Math.min(dt / steps, 1 / 60);
    const from = { x: S[0].x, y: S[0].y, z: S[0].z };
    for (let n = 1; n <= steps; n++) {
      for (const k of ["x", "y", "z"]) S[0][k] = lerp(from[k], root[k], n / steps);
      for (let i = 1; i < S.length; i++) {
        const q = S[i], keep = Math.exp(-3.2 * h), t = this.idle * 7 - i * 0.8, w = 5 + p.speed * 1.3;
        const vx = (q.x - q.px) * keep, vy = (q.y - q.py) * keep, vz = (q.z - q.pz) * keep;
        q.px = q.x; q.py = q.y; q.pz = q.z;
        q.x += vx + nz * Math.sin(t) * w * h * h; q.y += vy + (-13 + Math.cos(t * 1.3) * w * 0.7) * h * h; q.z += vz - nx * Math.sin(t) * w * h * h;
      }
      for (let r = 0; r < 4; r++) for (let i = 1; i < S.length; i++) {
        const a = S[i - 1], b = S[i], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l = Math.hypot(dx, dy, dz) || 1e-4;
        const k = ((l - 0.16) / l) * (i === 1 ? 1 : 0.5);
        b.x -= dx * k; b.y -= dy * k; b.z -= dz * k;
        if (i > 1) { a.x += dx * k; a.y += dy * k; a.z += dz * k; }
      }
      const floor = p.grounded ? at[1] + 0.08 : -99;
      for (const q of S) if (q.y < floor) q.y = floor;
    }
  }
  draw(R) {
    const [x, y, z] = this.at, P = this.pose, sy = this.stretch, sx = 1 / Math.sqrt(sy);
    const pivot = 0.35;
    let root = Mat.mul(Mat.place(x, y + pivot * sy + P.drop, z, 0, this.yaw, 0, sx, sy, sx), Mat.place(0, 0, 0, P.pitch, 0, P.roll));
    if (this.flip) root = Mat.mul(root, Mat.mul(Mat.place(0, 0.5, 0, this.flip), Mat.place(0, -0.5, 0)));
    root = Mat.mul(root, Mat.place(0, -pivot, 0));
    const fur = hex("#fffaf0"), coat = hex("#2b4fc4"), dark = hex("#2a2140"), horn = hex("#c9a27a"), soft = { glow: 0.12 };
    const part = (mesh, m, w, h, d, c, opts = soft) => R.add(mesh, Mat.mul(m, Mat.place(0, 0, 0, 0, 0, 0, w, h, d)), w * sx, h * sy, d * sx, c, opts);
    const at = (px, py, pz, rx = 0, ry = 0, rz = 0) => Mat.mul(root, Mat.place(px, py, pz, rx, ry, rz));
    part("sphere", at(0, 0.82, 0), 0.68, 0.86, 0.6, coat);
    part("sphere", at(0, 0.62, 0.02), 0.62, 0.5, 0.56, fur);
    part("sphere", at(0, 0.66, -0.3), 0.2, 0.2, 0.22, fur);
    const head = Mat.mul(at(0, 1.2, 0.02), Mat.place(0, 0.18, 0, P.head));
    const on = (px, py, pz, rx = 0, ry = 0, rz = 0) => Mat.mul(head, Mat.place(px, py, pz, rx, ry, rz));
    part("sphere", on(0, 0.04, 0), 0.58, 0.54, 0.54, fur);
    part("sphere", on(0, -0.06, 0.24), 0.34, 0.27, 0.3, hex("#ffe3cf"));
    part("sphere", on(0, -0.01, 0.38), 0.12, 0.08, 0.06, dark);
    part("cone", on(0, -0.24, 0.24, 2.9), 0.13, 0.22, 0.1, fur);
    for (const s of [-1, 1]) {
      part("sphere", on(s * 0.15, 0.1, 0.225), 0.1, this.blink < 0 ? 0.02 : 0.15, 0.08, dark);
      part("cone", on(s * 0.15, 0.34, -0.03, -0.45, 0, -s * 0.25), 0.15, 0.3, 0.15, horn);
      part("cone", on(s * 0.2, 0.47, -0.16, -1.25, 0, -s * 0.3), 0.1, 0.26, 0.1, horn);
      part("capsule", on(s * 0.33, 0.04, -0.03, 0, 0, s * 1.15), 0.13, 0.28, 0.08, fur);
      const leg = Mat.mul(at(s * 0.17, 0.5, 0), Mat.place(0, 0, 0, s < 0 ? P.legL : P.legR, 0, s * P.spread * 0.4));
      const swing = Math.max(0, s < 0 ? P.legL : P.legR);
      part("capsule", Mat.mul(leg, Mat.place(0, -0.15, 0)), 0.24, 0.42, 0.24, fur);
      const shin = Mat.mul(leg, Mat.place(0, -0.27, 0, swing * 0.7));
      part("cylinder", Mat.mul(shin, Mat.place(0, -0.15, 0.03)), 0.2, 0.16, 0.24, dark);
      const arm = Mat.mul(at(s * 0.31, 1.04, 0), Mat.place(0, 0, 0, s < 0 ? P.armL : P.armR, 0, s * (0.25 + P.spread * 0.6)));
      part("capsule", Mat.mul(arm, Mat.place(0, -0.2, 0)), 0.19, 0.5, 0.19, coat);
      part("sphere", Mat.mul(arm, Mat.place(0, -0.44, 0)), 0.17, 0.15, 0.17, dark);
    }
    const c = this.canDash ? SCARF : PALE, glow = { glow: this.canDash ? 0.35 : 0.1 };
    part("sphere", at(0, 1.13, 0), 0.56, 0.24, 0.52, c, glow);
    for (let i = 0; i + 1 < this.scarf.length; i++) {
      const a = this.scarf[i], b = this.scarf[i + 1], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l = Math.hypot(dx, dy, dz) || 0.01;
      const w = 0.25 - i * 0.008;
      R.add("cube", Mat.place((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, -Math.asin(dy / l), Math.atan2(dx, dz), 0, 0.05, w, l * 1.2), 0.05, w, l * 1.2, c, glow);
    }
  }
}

// ---- Dust, sparks and rings ----
const Dust = {
  list: [], rings: [],
  clear() { this.list.length = this.rings.length = 0; },
  add(x, y, z, vx, vy, vz, life, size, colour, more = {}) {
    if (this.list.length < 500) this.list.push({ x, y, z, vx, vy, vz, life, age: 0, size, colour, fall: 6, spin: Math.random() * 6, ...more });
  },
  burst(n, x, y, z, colour, { speed = 4, up = 2, life = 0.5, size = 0.18, ...more } = {}) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = speed * (0.4 + Math.random() * 0.6);
      this.add(x, y, z, Math.cos(a) * s, up * Math.random(), Math.sin(a) * s, life * (0.6 + Math.random() * 0.6), size * (0.6 + Math.random() * 0.7), colour, more);
    }
  },
  ring(x, y, z, size, colour, life = 0.4) { this.rings.push({ x, y, z, size, colour, life, age: 0 }); },
  update(dt) {
    for (const p of this.list) {
      p.age += dt;
      p.vy -= p.fall * dt;
      const k = Math.exp(-3 * dt);
      p.vx *= k; p.vz *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    }
    for (const r of this.rings) r.age += dt;
    this.list = this.list.filter((p) => p.age < p.life);
    this.rings = this.rings.filter((r) => r.age < r.life);
  },
  draw(R) {
    for (const p of this.list) {
      const s = p.size * (1 - p.age / p.life);
      R.add("cube", Mat.place(p.x, p.y, p.z, p.spin + p.age * 5, p.spin, 0, s, s, s), s, s, s, p.colour, { glow: p.glow || 0 });
    }
    for (const r of this.rings) {
      const k = r.age / r.life, s = r.size * (0.3 + 0.7 * (1 - (1 - k) ** 3));
      R.box(r.x, r.y, r.z, s, 0.01, s, r.colour, { look: DISC, alpha: (1 - k) * 0.9, extra: 0.55 + k * 0.35, clear: true });
    }
  },
};

// ---- The camera behind the goat ----
class ChaseCamera {
  constructor() { this.eye = [0, 5, 10]; this.target = [0, 0, 0]; this.fov = 1.15; this.roll = 0; this.shake = 0; this.snap(Math.PI, [0, 0, 0]); }
  snap(yaw, [x, y, z]) {
    this.yaw = yaw; this.pitch = 0.3; this.at = [x, y + 1.3, z]; this.dist = 7.5; this.sinceLook = 9; this.kick = 0;
  }
  look(dx, dy) {
    this.yaw -= dx; this.pitch = clamp(this.pitch + dy, -0.75, 1.35);
    if (dx || dy) this.sinceLook = 0;
  }
  update(dt, p, at, world, settings) {
    this.sinceLook += dt;
    const speed = p.speed;
    if (settings.follow && this.sinceLook > 1 && speed > 4 && !p.wallSliding) {
      // Drift round behind you when you aren't steering the camera yourself
      const off = angleDiff(this.yaw, Math.atan2(p.vx, p.vz));
      if (Math.abs(off) < 2.3) this.yaw += off * (1 - Math.exp(-1.3 * dt));
    }
    const lead = 0.09, tx = at[0] + p.vx * lead, ty = at[1] + 1.35, tz = at[2] + p.vz * lead;
    this.at[0] = damp(this.at[0], tx, 14, dt);
    this.at[2] = damp(this.at[2], tz, 14, dt);
    const gap = Math.abs(ty - this.at[1]);
    this.at[1] = damp(this.at[1], ty, p.grounded || p.wallRunning ? 11 : 5 + gap * 1.6, dt);
    const cp = Math.cos(this.pitch), back = [-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
    const want = 7.4 + clamp((speed - 11) / 20, 0, 1) * 1.8;
    const hit = world.cast(this.at, back, want + 0.3, 0.28);
    const room = hit ? Math.max(1.1, hit.t - 0.1) : want;
    this.dist = room < this.dist ? damp(this.dist, room, 30, dt) : damp(this.dist, room, 4, dt);
    this.shake = damp(this.shake, 0, 9, dt);
    this.kick = damp(this.kick, 0, 7, dt);
    const still = calm.matches ? 0 : 1, t = performance.now() / 1000, s = this.shake * still;
    this.target = [this.at[0] + Math.sin(t * 61) * s, this.at[1] + Math.sin(t * 73) * s, this.at[2]];
    this.eye = this.target.map((v, i) => v + back[i] * this.dist);
    if (this.eye[1] < CLOUD_Y + 1) this.eye[1] = CLOUD_Y + 1;
    this.fov = damp(this.fov, 1.12 + still * (clamp((speed - 10) / 24, 0, 1) * 0.34 + this.kick), 8, dt);
    let lean = 0;
    if (p.wallRunning && p.wall) lean = p.wall.nx * -Math.cos(this.yaw) + p.wall.nz * Math.sin(this.yaw);
    this.roll = damp(this.roll, lean * 0.1 * still, 7, dt);
  }
}

// ---- Plan maps: a level seen from straight above, start on the left ----
function drawMap(canvas, level) {
  const theme = THEMES[level.theme] || THEMES.dawn, g = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height, css = (c, k = 1) => `rgb(${c.map((v) => Math.round(clamp(v * k, 0, 1) * 255)).join()})`;
  g.fillStyle = css(theme.cloud.map((v, i) => lerp(v, theme.cloudDark[i], 0.55)));
  g.fillRect(0, 0, W, H);
  const shapes = level.objects.filter((o) => KINDS[o.t].solid || o.t === "spikes").map((o) => {
    const [w, h, d] = KINDS[o.t].size;
    return { ...o, w: o.w ?? w, h: o.h ?? h, d: o.d ?? d };
  });
  if (!shapes.length) return;
  const x0 = Math.min(...shapes.map((o) => o.x - o.w / 2)), x1 = Math.max(...shapes.map((o) => o.x + o.w / 2));
  const z0 = Math.min(...shapes.map((o) => o.z - o.d / 2)), z1 = Math.max(...shapes.map((o) => o.z + o.d / 2));
  const flat = z1 - z0 > x1 - x0, long = flat ? z1 - z0 : x1 - x0, wide = flat ? x1 - x0 : z1 - z0;
  const pad = H * 0.13, k = Math.min((W - pad * 2) / long, (H - pad * 2) / wide);
  const ox = (W - long * k) / 2, oy = (H - wide * k) / 2;
  const spot = (x, z) => (flat ? [ox + (z1 - z) * k, oy + (x - x0) * k] : [ox + (x - x0) * k, oy + (z - z0) * k]);
  const rect = (o) => {
    const [ax, ay] = spot(o.x - o.w / 2, o.z + o.d / 2), [bx, by] = spot(o.x + o.w / 2, o.z - o.d / 2);
    return [Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay)];
  };
  const tops = shapes.map((o) => o.y + o.h / 2), low = Math.min(...tops), high = Math.max(...tops, low + 1);
  shapes.sort((a, b) => a.y + a.h / 2 - b.y - b.h / 2);
  const unitPx = H / 100;
  for (const o of shapes) {
    const up = (o.y + o.h / 2 - low) / (high - low), [x, y, w, h] = rect(o), drop = (1.5 + up * 5) * unitPx;
    g.fillStyle = "rgba(20, 16, 50, 0.22)";
    g.fillRect(x + drop * 0.6, y + drop, w, h);
    const base = o.t === "spikes" ? HOT : o.t === "bounce" ? GOLD : o.t === "boost" ? hex("#5af2ff") : (theme.blocks[o.c || (o.t === "mover" || o.t === "crumble" ? 2 : 0)] || theme.blocks[0])[1];
    g.fillStyle = css(base, 0.78 + up * 0.3);
    g.fillRect(x, y, w, h);
    if (o.t === "ramp") {
      const down = spot(o.x - DIRS[o.r || 0][0] * o.w / 2, o.z - DIRS[o.r || 0][1] * o.d / 2), top = spot(o.x + DIRS[o.r || 0][0] * o.w / 2, o.z + DIRS[o.r || 0][1] * o.d / 2);
      const fade = g.createLinearGradient(...down, ...top);
      fade.addColorStop(0, "rgba(20, 16, 50, 0.38)");
      fade.addColorStop(1, "rgba(20, 16, 50, 0)");
      g.fillStyle = fade;
      g.fillRect(x, y, w, h);
    }
  }
  const find = (t) => level.objects.filter((o) => o.t === t);
  const [start] = find("spawn"), [goal] = find("goal");
  const stops = [start, ...find("check"), goal].filter(Boolean).map((o) => spot(o.x, o.z));
  g.strokeStyle = css(INK); g.lineWidth = 2.4 * unitPx; g.setLineDash([5 * unitPx, 4 * unitPx]); g.lineJoin = "round";
  g.beginPath();
  stops.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q)));
  g.stroke();
  g.setLineDash([]);
  const dot = (o, fill) => {
    if (!o) return;
    g.beginPath(); g.arc(...spot(o.x, o.z), 6 * unitPx, 0, 7);
    g.fillStyle = fill; g.fill(); g.lineWidth = 2.6 * unitPx; g.stroke();
  };
  dot(start, "#fff");
  dot(goal, css(SCARF));
}
