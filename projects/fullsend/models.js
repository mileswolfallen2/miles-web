// Everything you can see, built from flat-coloured triangles.

// ---- Colours for each kind of place ----
const THEMES = {
  meadow: {
    name: "Meadow",
    sky: "#4fa3d8", horizon: "#d8eedf", ground: ["#7fbf5b", "#76b654", "#88c763"],
    road: ["#4a505f", "#525969"], line: "#f7f4ea", kerb: ["#e2473c", "#f7f4ea"],
    wall: ["#e2473c", "#f7f4ea"], under: "#343845", post: "#b9b3a4",
    tree: ["#2f7d4a", "#3b9152", "#4da35a"], trunk: "#7a5238", hill: ["#5d9f73", "#6cab7c"], cap: null,
    sun: [0.45, 0.8, 0.4], light: [1.12, 1.06, 0.92], shade: [0.46, 0.55, 0.66],
  },
  snow: {
    name: "Snow",
    sky: "#5b8fc4", horizon: "#e6eef6", ground: ["#eef4f9", "#e4edf5", "#f6fafc"],
    road: ["#3c4a66", "#445372"], line: "#ffffff", kerb: ["#f08a1d", "#ffffff"],
    wall: ["#f08a1d", "#fff4e2"], under: "#2a3550", post: "#8d9bb3",
    tree: ["#27645f", "#2f746b", "#dfeaf1"], trunk: "#5b4336", hill: ["#7f9cc0", "#93add0"], cap: "#f4f8fb",
    sun: [-0.55, 0.62, 0.35], light: [1.02, 0.97, 0.9], shade: [0.5, 0.58, 0.72],
  },
  canyon: {
    name: "Canyon",
    sky: "#54428f", horizon: "#ffc08a", ground: ["#c8694a", "#bf6145", "#d27452"],
    road: ["#38325a", "#403a66"], line: "#ffe2b0", kerb: ["#ffc933", "#38325a"],
    wall: ["#ffc933", "#4a3f7a"], under: "#292446", post: "#8d5068",
    tree: ["#4d7f6d", "#5a8f78", "#6b9f82"], trunk: "#4d7f6d", hill: ["#a04b52", "#b0585a"], cap: null,
    sun: [0.75, 0.42, -0.3], light: [1.25, 0.92, 0.68], shade: [0.5, 0.42, 0.62],
  },
};

const colours = new Map();
function rgb(hex) {
  if (!colours.has(hex)) {
    colours.set(hex, [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));
  }
  return colours.get(hex);
}

// The same numbers always give the same "random" result, so trees stay put.
function chance(a, b, c = 0) {
  let n = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// ---- A pile of triangles: position, normal and colour for each corner ----
class Mesh {
  constructor() {
    this.data = [];
  }

  tri(a, b, c, hex, shade = 1) {
    const n = norm(cross(sub(b, a), sub(c, a)));
    const [r, g, bl] = rgb(hex);
    for (const p of [a, b, c]) {
      this.data.push(p[0], p[1], p[2], n[0], n[1], n[2], r * shade, g * shade, bl * shade);
    }
  }

  // Corners go anticlockwise as you look at the front.
  quad(a, b, c, d, hex, shade) {
    this.tri(a, b, c, hex, shade);
    this.tri(a, c, d, hex, shade);
  }

  // A box around `centre`. x, y and z are arrows from the middle to each face.
  box(centre, x, y, z, hex) {
    if (dot(cross(x, y), z) < 0) z = mul(z, -1); // or it would be inside out
    const at = (i, j, k) => add(add(addScaled(centre, x, i), mul(y, j)), mul(z, k));
    this.quad(at(-1, -1, 1), at(1, -1, 1), at(1, 1, 1), at(-1, 1, 1), hex);
    this.quad(at(1, -1, -1), at(-1, -1, -1), at(-1, 1, -1), at(1, 1, -1), hex);
    this.quad(at(1, -1, 1), at(1, -1, -1), at(1, 1, -1), at(1, 1, 1), hex);
    this.quad(at(-1, -1, -1), at(-1, -1, 1), at(-1, 1, 1), at(-1, 1, -1), hex);
    this.quad(at(-1, 1, 1), at(1, 1, 1), at(1, 1, -1), at(-1, 1, -1), hex);
    this.quad(at(-1, -1, -1), at(1, -1, -1), at(1, -1, 1), at(-1, -1, 1), hex);
  }

  cone(base, radius, height, sides, hex, twist = 0) {
    const tip = add(base, [0, height, 0]);
    const rim = (i) => {
      const angle = twist + (i / sides) * Math.PI * 2;
      return add(base, [Math.cos(angle) * radius, 0, -Math.sin(angle) * radius]);
    };
    for (let i = 0; i < sides; i++) this.tri(rim(i), rim(i + 1), tip, hex);
  }

  // Joins up a list of rings, each one a list of points going the same way.
  skin(rings, hexFor, shade) {
    for (let i = 1; i < rings.length; i++) {
      const a = rings[i - 1];
      const b = rings[i];
      for (let j = 0; j < a.length; j++) {
        const k = (j + 1) % a.length;
        this.quad(a[j], a[k], b[k], b[j], hexFor(i - 1, j), shade);
      }
    }
  }

  get array() {
    return new Float32Array(this.data);
  }
}

// ---- The track ----
function buildTrackMesh(layout, themeName) {
  const theme = THEMES[themeName];
  const mesh = new Mesh();
  const { samples, gates, blocks } = layout;
  const on = (s, x, y = 0, z = 0) =>
    add(add(addScaled(s.p, s.right, x), mul(s.up, y)), mul(s.forward, z));

  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    if (b.gap) continue;
    const stripe = Math.floor(b.s / 2.4) % 2;
    const corner = b.wallL || b.wallR;
    const road = b.boost ? theme.road[0] : theme.road[Math.floor(b.s / 9.6) % 2];
    const edge = corner ? theme.kerb[stripe] : theme.line;
    const rim = corner ? 0.7 : 0.3;

    // Five strips across: edge, line, road, line, edge
    const cut = (s) => [-s.half, -s.half + rim, 0, s.half - rim, s.half];
    const ca = cut(a);
    const cb = cut(b);
    const paint = [edge, road, road, edge];
    for (let k = 0; k < 4; k++) {
      mesh.quad(on(a, ca[k]), on(a, ca[k + 1]), on(b, cb[k + 1]), on(b, cb[k]), paint[k]);
    }

    // The slab underneath
    const deep = -0.55;
    mesh.quad(on(a, a.half, deep), on(a, -a.half, deep), on(b, -b.half, deep), on(b, b.half, deep), theme.under);
    for (const side of [-1, 1]) {
      const top = [on(a, side * a.half), on(b, side * b.half)];
      const low = [on(a, side * a.half, deep), on(b, side * b.half, deep)];
      if (side > 0) mesh.quad(low[0], low[1], top[1], top[0], theme.under);
      else mesh.quad(low[1], low[0], top[0], top[1], theme.under);
    }

    for (const side of [-1, 1]) {
      if (!(side < 0 ? b.wallL : b.wallR)) continue;
      const colour = theme.wall[Math.floor(b.s / 4.8) % 2];
      const ring = (s) => {
        const near = side * s.half;
        const far = side * (s.half + WALL_WIDTH);
        return [on(s, near), on(s, near, WALL_HEIGHT), on(s, far, WALL_HEIGHT), on(s, far, deep)];
      };
      const ra = ring(a);
      const rb = ring(b);
      for (let k = 0; k < 3; k++) {
        if (side > 0) mesh.quad(ra[k], ra[k + 1], rb[k + 1], rb[k], colour);
        else mesh.quad(rb[k], rb[k + 1], ra[k + 1], ra[k], colour);
      }
      // Close off the ends
      const before = samples[i - 1];
      const after = samples[i + 1];
      const has = (s) => s && (side < 0 ? s.wallL : s.wallR);
      if (!has(before)) {
        if (side > 0) mesh.quad(ra[0], ra[3], ra[2], ra[1], colour);
        else mesh.quad(ra[3], ra[0], ra[1], ra[2], colour);
      }
      if (!has(after)) {
        if (side > 0) mesh.quad(rb[3], rb[0], rb[1], rb[2], colour);
        else mesh.quad(rb[0], rb[3], rb[2], rb[1], colour);
      }
    }

    // Fill in the ends of the road at jumps
    const next = samples[i + 1];
    if (!next || next.gap) {
      mesh.quad(on(b, -b.half, deep), on(b, -b.half), on(b, b.half), on(b, b.half, deep), theme.kerb[0]);
    }
    if (a.gap || i === 1) {
      mesh.quad(on(a, -a.half, deep), on(a, a.half, deep), on(a, a.half), on(a, -a.half), theme.kerb[0]);
    }

    // Arrows on boosts
    if (b.boost && Math.round(b.s / SAMPLE_GAP) % 3 === 0) {
      const w = 3.4;
      const y = 0.05;
      for (const side of [-1, 1]) {
        const p = [on(b, 0, y, 1.6), on(b, side * w, y, -0.6), on(b, side * w, y, -1.9), on(b, 0, y, 0.3)];
        if (side > 0) mesh.quad(p[0], p[3], p[2], p[1], "#ffd42e");
        else mesh.quad(p[0], p[1], p[2], p[3], "#ffd42e");
      }
    }
  }

  for (const block of blocks) {
    const s = samples[block.sample];
    const parts = 5;
    for (let i = 0; i < parts; i++) {
      const wide = (block.to - block.from) / parts;
      const x = block.from + wide * (i + 0.5);
      mesh.box(on(s, x, 0.8), mul(s.right, wide / 2), mul(s.up, 0.8), mul(s.forward, 0.7), theme.wall[i % 2]);
    }
  }

  for (const gate of gates) addGate(mesh, samples[gate.sample], gate.type, on, theme);
  addPosts(mesh, samples, theme);
  return mesh;
}

function addGate(mesh, s, type, on, theme) {
  const wide = HALF_ROAD + 0.9;
  const leg = { start: "#f7f4ea", checkpoint: "#1f9fd6", finish: "#f7f4ea" }[type];
  for (const side of [-1, 1]) {
    mesh.box(on(s, side * wide, 3), mul(s.right, 0.28), mul(s.up, 3.6), mul(s.forward, 0.28), leg);
  }
  const cells = 16;
  const rows = 2;
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < rows; j++) {
      const w = (wide * 2 + 0.56) / cells;
      const x = -wide - 0.28 + w * (i + 0.5);
      let hex = "#1f9fd6";
      if (type === "finish") hex = (i + j) % 2 ? "#22242c" : "#f7f4ea";
      if (type === "start") hex = "#3fae5a";
      if (type === "checkpoint" && j === 1) hex = "#f7f4ea";
      mesh.box(on(s, x, 6 + j * 0.75), mul(s.right, w / 2), mul(s.up, 0.375), mul(s.forward, 0.3), hex);
    }
  }
  // Paint the road under it
  const deep = type === "finish" ? 2 : 1;
  for (let i = 0; i < 11; i++) {
    for (let j = 0; j < deep; j++) {
      if (type === "finish" && (i + j) % 2) continue;
      const x = -HALF_ROAD + i;
      const z = j - deep / 2;
      const hex = type === "checkpoint" ? "#1f9fd6" : "#f7f4ea";
      const inset = type === "finish" ? 1 : 0.35;
      mesh.quad(on(s, x, 0.04, z), on(s, x + 1, 0.04, z), on(s, x + 1, 0.04, z + inset), on(s, x, 0.04, z + inset), hex);
    }
  }
}

// Legs that hold the road up, wherever there's nothing in the way
function addPosts(mesh, samples, theme) {
  let last = -99;
  for (let i = 2; i < samples.length; i++) {
    const s = samples[i];
    if (s.s - last < 13 || s.p[1] < 2.2 || s.up[1] < 0.8 || s.gap || samples[i + 1]?.gap) continue;
    const blocked = samples.some(
      (other) => other.p[1] < s.p[1] - 2 && Math.hypot(other.p[0] - s.p[0], other.p[2] - s.p[2]) < 8,
    );
    if (blocked) continue;
    last = s.s;
    const height = (s.p[1] - 0.5) / 2;
    const flat = norm([s.forward[0], 0, s.forward[2]]);
    const right = cross(flat, [0, 1, 0]);
    mesh.box([s.p[0], height, s.p[2]], mul(right, 0.9), [0, height, 0], mul(flat, 0.6), theme.post);
  }
}

// ---- Ground, trees, hills and clouds ----
function buildScenery(layout, themeName, clouds = 16) {
  const theme = THEMES[themeName];
  const mesh = new Mesh();
  const { samples } = layout;
  const xs = samples.map((s) => s.p[0]);
  const zs = samples.map((s) => s.p[2]);
  const box = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const centre = [(box[0] + box[1]) / 2, 0, (box[2] + box[3]) / 2];

  // Which bits of land are close to the road?
  const spot = 12;
  const busy = new Set();
  for (const s of samples) {
    if (s.p[1] > 22) continue;
    const x = Math.floor(s.p[0] / spot);
    const z = Math.floor(s.p[2] / spot);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) busy.add(`${x + i},${z + j}`);
  }

  const tile = 34;
  const edge = 620;
  const from = (n) => Math.floor((n - edge) / tile);
  const to = (n) => Math.ceil((n + edge) / tile);
  for (let x = from(box[0]); x < to(box[1]); x++) {
    for (let z = from(box[2]); z < to(box[3]); z++) {
      const p = (i, j) => [(x + i) * tile, 0, (z + j) * tile];
      const pick = (k) => theme.ground[Math.floor(chance(x, z, k) * 3)];
      if ((x + z) % 2) {
        mesh.tri(p(0, 1), p(1, 1), p(1, 0), pick(1));
        mesh.tri(p(0, 1), p(1, 0), p(0, 0), pick(2));
      } else {
        mesh.tri(p(0, 1), p(1, 1), p(0, 0), pick(1));
        mesh.tri(p(1, 1), p(1, 0), p(0, 0), pick(2));
      }
    }
  }

  const wood = 13;
  const reach = 130;
  for (let x = Math.floor((box[0] - reach) / wood); x * wood < box[1] + reach; x++) {
    for (let z = Math.floor((box[2] - reach) / wood); z * wood < box[3] + reach; z++) {
      // Trees grow in clumps
      const clump = chance(Math.floor(x / 4), Math.floor(z / 4), 7);
      if (chance(x, z, 1) > clump * clump * 0.75) continue;
      const p = [(x + chance(x, z, 2)) * wood, 0, (z + chance(x, z, 3)) * wood];
      if (busy.has(`${Math.floor(p[0] / spot)},${Math.floor(p[2] / spot)}`)) continue;
      if (themeName === "canyon") addCanyonThing(mesh, p, x, z, theme);
      else addTree(mesh, p, x, z, theme);
    }
  }

  const ring = Math.max(box[1] - box[0], box[3] - box[2]) / 2 + 330;
  for (let i = 0; i < 26; i++) {
    const angle = (i / 26) * Math.PI * 2 + chance(i, 1) * 0.16;
    const far = ring + chance(i, 2) * 170;
    const p = add(centre, [Math.cos(angle) * far, -2, Math.sin(angle) * far]);
    const height = 45 + chance(i, 3) * 85;
    const wide = 65 + chance(i, 4) * 55;
    const hex = theme.hill[i % 2];
    if (themeName === "canyon") addMesa(mesh, p, wide * 0.7, height * 0.75, hex, i);
    else {
      mesh.cone(p, wide, height, 7, hex, i);
      if (theme.cap) mesh.cone(add(p, [0, height * 0.62, 0]), wide * 0.4, height * 0.4, 7, theme.cap, i);
    }
  }

  for (let i = 0; i < clouds; i++) {
    const angle = chance(i, 11) * Math.PI * 2;
    const far = 90 + chance(i, 12) * ring;
    const p = add(centre, [Math.cos(angle) * far, 105 + chance(i, 13) * 50, Math.sin(angle) * far]);
    addCloud(mesh, p, i);
  }
  const size = Math.max(60, Math.hypot(box[1] - box[0], box[3] - box[2]) / 2);
  return { mesh, centre, size };
}

function addTree(mesh, p, x, z, theme) {
  const size = 0.8 + chance(x, z, 4) * 0.9;
  const twist = chance(x, z, 5) * 6;
  const hex = theme.tree[Math.floor(chance(x, z, 6) * 3)];
  mesh.box(add(p, [0, 0.8 * size, 0]), [0.3 * size, 0, 0], [0, 0.8 * size, 0], [0, 0, 0.3 * size], theme.trunk);
  mesh.cone(add(p, [0, 1.5 * size, 0]), 2.5 * size, 4 * size, 6, hex, twist);
  mesh.cone(add(p, [0, 3.7 * size, 0]), 1.8 * size, 3.6 * size, 6, hex, twist + 0.5);
}

function addCanyonThing(mesh, p, x, z, theme) {
  const kind = chance(x, z, 4);
  const size = 0.8 + chance(x, z, 5) * 1.1;
  if (kind < 0.55) {
    // Cactus
    const hex = theme.tree[Math.floor(chance(x, z, 6) * 3)];
    const part = (px, py, w, h) =>
      mesh.box(add(p, [px * size, py * size, 0]), [w * size, 0, 0], [0, h * size, 0], [0, 0, w * size], hex);
    part(0, 1.9, 0.38, 1.9);
    part(0.75, 1.7, 0.4, 0.24);
    part(1.05, 2.4, 0.26, 0.9);
    if (kind < 0.3) {
      part(-0.75, 1.2, 0.4, 0.24);
      part(-1.05, 1.8, 0.26, 0.8);
    }
  } else {
    addMesa(mesh, p, 1.6 * size, 1.8 * size, theme.hill[x & 1], x * 7 + z);
  }
}

function addMesa(mesh, p, radius, height, hex, seed) {
  const sides = 7;
  const ring = (wide, y, k) =>
    Array.from({ length: sides }, (_, i) => {
      const angle = seed - (i / sides) * Math.PI * 2;
      const r = wide * (0.85 + chance(seed, i, k) * 0.3);
      return add(p, [Math.cos(angle) * r, y, Math.sin(angle) * r]);
    });
  const top = ring(radius * 0.62, height, 1);
  mesh.skin([ring(radius, 0, 2), ring(radius * 0.72, height * 0.55, 3), top], () => hex);
  for (let i = 1; i < sides - 1; i++) mesh.tri(top[0], top[i], top[i + 1], hex);
}

function addCloud(mesh, p, seed) {
  for (let i = 0; i < 4; i++) {
    const w = 11 + chance(seed, i, 1) * 12;
    const h = 3 + chance(seed, i, 2) * 4;
    const at = add(p, [(i - 1.5) * 13, chance(seed, i, 3) * 3, chance(seed, i, 4) * 14]);
    const ring = (r, y) =>
      Array.from({ length: 6 }, (_, k) => {
        const angle = seed + i - (k / 6) * Math.PI * 2;
        return add(at, [Math.cos(angle) * r, y, Math.sin(angle) * r * 0.75]);
      });
    const low = ring(w * 0.8, -h * 0.5);
    const top = ring(w * 0.55, h);
    mesh.skin([low, ring(w, h * 0.2), top], () => "#ffffff", 1.25);
    for (let k = 1; k < 5; k++) {
      mesh.tri(top[0], top[k], top[k + 1], "#ffffff");
      mesh.tri(low[0], low[k + 1], low[k], "#ffffff", 1.25);
    }
  }
}

// ---- The car ----
function buildCarMesh(paint = "#ef3e36", trim = "#fff6e6") {
  const mesh = new Mesh();
  const dark = "#23252f";
  const glass = "#2b3a55";
  // Rings from nose to tail: [z, bottom width, bottom y, top width, top y]
  const body = [
    [-2.12, 0.6, -0.08, 0.55, 0.06],
    [-1.85, 0.82, -0.16, 0.74, 0.18],
    [-0.75, 0.9, -0.18, 0.8, 0.36],
    [0.4, 0.94, -0.18, 0.84, 0.44],
    [1.6, 0.94, -0.16, 0.84, 0.52],
    [2.05, 0.8, 0.04, 0.78, 0.48],
  ];
  // Each ring has a stripe down the middle of the top.
  const ring = ([z, w, y, tw, ty]) => [
    [-w, y, z], [w, y, z], [tw, ty, z], [0.24, ty + 0.03, z], [-0.24, ty + 0.03, z], [-tw, ty, z],
  ];
  const rings = body.map(ring);
  mesh.skin(rings, (i, j) => (j === 0 ? dark : j === 3 ? trim : paint));
  const cap = (r, hex, flip) => {
    for (let i = 1; i < 5; i++) {
      if (flip) mesh.tri(r[0], r[i + 1], r[i], hex);
      else mesh.tri(r[0], r[i], r[i + 1], hex);
    }
  };
  cap(rings[0], dark, true);
  cap(rings.at(-1), dark, false);

  const cabin = [
    [-0.72, 0.62, 0.36, 0.56, 0.38],
    [0.0, 0.7, 0.4, 0.52, 0.86],
    [0.75, 0.7, 0.44, 0.52, 0.88],
    [1.5, 0.6, 0.48, 0.5, 0.54],
  ].map(([z, w, y, tw, ty]) => [[-w, y, z], [w, y, z], [tw, ty, z], [-tw, ty, z]]);
  mesh.skin(cabin, (i, j) => (i === 1 && j === 2 ? paint : glass));

  const box = (x, y, z, w, h, d, hex) => mesh.box([x, y, z], [w, 0, 0], [0, h, 0], [0, 0, d], hex);
  box(0, 0.96, 1.9, 0.98, 0.04, 0.24, paint);
  for (const side of [-1, 1]) {
    box(side * 0.6, 0.72, 1.86, 0.05, 0.22, 0.12, dark);
    box(side * 0.98, 0.92, 1.9, 0.04, 0.14, 0.28, trim);
    box(side * 0.56, 0.12, -1.98, 0.17, 0.05, 0.08, "#fffbe0");
    box(side * 0.55, 0.34, 2.05, 0.2, 0.06, 0.04, "#ff8a5c");
  }
  return mesh;
}

function buildWheelMesh() {
  const mesh = new Mesh();
  const sides = 12;
  const half = 0.17;
  const at = (i, x, r) => {
    const angle = (i / sides) * Math.PI * 2;
    return [x, Math.cos(angle) * r, Math.sin(angle) * r];
  };
  for (let i = 0; i < sides; i++) {
    const r = WHEEL_RADIUS;
    mesh.quad(at(i, half, r), at(i, -half, r), at(i + 1, -half, r), at(i + 1, half, r), "#22242c");
    for (const side of [-1, 1]) {
      const x = side * half;
      const rim = i % 3 ? "#e9e4d8" : "#7d8290";
      const a = [at(i, x, r), at(i + 1, x, r), at(i + 1, x, r * 0.62), at(i, x, r * 0.62)];
      const b = [at(i, x, r * 0.62), at(i + 1, x, r * 0.62), [x, 0, 0]];
      if (side > 0) {
        mesh.quad(...a, "#22242c");
        mesh.tri(...b, rim);
      } else {
        mesh.quad(...a.reverse(), "#22242c");
        mesh.tri(...b.reverse(), rim);
      }
    }
  }
  return mesh;
}
