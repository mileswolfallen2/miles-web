// Tracks are strings of letters. Each letter is a piece that snaps onto the
// end of the last one, so "SSLJ" is straight, straight, left turn, jump.

// ---- Tiny vector helpers: a vector is just [x, y, z] ----
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, n) => [a[0] * n, a[1] * n, a[2] * n];
const addScaled = (a, b, n) => [a[0] + b[0] * n, a[1] + b[1] * n, a[2] + b[2] * n];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => mul(a, 1 / (len(a) || 1));
const mix = (a, b, t) => a + (b - a) * t;
const mixVec = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
const smooth = (t) => t * t * (3 - 2 * t);

// ---- Sizes, in metres ----
const HALF_ROAD = 5.5;
const WALL_HEIGHT = 1.1;
const WALL_WIDTH = 0.4;
const SAMPLE_GAP = 1.2;      // the road is measured this often
const CLEAR_SIDE = 12.2;     // how close two bits of road may get...
const CLEAR_ABOVE = 5.5;     // ...unless one is this far above the other
const SLOPE_STEP = Math.PI / 12;
const MAX_SLOPE = 2;
const MAX_PIECES = 160;

// ---- The pieces ----
// turn is in degrees (right is positive), walls: "L", "R" or "LR".
// flat: true means the road has to be level before you can add it.
const PIECES = {
  S: { name: "Straight", key: "w", length: 16 },
  L: { name: "Left", key: "a", length: 31.4, turn: -90, walls: "R" },
  R: { name: "Right", key: "d", length: 31.4, turn: 90, walls: "L" },
  l: { name: "Wide left", key: "q", length: 37.7, turn: -45, walls: "R" },
  r: { name: "Wide right", key: "e", length: 37.7, turn: 45, walls: "L" },
  "(": { name: "Banked left", key: "z", length: 63, turn: -90, bank: -26, walls: "R", flat: true },
  ")": { name: "Banked right", key: "c", length: 63, turn: 90, bank: 26, walls: "L", flat: true },
  u: { name: "Slope up", key: "r", length: 14, slope: 1 },
  d: { name: "Slope down", key: "f", length: 14, slope: -1 },
  B: { name: "Boost", key: "b", length: 16, boost: true },
  J: { name: "Jump", key: "j", length: 42, flat: true },
  O: { name: "Loop", key: "o", walls: "LR", flat: true },
  N: { name: "Narrow", key: "n", length: 36, flat: true },
  X: { name: "Blocks", key: "x", length: 40, flat: true },
  C: { name: "Checkpoint", key: "g", length: 16, gate: "checkpoint" },
};

const START = { name: "Start", length: 22, gate: "start" };
const FINISH = { name: "Finish", length: 44, gate: "finish" };

// ---- Laying the road ----
// Turns a string of letters into a list of samples along the middle of the
// road. Each sample knows its position and which way is forward/up/right.
function layoutTrack(code) {
  const samples = [];
  const gates = [];
  const blocks = [];
  const ends = [];           // how the road leaves each piece
  let at = [0, 0, 0];
  let yaw = 0;
  let level = 0;
  let travelled = 0;

  function push(piece, index, extra) {
    const pitch = extra.pitch;
    samples.push({
      p: [extra.p[0], extra.p[1], extra.p[2]],
      up: [-Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), Math.cos(yaw) * Math.sin(pitch)],
      bank: extra.bank || 0,
      half: extra.half || HALF_ROAD,
      piece: index,
      gap: !!extra.gap,      // no road between the last sample and this one
      wallL: !!piece.walls?.includes("L"),
      wallR: !!piece.walls?.includes("R"),
      boost: !!piece.boost,
      line: extra.line || 0, // where the computer driver aims, left to right
      cap: extra.cap || 999, // the computer driver's speed limit
      s: travelled,
    });
  }

  function layLoop(piece, index) {
    // Tighter at the top than the bottom, and it drifts to the right so the
    // way out misses the way in.
    const count = 120;
    const right = [Math.cos(yaw), 0, Math.sin(yaw)];
    const start = at;
    let centre = [...at];
    for (let i = 1; i <= count; i++) {
      const angle = ((i - 0.5) / count) * Math.PI * 2;
      const radius = 10 + 4 * (1 + Math.cos(angle));
      const step = (radius * Math.PI * 2) / count;
      centre = add(centre, [
        Math.sin(yaw) * Math.cos(angle) * step,
        Math.sin(angle) * step,
        -Math.cos(yaw) * Math.cos(angle) * step,
      ]);
      travelled += step;
      const p = addScaled(centre, right, 13 * smooth(i / count));
      push(piece, index, { p, pitch: (i / count) * Math.PI * 2 });
    }
    at = samples.at(-1).p;
    at[1] = start[1];
  }

  function lay(piece, index) {
    if (piece === PIECES.O) return layLoop(piece, index);
    const count = Math.ceil(piece.length / SAMPLE_GAP);
    const step = piece.length / count;
    const turn = ((piece.turn || 0) * Math.PI) / 180;
    const bank = ((piece.bank || 0) * Math.PI) / 180;
    const fromYaw = yaw;
    const fromLevel = level;
    const toLevel = level + (piece.slope || 0);
    const from = at;

    for (let i = 1; i <= count; i++) {
      const t = i / count;
      const mid = (i - 0.5) / count;
      const midYaw = fromYaw + turn * mid;
      const midPitch = mix(fromLevel, toLevel, mid) * SLOPE_STEP;
      at = add(at, [
        Math.sin(midYaw) * Math.cos(midPitch) * step,
        Math.sin(midPitch) * step,
        -Math.cos(midYaw) * Math.cos(midPitch) * step,
      ]);
      yaw = fromYaw + turn * t;
      travelled += step;
      const extra = { p: [...at], pitch: mix(fromLevel, toLevel, t) * SLOPE_STEP };
      const metres = t * piece.length;

      if (bank) {
        // The road tips around its middle, so the inside edge dips.
        extra.bank = bank * smooth(Math.min(t, 1 - t) * 2);
      }
      if (piece === PIECES.J) {
        // Ramp for 11 m, nothing for 17 m, then land.
        const ramp = clamp(metres / 11, 0, 1);
        if (metres <= 11.5) {
          extra.p[1] += 1.05 * ramp * ramp;
          extra.pitch = Math.atan((2.1 * ramp) / 11);
        }
        extra.gap = metres > 11.5 && metres <= 29;
      }
      if (piece === PIECES.N) {
        extra.half = mix(HALF_ROAD, 2.4, smooth(clamp(Math.min(t, 1 - t) * 4, 0, 1)));
      }
      if (piece === PIECES.X) {
        extra.line = 2.4 * Math.cos(Math.PI * clamp((metres - 9) / 24, 0, 1));
        extra.cap = 24;
      }
      push(piece, index, extra);
    }
    level = toLevel;

    // Things that stand on the road
    const spot = (metres) => samples.length - 1 - Math.round((piece.length - metres) / step);
    if (piece.gate) {
      const metres = { start: 12, checkpoint: 8, finish: 12 }[piece.gate];
      gates.push({ type: piece.gate, sample: spot(metres) });
    }
    if (piece === PIECES.X) {
      blocks.push({ sample: spot(8), from: -HALF_ROAD, to: 0 });
      blocks.push({ sample: spot(32), from: 0, to: HALF_ROAD });
    }
    return from;
  }

  push(START, -1, { p: at, pitch: 0 });
  lay(START, -1);
  const used = [...code];
  used.forEach((letter, index) => {
    lay(PIECES[letter], index);
    ends.push({ level, sample: samples.length - 1 });
  });
  const lastPiece = samples.length - 1;
  // The finish always goes on the end, on level road.
  while (level > 0) lay(PIECES.d, used.length);
  while (level < 0) lay(PIECES.u, used.length);
  lay(FINISH, used.length);

  // Work out exact directions, then lift everything so the lowest bit of road
  // sits just above the grass.
  let lowest = Infinity;
  samples.forEach((sample, i) => {
    const before = samples[i - 1];
    const after = samples[i + 1];
    const a = !before || (sample.gap && !after?.gap) || before.gap ? sample : before;
    const b = !after || after.gap ? sample : after;
    let forward = a === b ? null : norm(sub(b.p, a.p));
    if (!forward) forward = norm(sub((after || sample).p, (after ? sample : before).p));
    let up = norm(addScaled(sample.up, forward, -dot(sample.up, forward)));
    let right = cross(forward, up);
    if (sample.bank) {
      const c = Math.cos(sample.bank);
      const s = Math.sin(sample.bank);
      const flatRight = right;
      right = sub(mul(right, c), mul(up, s));
      up = add(mul(up, c), mul(flatRight, s));
    }
    sample.forward = forward;
    sample.up = up;
    sample.right = right;
    lowest = Math.min(lowest, sample.p[1] - HALF_ROAD * Math.abs(Math.sin(sample.bank)));
  });
  for (const sample of samples) sample.p[1] += 0.5 - lowest;

  return { code, samples, gates, blocks, ends, lastPiece, level: ends.at(-1)?.level ?? 0 };
}

// Does the road from sample `from` onwards run into an earlier bit of road?
function findClash(samples, from = 0) {
  for (let i = from; i < samples.length; i += 2) {
    const a = samples[i];
    for (let j = 0; j < i; j += 2) {
      const b = samples[j];
      if (a.s - b.s < 24 || a.piece === b.piece) continue;
      if (Math.abs(a.p[1] - b.p[1]) > CLEAR_ABOVE) continue;
      if (Math.hypot(a.p[0] - b.p[0], a.p[2] - b.p[2]) < CLEAR_SIDE) return a;
    }
  }
  return null;
}

// Why can't this piece go on the end? Returns "" if it can.
function whyNot(code, letter) {
  const piece = PIECES[letter];
  const now = layoutTrack(code);
  if (code.length >= MAX_PIECES) return `That's the limit: ${MAX_PIECES} pieces.`;
  if (piece.flat && now.level !== 0) return "Make the road level first.";
  if (Math.abs(now.level + (piece.slope || 0)) > MAX_SLOPE) return "That's as steep as it goes.";
  const next = layoutTrack(code + letter);
  if (findClash(next.samples, now.lastPiece)) return "No room: that would hit the track.";
  return "";
}

// ---- What the car can touch ----
// Triangles are sorted into boxes so the car only checks the ones near it.
class Collider {
  constructor(layout) {
    this.size = 5;
    this.cells = new Map();
    const { samples, blocks } = layout;

    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1];
      const b = samples[i];
      if (b.gap) continue;
      const corner = (s, x, y) => add(addScaled(s.p, s.right, x), mul(s.up, y));
      const road = { normals: true, boost: b.boost };
      for (const side of [-1, 1]) {
        const a0 = a.p;
        const b0 = b.p;
        const a1 = corner(a, side * a.half, 0);
        const b1 = corner(b, side * b.half, 0);
        this.triangle(a0, a1, b1, road, [a.up, a.up, b.up]);
        this.triangle(a0, b1, b0, road, [a.up, b.up, b.up]);
      }
      for (const side of [-1, 1]) {
        if (!(side < 0 ? b.wallL : b.wallR)) continue;
        const inner = (s, y) => corner(s, side * s.half, y);
        const outer = (s, y) => corner(s, side * (s.half + WALL_WIDTH), y);
        this.quad(inner(a, 0), inner(b, 0), inner(b, WALL_HEIGHT), inner(a, WALL_HEIGHT));
        this.quad(inner(a, WALL_HEIGHT), inner(b, WALL_HEIGHT), outer(b, WALL_HEIGHT), outer(a, WALL_HEIGHT));
        this.quad(outer(a, 0), outer(b, 0), outer(b, WALL_HEIGHT), outer(a, WALL_HEIGHT));
      }
    }

    for (const block of blocks) {
      const s = samples[block.sample];
      const at = (x, y, z) => add(addScaled(addScaled(s.p, s.right, x), s.up, y), mul(s.forward, z));
      const { from, to } = block;
      const h = 1.6;
      this.quad(at(from, 0, -0.7), at(to, 0, -0.7), at(to, h, -0.7), at(from, h, -0.7));
      this.quad(at(from, 0, 0.7), at(to, 0, 0.7), at(to, h, 0.7), at(from, h, 0.7));
      this.quad(at(from, 0, -0.7), at(from, 0, 0.7), at(from, h, 0.7), at(from, h, -0.7));
      this.quad(at(to, 0, -0.7), at(to, 0, 0.7), at(to, h, 0.7), at(to, h, -0.7));
      this.quad(at(from, h, -0.7), at(to, h, -0.7), at(to, h, 0.7), at(from, h, 0.7));
    }
  }

  key(x, y, z) {
    return (x + 2000) * 16000000 + (z + 2000) * 4000 + (y + 100);
  }

  quad(a, b, c, d) {
    this.triangle(a, b, c, {});
    this.triangle(a, c, d, {});
  }

  triangle(a, b, c, info, normals) {
    const ab = sub(b, a);
    const ac = sub(c, a);
    const normal = norm(cross(ab, ac));
    const tri = { a, b, c, ab, ac, normal, normals, boost: !!info.boost };
    const pad = 0.9;
    const cell = (n) => Math.floor(n / this.size);
    const low = [0, 1, 2].map((k) => cell(Math.min(a[k], b[k], c[k]) - pad));
    const high = [0, 1, 2].map((k) => cell(Math.max(a[k], b[k], c[k]) + pad));
    for (let x = low[0]; x <= high[0]; x++) {
      for (let y = low[1]; y <= high[1]; y++) {
        for (let z = low[2]; z <= high[2]; z++) {
          const key = this.key(x, y, z);
          const list = this.cells.get(key);
          if (list) list.push(tri);
          else this.cells.set(key, [tri]);
        }
      }
    }
  }

  near(p) {
    const cell = (n) => Math.floor(n / this.size);
    return this.cells.get(this.key(cell(p[0]), cell(p[1]), cell(p[2]))) || [];
  }

  // Shoot a short ray (under 0.9 m) and find the first road or ground it hits.
  ray(from, dir, reach) {
    let best = null;
    if (dir[1] < -0.05) {
      const t = -from[1] / dir[1];
      if (t >= 0 && t < reach) best = { distance: t, normal: [0, 1, 0], grass: true };
    }
    for (const tri of this.near(from)) {
      if (!tri.normals) continue;
      const pv = cross(dir, tri.ac);
      const det = dot(tri.ab, pv);
      if (Math.abs(det) < 1e-9) continue;
      const tv = sub(from, tri.a);
      const u = dot(tv, pv) / det;
      if (u < -0.001 || u > 1.001) continue;
      const qv = cross(tv, tri.ab);
      const v = dot(dir, qv) / det;
      if (v < -0.001 || u + v > 1.001) continue;
      const t = dot(tri.ac, qv) / det;
      if (t < 0 || t >= (best ? best.distance : reach)) continue;
      const [na, nb, nc] = tri.normals;
      const normal = norm(add(add(mul(na, 1 - u - v), mul(nb, u)), mul(nc, v)));
      if (dot(normal, dir) > -0.2) continue;
      best = { distance: t, normal, boost: tri.boost };
    }
    return best;
  }

  // Everything a ball at p is poking into.
  touch(p, radius) {
    const hits = [];
    if (p[1] < radius) hits.push({ normal: [0, 1, 0], depth: radius - p[1], grass: true });
    for (const tri of this.near(p)) {
      const height = dot(sub(p, tri.a), tri.normal);
      if (Math.abs(height) >= radius) continue;
      const closest = closestOnTriangle(p, tri);
      const away = sub(p, closest);
      const distance = len(away);
      if (distance >= radius) continue;
      const normal = distance > 1e-5 ? mul(away, 1 / distance) : tri.normal;
      hits.push({ normal, depth: radius - distance });
    }
    return hits;
  }
}

function closestOnTriangle(p, { a, b, c, ab, ac }) {
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return addScaled(a, ab, d1 / (d1 - d3));
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return addScaled(a, ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    return addScaled(b, sub(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6)));
  }
  const total = 1 / (va + vb + vc);
  return addScaled(addScaled(a, ab, vb * total), ac, vc * total);
}

// ---- The built-in tracks ----
// medals are the gold, silver and bronze times in seconds.
const TRACKS = [
  { name: "Sunday Drive", theme: "meadow", code: "SSrSrSCS)SBSSCSlSlSS(SSCSrSrSBSS", medals: [19.3, 22, 28] },
  { name: "Leapfrog", theme: "meadow", code: "SSBJSS)SJSSCSRSSLSBJSSC(SSJSSCSllSBJSS", medals: [24.2, 27.5, 35] },
  { name: "Cold Loop", theme: "snow", code: "SSBSOSSrrCSS)SBOSSC(SSrrSSCLSSBSOSSS", medals: [24.9, 28.5, 36] },
  { name: "Ski Lift", theme: "snow", code: "SBuuSSddSCSRSNSLCSuSSuSddSSCSrSudSSLSdSSuCSLSSBuddSuSS", medals: [28.2, 32, 41] },
  { name: "Canyon Run", theme: "canyon", code: "SSLSRSBJSSC)SXS)CSBOSS(SSuLLdSCSNSRSSBJSSS", medals: [30.6, 35, 45] },
  { name: "The Big One", theme: "canyon", code: "SSBSOSS)SSJSSC(SXSuuSSddSSCSBSOOSSC)SNSRSSuRRRRdSCSSBJSS(SBSS", medals: [41, 47, 60] },
];
