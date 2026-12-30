// What a level is made of, and how its moving parts behave.
// A level is { name, theme, objects: [{ t, x, y, z, w, h, d, r, ... }] }:
// x, y, z is the middle of the object, w, h, d its size, r a quarter-turn.

const CLOUD_Y = -16;
const KILL_Y = -13;

// Directions for r: 0 right (+x), 1 back (+z), 2 left (-x), 3 forward (-z)
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const yawOf = (r) => Math.atan2(DIRS[r || 0][0], DIRS[r || 0][1]);

// solid: you can stand on it. sized: you can resize it. turns: r matters.
const KINDS = {
  block: { label: "Block", solid: true, sized: true, size: [4, 2, 4], colours: true },
  ramp: { label: "Ramp", solid: true, sized: true, turns: true, size: [6, 3, 6], colours: true },
  mover: { label: "Moving platform", solid: true, sized: true, size: [4, 0.8, 4], moves: true },
  crumble: { label: "Crumbling block", solid: true, sized: true, size: [3, 0.8, 3] },
  bounce: { label: "Bounce pad", solid: true, sized: true, size: [3, 0.5, 3], power: true },
  boost: { label: "Boost strip", solid: true, sized: true, turns: true, size: [4, 0.2, 4] },
  spikes: { label: "Spikes", sized: true, size: [3, 0.7, 3], deadly: true },
  crystal: { label: "Dash crystal", size: [1, 1.2, 1], centred: true },
  shard: { label: "Shard", size: [0.7, 0.9, 0.7], centred: true },
  check: { label: "Checkpoint", turns: true, size: [2.4, 0.2, 2.4] },
  sign: { label: "Hint", size: [1, 1.4, 0.3], text: true, turns: true },
  spawn: { label: "Start", turns: true, size: [2, 0.2, 2], once: true },
  goal: { label: "Finish", turns: true, size: [4, 0.2, 4] },
};

// Height of an object's top under the point x, z
function topAt(o, x, z) {
  if (o.t !== "ramp") return o.y1;
  let k;
  if (o.r === 0) k = (x - o.x0) / (o.x1 - o.x0);
  else if (o.r === 2) k = (o.x1 - x) / (o.x1 - o.x0);
  else if (o.r === 1) k = (z - o.z0) / (o.z1 - o.z0);
  else k = (o.z1 - z) / (o.z1 - o.z0);
  return o.y0 + (o.y1 - o.y0) * (k < 0 ? 0 : k > 1 ? 1 : k);
}

class World {
  constructor(level) {
    this.level = level;
    this.time = 0;
    this.objects = level.objects.map((def) => this.build(def));
    this.solids = this.objects.filter((o) => o.solid);
    this.movers = this.objects.filter((o) => o.t === "mover");
    this.crumbles = this.objects.filter((o) => o.t === "crumble");
    this.spikes = this.objects.filter((o) => o.t === "spikes");
    this.crystals = this.objects.filter((o) => o.t === "crystal");
    this.shards = this.objects.filter((o) => o.t === "shard");
    this.checks = this.objects.filter((o) => o.t === "check");
    this.goals = this.objects.filter((o) => o.t === "goal");
    this.signs = this.objects.filter((o) => o.t === "sign");
    this.spawn = this.objects.find((o) => o.t === "spawn") || this.build({ t: "spawn", x: 0, y: 2, z: 0, r: 3 });
    this.placeMovers();
  }
  build(def) {
    const kind = KINDS[def.t], [w, h, d] = kind.size;
    const o = { t: def.t, def, solid: !!kind.solid, r: def.r || 0, w: def.w ?? w, h: def.h ?? h, d: def.d ?? d, off: false, timer: 0 };
    this.put(o, def.x, def.y, def.z);
    if (o.t === "ramp") {
      const [dx, dz] = DIRS[o.r], slope = o.h / (dx ? o.w : o.d), l = Math.hypot(1, slope);
      o.normal = [(-dx * slope) / l, 1 / l, (-dz * slope) / l];
    }
    return o;
  }
  put(o, x, y, z) {
    o.x = x; o.y = y; o.z = z;
    o.x0 = x - o.w / 2; o.x1 = x + o.w / 2;
    o.y0 = y - o.h / 2; o.y1 = y + o.h / 2;
    o.z0 = z - o.d / 2; o.z1 = z + o.d / 2;
  }
  moverOffset(def, time) {
    const k = 0.5 - 0.5 * Math.cos(((time / (def.period || 5)) + (def.phase || 0)) * Math.PI * 2);
    return [(def.dx || 0) * k, (def.dy || 0) * k, (def.dz || 0) * k];
  }
  placeMovers() {
    for (const o of this.movers) {
      const [dx, dy, dz] = this.moverOffset(o.def, this.time);
      const x = o.x, y = o.y, z = o.z;
      this.put(o, o.def.x + dx, o.def.y + dy, o.def.z + dz);
      o.mx = o.x - x; o.my = o.y - y; o.mz = o.z - z;
    }
  }
  step(dt) {
    this.time += dt;
    this.placeMovers();
    for (const o of this.crumbles) {
      if (!o.timer) continue;
      o.timer += dt;
      if (!o.off && o.timer > 0.55) { o.off = true; o.solid = false; o.fell = true; }
      if (o.timer > 3.4) { o.off = false; o.timer = 0; }
    }
    for (const o of this.crystals) if (o.off && (o.timer -= dt) <= 0) o.off = false;
  }
  // Put everything back except collected shards
  reset(everything) {
    for (const o of [...this.crumbles, ...this.crystals]) { o.off = false; o.timer = 0; }
    if (everything) {
      for (const o of [...this.shards, ...this.checks]) o.off = false;
      this.time = 0;
      this.placeMovers();
    }
  }

  // Nearest thing a ray hits: { t, o, n } or null. pad fattens everything.
  cast(eye, dir, far, pad = 0, list = this.solids) {
    let best = null;
    for (const o of list) {
      if (o.off) continue;
      let t0 = 0, t1 = best ? best.t : far, n = null, hit = true;
      const lo = [o.x0 - pad, o.y0 - pad, o.z0 - pad], hi = [o.x1 + pad, o.y1 + pad, o.z1 + pad];
      for (let i = 0; i < 3 && hit; i++) {
        if (Math.abs(dir[i]) < 1e-9) { hit = eye[i] >= lo[i] && eye[i] <= hi[i]; continue; }
        const flip = dir[i] < 0, a = ((flip ? hi[i] : lo[i]) - eye[i]) / dir[i], b = ((flip ? lo[i] : hi[i]) - eye[i]) / dir[i];
        if (a > t0) { t0 = a; n = [0, 0, 0]; n[i] = flip ? 1 : -1; }
        if (b < t1) t1 = b;
        hit = t0 <= t1;
      }
      if (hit && o.normal) {
        // Clip against the slope as well
        const [nx, ny, nz] = o.normal, high = o.y1 + pad, [dx, dz] = DIRS[o.r];
        const px = o.x + dx * o.w / 2, pz = o.z + dz * o.d / 2;
        const above = (eye[0] - px) * nx + (eye[1] - high) * ny + (eye[2] - pz) * nz;
        const speed = dir[0] * nx + dir[1] * ny + dir[2] * nz;
        const t = -above / speed;
        if (speed < 0) { if (t > t0) { t0 = t; n = o.normal; } }
        else if (above > 0) hit = false;
        else if (t < t1) t1 = t;
        hit = hit && t0 <= t1;
      }
      if (hit && n && (!best || t0 < best.t)) best = { t: t0, o, n };
    }
    return best;
  }
}
