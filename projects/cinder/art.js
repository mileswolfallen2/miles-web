// All the pixel art. Sprites are drawn in text, and the rock, sky and mountains
// are painted by code, so there are no image files.

const VIEW_W = 320, VIEW_H = 180;

const THEMES = {
  dusk: {
    sky: ["#231a47", "#3b2660", "#6b3576", "#a94a7c", "#e07a7c", "#ffb58a", "#ffd9a8"],
    hills: [["#8d4b82", "#c0708f"], ["#5a3672", "#83508a"], ["#372553", "#50386f"]],
    rock: ["#252145", "#322d5b", "#423c74", "#575092", "#8f8ccb"],
    cap: ["#ffffff", "#dce7ff", "#a4b3e6"],
    spike: ["#ffffff", "#9fe4f7", "#4a86c0"],
    tree: ["#2c2750", "#3d3768", "#b9c6ee"], glow: "#ff9a4a", ink: "#17122e",
  },
  cave: {
    sky: ["#0b0919", "#0f0d26", "#141433", "#191d42", "#1c2a50", "#1b3658"],
    hills: [["#1f2850", "#2b3768"], ["#191d40", "#232a55"], ["#120f2a", "#1c1840"]],
    rock: ["#180f2e", "#251842", "#34225a", "#4a3278", "#8258b8"],
    cap: ["#b4ffe4", "#4fd6b6", "#27868a"],
    spike: ["#ffd3f1", "#f068b8", "#8d2a7d"],
    tree: ["#1d4a63", "#2f8c98", "#8ff5e0"], glow: "#5ff0d0", ink: "#0a0716",
  },
  aurora: {
    sky: ["#050920", "#081130", "#0c1c42", "#122b56", "#1b416c", "#2a5f80"],
    hills: [["#1d4468", "#4b86a8"], ["#15304f", "#2f5b80"], ["#0d1d38", "#1c3557"]],
    rock: ["#121c36", "#1b2a49", "#273d62", "#38557f", "#74a3cf"],
    cap: ["#ffffff", "#d2f1ff", "#86bfe6"],
    spike: ["#ffffff", "#ffc0dc", "#c4508f"],
    tree: ["#14263f", "#1f3a58", "#a8dcf5"], glow: "#ffb05a", ink: "#070c1c",
  },
  crater: {
    sky: ["#1a0a1c", "#2b0f25", "#47162c", "#6e2130", "#a13a30", "#d8642f", "#f79a3e"],
    hills: [["#6a2434", "#c8542f"], ["#421a2e", "#8a3431"], ["#260f22", "#4d1f2d"]],
    rock: ["#1b1220", "#2a1c2e", "#3b283c", "#513850", "#96708a"],
    cap: ["#fff0dc", "#d3b3ab", "#8c6a73"],
    spike: ["#ffffff", "#d4b4ff", "#7446c4"],
    tree: ["#1f111f", "#36202f", "#8a4a48"], glow: "#ff7a3a", ink: "#12080f",
  },
};

const canvasOf = (w, h) => {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  g.imageSmoothingEnabled = false;
  return [c, g];
};
const rgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

// The same "random" number every time for the same spot
function noise(x, y = 0, seed = 0) {
  let n = (x * 374761393 + y * 668265263 + seed * 1274126177) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// ---- Sprites ----

function sprite(rows, colors) {
  const [c, g] = canvasOf(rows[0].length, rows.length);
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (!colors[ch]) return;
    g.fillStyle = colors[ch];
    g.fillRect(x, y, 1, 1);
  }));
  return c;
}
function flipped(c) {
  const [f, g] = canvasOf(c.width, c.height);
  g.translate(c.width, 0); g.scale(-1, 1); g.drawImage(c, 0, 0);
  return f;
}
function tinted(c, color) {
  const [t, g] = canvasOf(c.width, c.height);
  g.drawImage(c, 0, 0);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
  return t;
}

const FUR = { o: "#2b1530", r: "#ea6c34", d: "#b8432c", e: "#ffb48c", w: "#fff2de", k: "#2b1530", c: "#3aa0a8", s: "#23697f", y: "#ffd56b", b: "#5b2f3d" };
const HEAD = [
  "..oo.....oo...",
  "..oeo...oeo...",
  "..orroooorro..",
  "..orrrrrrrro..",
  ".orrrrrrrrrro.",
  ".orrrrkrrkrro.",
  ".odrrwkwwkwwo.",
  ".oodwwwwwwwo..",
];
const BLINK = [...HEAD.slice(0, 5), ".orrrrrrrrrro.", ".odrrwkwwkwwo.", HEAD[7]];
const COAT = ["..oosyyyyyo...", "...oscccco....", "...osscccco..."];
const REACH = ["..oosyyyyyooo.", "...oscccccdo..", "...osscccooo.."];
const FOX_FRAMES = {
  idle: [...HEAD, ...COAT, "...obbobbo....", "...obo.obo...."],
  blink: [...BLINK, ...COAT, "...obbobbo....", "...obo.obo...."],
  run0: [...HEAD, ...COAT, "..obbo.obbo...", "..oo.....oo..."],
  run1: [...HEAD, ...COAT, "...obbbbo.....", "....obbo......"],
  run2: [...HEAD, ...COAT, "...obbobbo....", "..oo...obo...."],
  run3: [...HEAD, ...COAT, "....obbbo.....", "....ooobbo...."],
  jump: [...HEAD, ...COAT, "...obboobo....", "...oo...oo...."],
  fall: [...HEAD, ...REACH.slice(0, 1), ...COAT.slice(1), "..obo..obbo...", "..oo....oo...."],
  dash: [...HEAD, ...REACH.slice(0, 2), COAT[2], ".obbobbo......", ".oo.oo........"],
  climb0: [...HEAD, ...REACH, "...obbobbo....", "...oo..obo...."],
  climb1: [...HEAD, REACH[0], COAT[1], REACH[2], "...obobbo.....", "...oboooo....."],
};
const FOX = {};
for (const [name, rows] of Object.entries(FOX_FRAMES)) {
  const right = sprite(rows, FUR), left = flipped(right);
  FOX[name] = { 1: right, "-1": left, ghost: { 1: tinted(right, "#ffffff"), "-1": tinted(left, "#ffffff") } };
}
const TAIL = {
  lit: ["#c9302c", "#ff7a2e", "#ffcf57", "#fff6cf"],
  spent: ["#23508f", "#3f97dc", "#8fdcff", "#eafcff"],
};

const CRYSTAL = sprite([
  "....oo....",
  "...owwo...",
  "..owyyao..",
  ".owyyaaao.",
  "owyyaaaado",
  "owyaaaaddo",
  ".oaaaaddo.",
  "..oaaddo..",
  "...oddo...",
  "....oo....",
], { o: "#5a1f1a", w: "#fff8d8", y: "#ffd957", a: "#ff9a35", d: "#d9512a" });
const CRYSTAL_GONE = sprite([
  "....aa....",
  "...a..a...",
  "..a....a..",
  ".a......a.",
  "a........a",
  "a........a",
  ".a......a.",
  "..a....a..",
  "...a..a...",
  "....aa....",
], { a: "#b98a6a" });
const BERRY = sprite([
  "...gg.gg...",
  "..gGGgGGg..",
  "...oGGGo...",
  "..orrrrro..",
  ".orwrrrrro.",
  ".orrryrrdo.",
  ".oryrrrydo.",
  "..orrrrdo..",
  "..ooryddo..",
  "....odo....",
  ".....o.....",
], { g: "#1f6b4a", G: "#5fcf7a", o: "#5c1230", r: "#f0365a", d: "#b01e4c", w: "#ffd0d0", y: "#ffd45a" });
const COIL = { o: "#3a1a2e", r: "#ff4f6d", R: "#b3274d", y: "#ffe27a", w: "#e8ecff", g: "#8f95c4" };
const SPRING_UP = sprite(["oooooooooo", "oyyyyyyyyo", "orrrrrrrro", "oRRRRRRRRo", ".owoooowo.", "..owggwo..", "..ogwwgo..", ".ogoooogo.", "oooooooooo"], COIL);
const SPRING_FLAT = sprite(["oooooooooo", "oyyyyyyyyo", "orrrrrrrro", "ogwggggwgo", "oooooooooo"], COIL);
const LOGS = sprite([
  "...oooo....",
  "..obbbboo..",
  "oobbooobboo",
  "obbyobbbyyo",
  ".oooooooooo",
], { o: "#2b1530", b: "#8a5236", y: "#d99a5b" });

// ---- Letters ----

// Each digit is one row of three pixels, read as binary
const SMALL = {
  A: 25755, B: 65656, C: 34443, D: 65556, E: 74647, F: 74644, G: 34553, H: 55755, I: 72227, J: 11152, K: 55655, L: 44447,
  O: 25552, P: 65644, Q: 25563, R: 65655, S: 34216, T: 72222, U: 55557, V: 55552, X: 55255, Y: 55222, Z: 71247,
  0: 75557, 1: 26227, 2: 61247, 3: 61216, 4: 55711, 5: 74616, 6: 34757, 7: 71122, 8: 75757, 9: 75716,
  ".": 2, ",": 24, ":": 2020, "!": 22202, "?": 61202, "-": 700, "+": 2720, "/": 11244, "'": 22000, "(": 12221, ")": 42224, "%": 51245, " ": 0,
};
const GLYPHS = {
  M: ["#...#", "##.##", "#.#.#", "#...#", "#...#"], W: ["#...#", "#...#", "#.#.#", "##.##", "#...#"], N: ["#..#", "##.#", "#.##", "#..#", "#..#"],
  "→": ["..#..", "...#.", "#####", "...#.", "..#.."], "←": ["..#..", ".#...", "#####", ".#...", "..#.."],
  "↑": ["..#..", ".###.", "#.#.#", "..#..", "..#.."], "↓": ["..#..", "..#..", "#.#.#", ".###.", "..#.."],
};
for (const [ch, n] of Object.entries(SMALL)) GLYPHS[ch] = [...String(n).padStart(5, "0")].map((d) => [4, 2, 1].map((b) => (d & b ? "#" : ".")).join(""));

const textWidth = (s) => [...s].reduce((w, ch) => w + (GLYPHS[ch] || GLYPHS["?"])[0].length + 1, -1);
const textCache = new Map();
function textImage(s, color, edge) {
  const key = s + color + edge;
  let c = textCache.get(key);
  if (c) return c;
  if (textCache.size > 400) textCache.clear();
  const [base, g] = canvasOf(textWidth(s) + 2, 7);
  let x = 1;
  g.fillStyle = color;
  for (const ch of s) {
    const rows = GLYPHS[ch] || GLYPHS["?"];
    rows.forEach((row, y) => [...row].forEach((p, i) => p === "#" && g.fillRect(x + i, y + 1, 1, 1)));
    x += rows[0].length + 1;
  }
  c = base;
  if (edge) {
    const dark = tinted(base, edge);
    let o;
    [c, o] = canvasOf(base.width, 7);
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) o.drawImage(dark, dx, dy);
    o.drawImage(base, 0, 0);
  }
  textCache.set(key, c);
  return c;
}
// align: 0 left, 0.5 centre, 1 right
function drawText(g, s, x, y, color = "#fff", { align = 0, edge = "", scale = 1 } = {}) {
  s = String(s).toUpperCase();
  const c = textImage(s, color, edge);
  g.drawImage(c, Math.round(x - (c.width - 2) * scale * align) - scale, Math.round(y) - scale, c.width * scale, c.height * scale);
}

const BIG = {
  C: [".#####.", "#######", "##...##", "##.....", "##.....", "##...##", "#######", ".#####."],
  I: ["####", "####", ".##.", ".##.", ".##.", ".##.", "####", "####"],
  N: ["##...##", "###..##", "####.##", "#######", "##.####", "##..###", "##...##", "##...##"],
  D: ["######.", "#######", "##...##", "##...##", "##...##", "##...##", "#######", "######."],
  E: ["#######", "#######", "##.....", "#####..", "#####..", "##.....", "#######", "#######"],
  R: ["######.", "#######", "##...##", "##...##", "######.", "#####..", "##.###.", "##..###"],
  S: [".######", "#######", "##.....", "######.", ".######", ".....##", "#######", "######."],
  U: ["##...##", "##...##", "##...##", "##...##", "##...##", "##...##", "#######", ".#####."],
  M: ["##....##", "###..###", "########", "########", "##.##.##", "##....##", "##....##", "##....##"],
  T: ["########", "########", "...##...", "...##...", "...##...", "...##...", "...##...", "...##..."],
};
function logo(word, colors, edge, scale) {
  const w = [...word].reduce((n, ch) => n + BIG[ch][0].length + 1, -1);
  const [c, g] = canvasOf((w + 2) * scale, 11 * scale);
  for (const [dx, dy, main] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1], [-1, 1], [0, 2], [1, 2], [-1, 2], [0, 0, true]]) {
    let x = 1;
    for (const ch of word) {
      BIG[ch].forEach((row, y) => [...row].forEach((p, i) => {
        if (p !== "#") return;
        for (let sy = 0; sy < scale; sy++) {
          g.fillStyle = main ? colors[Math.min(colors.length - 1, Math.floor(((y * scale + sy) / (8 * scale)) * colors.length))] : edge;
          g.fillRect((x + i + dx) * scale, (y + 1 + dy) * scale + sy, scale, 1);
        }
      }));
      x += BIG[ch][0].length + 1;
    }
  }
  return c;
}

// ---- Light ----

const glowCache = new Map();
function drawGlow(g, x, y, r, color, strength = 1) {
  const key = r + color;
  let c = glowCache.get(key);
  if (!c) {
    let q;
    [c, q] = canvasOf(r * 2, r * 2);
    const [R, G, B] = rgb(color);
    const img = q.createImageData(r * 2, r * 2);
    for (let py = 0; py < r * 2; py++) for (let px = 0; px < r * 2; px++) {
      const d = 1 - Math.hypot(px - r + 0.5, py - r + 0.5) / r;
      if (d <= 0) continue;
      // Banded and dithered, so it still looks like pixel art
      const band = Math.floor(d * 5 + (((px + py) & 1) ? 0.25 : -0.25));
      img.data.set([R, G, B, Math.max(0, band) * 13], (py * r * 2 + px) * 4);
    }
    q.putImageData(img, 0, 0);
    glowCache.set(key, c);
  }
  g.globalAlpha = strength;
  g.globalCompositeOperation = "lighter";
  g.drawImage(c, Math.round(x - r), Math.round(y - r));
  g.globalCompositeOperation = "source-over";
  g.globalAlpha = 1;
}

// ---- Sky and mountains ----

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function paintSky(colors) {
  const [c, g] = canvasOf(VIEW_W, VIEW_H);
  const img = g.createImageData(VIEW_W, VIEW_H), cs = colors.map(rgb);
  for (let y = 0; y < VIEW_H; y++) for (let x = 0; x < VIEW_W; x++) {
    const v = (y / VIEW_H) * (cs.length - 1), i = Math.floor(v), f = v - i;
    // Mostly flat bands, dithered only where two meet
    const k = Math.max(0, Math.min(1, (f - 0.5) * 2.2 + 0.5));
    const pick = k > (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16 ? i + 1 : i;
    img.data.set([...cs[Math.min(pick, cs.length - 1)], 255], (y * VIEW_W + x) * 4);
  }
  g.putImageData(img, 0, 0);
  return c;
}

const HILL_W = 480, HILL_H = 220;
function paintHills(theme, name, layer) {
  const [c, g] = canvasOf(HILL_W, HILL_H);
  const [base, light] = theme.hills[layer];
  const cave = name === "cave";
  const tall = [70, 52, 40][layer], start = [70, 98, 124][layer], peaks = [5, 7, 9][layer];
  const line = [];
  for (let x = 0; x < HILL_W; x++) { // joined-up slopes between random peaks and dips, wrapping round
    const at = (x / HILL_W) * peaks * 2, i = Math.floor(at), f = at - i;
    const point = (n) => { n %= peaks * 2; return (n % 2 ? 0.75 : 0) + noise(n, layer, 7) * (n % 2 ? 0.25 : 0.4); };
    line.push(start + Math.round(tall * (point(i) * (1 - f) + point(i + 1) * f)) + Math.round(noise(x >> 2, layer, 3) * 3));
  }
  for (let x = 0; x < HILL_W; x++) {
    const y = line[x], up = line[(x + 6) % HILL_W] < line[(x + HILL_W - 6) % HILL_W];
    g.fillStyle = base;
    g.fillRect(x, y, 1, HILL_H - y);
    g.fillStyle = light;
    if (cave) {
      g.fillRect(x, y, 1, 1);
      const drip = Math.max(0, Math.round(Math.abs(((x * (layer + 2)) / 14) % 6 - 3) * (noise(Math.floor((x * (layer + 2)) / 84), layer) * 22 - 4)));
      g.fillStyle = base;
      g.fillRect(x, 0, 1, 10 + layer * -2 + drip);
    } else {
      const snow = Math.max(0, start + tall * 0.55 - y) * (up ? 0.8 : 0.35) + noise(x >> 1, layer, 9) * 5;
      g.fillRect(x, y, 1, Math.max(1, Math.round(snow)));
    }
  }
  if (!cave && layer === 2) for (let i = 0; i < 46; i++) { // a line of far-off pines
    const x = Math.floor(noise(i, 1, 21) * HILL_W), h = 8 + Math.floor(noise(i, 2, 21) * 9);
    g.fillStyle = base;
    for (let y = 0; y < h; y++) { const w = Math.floor((y / h) * 4 + (y % 3) * 0.7); g.fillRect(x - w, line[x] - h + 2 + y, w * 2 + 1, 1); }
  }
  if (cave) for (let i = 0; i < 9; i++) { // glowing crystals growing from the floor
    const x = Math.floor(noise(i, layer, 31) * HILL_W), h = 6 + Math.floor(noise(i, layer, 32) * 10);
    g.fillStyle = ["#24507a", "#2a5f86", "#1f3f66"][layer];
    for (let y = 0; y < h; y++) g.fillRect(x - (y > 2 ? 1 : 0) - (y > h - 4 ? 1 : 0), line[x] - h + y + 2, y > 2 ? 4 : 2, 1);
    g.fillStyle = ["#3f86a8", "#4aa6b8", "#33688c"][layer];
    g.fillRect(x, line[x] - h + 3, 1, h - 2);
  }
  return c;
}

const backdrops = {};
function backdrop(name) {
  return (backdrops[name] ||= { sky: paintSky(THEMES[name].sky), hills: [0, 1, 2].map((i) => paintHills(THEMES[name], name, i)) });
}

function drawBackdrop(g, name, cx, cy, t) {
  const b = backdrop(name);
  g.drawImage(b.sky, 0, 0);
  const stars = { dusk: 34, cave: 0, aurora: 90, crater: 20 }[name];
  for (let i = 0; i < stars; i++) {
    const x = Math.floor(noise(i, 1, 50) * VIEW_W), y = Math.floor(noise(i, 2, 50) * (name === "aurora" ? 110 : 55));
    const on = Math.sin(t * (0.6 + noise(i, 3, 50) * 2) + i);
    if (on < -0.75) continue;
    g.fillStyle = on > 0.6 ? "#ffffff" : name === "aurora" ? "#8fb8dc" : "#c79ac0";
    g.fillRect(x, y, 1, 1);
    if (on > 0.93 && i % 7 === 0) { g.fillRect(x - 1, y, 3, 1); g.fillRect(x, y - 1, 1, 3); }
  }
  if (name === "dusk") { // a low sun
    g.fillStyle = "#ffe9bd";
    for (let y = -15; y <= 15; y++) { const w = Math.floor(Math.sqrt(240 - y * y)); if (!(y > 4 && y % 4 === 0)) g.fillRect(140 - w, 96 + y - Math.round(cy * 0.03), w * 2, 1); }
  }
  if (name === "aurora") {
    g.globalCompositeOperation = "lighter";
    for (const [k, color] of [[0, [40, 200, 150]], [1, [120, 80, 210]]]) for (let x = 0; x < VIEW_W; x += 2) {
      const u = x + cx * 0.05 + k * 90;
      const y = 44 + k * 14 + Math.sin(u * 0.021 + t * 0.25) * 20 + Math.sin(u * 0.053 - t * 0.17) * 7;
      const p = 0.5 + 0.5 * Math.sin(u * 0.11 + t * 0.7 + Math.sin(u * 0.03) * 3);
      for (let s = 0; s < 5; s++) {
        g.fillStyle = `rgba(${color},${(0.1 + p * 0.2) * (1 - Math.abs(s - 3) / 4)})`;
        g.fillRect(x, Math.round(y - 30 + s * 9), 2, 9);
      }
    }
    g.globalCompositeOperation = "source-over";
  }
  b.hills.forEach((c, i) => {
    const k = [0.08, 0.18, 0.32][i], x = -((((cx * k) % HILL_W) + HILL_W) % HILL_W), y = Math.round(-cy * k * 0.22);
    g.drawImage(c, Math.round(x), y);
    if (x + HILL_W < VIEW_W) g.drawImage(c, Math.round(x) + HILL_W, y);
  });
}

// ---- Rock ----

// Paints a whole room once: rock that is lit at the edges and fades to dark
// inside, with snow or glowing moss wherever it faces up.
function paintRoom(room, name) {
  const theme = THEMES[name], W = room.w * TILE, H = room.h * TILE;
  const [c, g] = canvasOf(W, H);
  const solid = (tx, ty) => room.solid[Math.max(0, Math.min(room.h - 1, ty)) * room.w + Math.max(0, Math.min(room.w - 1, tx))] === 1;

  paintScenery(g, room, name, solid);

  // Distance from every rock pixel to open air, with a margin so edges carry on
  const M = 24, w = W + M * 2, h = H + M * 2, d = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = solid((x - M) >> 3, (y - M) >> 3) ? 99 : 0;
  for (let y = 1; y < h; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; d[i] = Math.min(d[i], d[i - 1] + 1, d[i - w] + 1, d[i - w - 1] + 1.4, d[i - w + 1] + 1.4); }
  for (let y = h - 2; y >= 0; y--) for (let x = w - 2; x > 0; x--) { const i = y * w + x; d[i] = Math.min(d[i], d[i + 1] + 1, d[i + w] + 1, d[i + w + 1] + 1.4, d[i + w - 1] + 1.4); }

  const img = g.getImageData(0, 0, W, H), rock = theme.rock.map(rgb), cap = theme.cap.map(rgb);
  const put = (x, y, col) => img.data.set([col[0], col[1], col[2], 255], (y * W + x) * 4);
  for (let x = 0; x < W; x++) {
    let top = room.solid[x >> 3] ? 99 : 0; // how far below open sky this pixel is
    for (let y = 0; y < H; y++) {
      if (!solid(x >> 3, y >> 3)) { top = 0; continue; }
      top++;
      const deep = d[(y + M) * w + x + M];
      const drift = 3 + Math.floor(noise(x >> 1, y >> 3, 1) * 2.4) + (x % 8 === 3 ? 1 : 0);
      if (top <= drift) { put(x, y, cap[top === 1 ? 0 : top >= drift ? 2 : 1]); continue; }
      if (deep < 1.2) { put(x, y, rock[4]); continue; }
      // Uneven stones: find the nearest two centres, and leave a crack between
      let a = 99, b = 99, stone = 0;
      const gx = Math.floor(x / 11), gy = Math.floor(y / 9);
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const sx = (gx + i + 0.2 + noise(gx + i, gy + j, 11) * 0.6) * 11, sy = (gy + j + 0.2 + noise(gx + i, gy + j, 12) * 0.6) * 9;
        const q = Math.abs(x - sx) * 0.8 + Math.abs(y - sy);
        if (q < a) { b = a; a = q; stone = noise(gx + i, gy + j, 13) + (x - sx + y - sy < -5 ? 0.35 : 0); } else if (q < b) b = q;
      }
      let shade = b - a < 1.3 ? 0 : stone > 0.75 ? 3 : stone > 0.3 ? 2 : 1;
      if (deep > 9 + noise(x >> 2, y >> 2, 5) * 5) shade = Math.min(shade, 1);
      if (deep > 17 + noise(x >> 2, y >> 2, 6) * 5) shade = 0;
      put(x, y, rock[shade]);
    }
  }
  g.putImageData(img, 0, 0);

  const T = { "^": 0, ">": 1, v: 2, "<": 3 };
  for (const s of room.spikes) g.drawImage(spikeImages(theme)[T[s.dir]], s.tx * TILE, s.ty * TILE);
  for (let ty = 0; ty < room.h; ty++) for (let tx = 0; tx < room.w; tx++) if (room.plank[ty * room.w + tx]) {
    const x = tx * TILE, y = ty * TILE;
    g.fillStyle = "#3a2030"; g.fillRect(x, y, 8, 5);
    g.fillStyle = "#c98a55"; g.fillRect(x, y, 8, 2);
    g.fillStyle = "#8f5a40"; g.fillRect(x, y + 2, 8, 1);
    g.fillStyle = "#3a2030"; g.fillRect(x + 7, y, 1, 4);
    if (tx % 2) g.fillRect(x + 2, y + 5, 2, 3);
  }
  return c;
}

const spikeCache = new Map();
function spikeImages(theme) {
  let list = spikeCache.get(theme);
  if (list) return list;
  const up = sprite([
    "........", ".o...o..", ".wo..wo.", ".wao.wao", "owaoowao", "owaaowaa", "waadwaad", "wadddadd",
  ], { o: theme.ink, w: theme.spike[0], a: theme.spike[1], d: theme.spike[2] });
  list = [0, 1, 2, 3].map((turn) => {
    const [c, g] = canvasOf(8, 8);
    g.translate(4, 4); g.rotate((turn * Math.PI) / 2); g.drawImage(up, -4, -4);
    return c;
  });
  spikeCache.set(theme, list);
  return list;
}

// Trees, tufts and crystals on any open bit of floor. All of it is just for show.
function paintScenery(g, room, name, solid) {
  const theme = THEMES[name], ch = (tx, ty) => room.def.map[ty]?.[tx] ?? "#";
  let last = -9;
  for (let tx = 0; tx < room.w; tx++) for (let ty = 3; ty < room.h; ty++) {
    if (!solid(tx, ty) || ch(tx, ty - 1) !== ".") continue;
    const x = tx * TILE, y = ty * TILE, n = noise(tx, ty, room.w + room.h);
    const roomy = [1, 2, 3].every((i) => ch(tx, ty - i) === ".") && solid(tx - 1, ty) && solid(tx + 1, ty) && ch(tx - 1, ty - 1) !== "#" && ch(tx + 1, ty - 1) !== "#";
    if (roomy && n < 0.3 && tx - last > 2) {
      last = tx;
      if (name === "cave") paintCluster(g, x + 4, y + 1, theme, 7 + Math.floor(n * 30));
      else paintPine(g, x + 4, y + 1, theme, 18 + Math.floor(n * 40));
    } else if (n > 0.45) { // tufts
      for (let i = 0; i < 3; i++) {
        const px = x + Math.floor(noise(tx, ty, 60 + i) * 8), h = 1 + Math.floor(noise(tx, ty, 70 + i) * 3);
        g.fillStyle = i % 2 ? theme.cap[2] : theme.tree[1];
        g.fillRect(px, y - h, 1, h);
      }
    }
  }
}
function paintPine(g, x, y, theme, h) {
  g.fillStyle = theme.tree[0];
  g.fillRect(x - 1, y - 5, 2, 5);
  for (let i = 0; i < h - 4; i++) {
    const tier = i % 6, wide = Math.floor(1 + (i / h) * 6 + tier * 0.6), yy = y - h + i;
    g.fillStyle = theme.tree[0]; g.fillRect(x - wide, yy, wide * 2, 1);
    g.fillStyle = theme.tree[1]; g.fillRect(x - wide, yy, wide, 1);
    if (tier < 2 && i > 0) { g.fillStyle = theme.tree[2]; g.fillRect(x - wide, yy, Math.max(1, wide - tier), 1); }
  }
}
function paintCluster(g, x, y, theme, h) {
  for (const [dx, k] of [[-3, 0.6], [3, 0.5], [0, 1]]) {
    const n = Math.max(3, Math.round(h * k));
    for (let i = 0; i < n; i++) {
      const wide = i < 1 ? 0 : 1;
      g.fillStyle = theme.tree[0]; g.fillRect(x + dx - wide, y - n + i, wide * 2 + 1, 1);
      g.fillStyle = theme.tree[1]; g.fillRect(x + dx - wide, y - n + i, wide + 1, 1);
    }
    g.fillStyle = theme.tree[2]; g.fillRect(x + dx - 1, y - n + 1, 1, Math.max(1, n >> 1));
  }
}

function drawBlock(g, theme, x, y, w, h, kind) {
  const [a, b, c, d] = kind === "crumble" ? [theme.ink, theme.cap[2], theme.cap[1], theme.cap[0]] : ["#2a1626", "#7d4a3c", "#c4824f", "#ffcf7a"];
  g.fillStyle = a; g.fillRect(x, y, w, h);
  g.fillStyle = b; g.fillRect(x + 1, y + 1, w - 2, h - 2);
  g.fillStyle = c; g.fillRect(x + 1, y + 1, w - 2, 2);
  if (kind === "crumble") {
    g.fillStyle = a;
    for (let i = 8; i < w; i += 8) g.fillRect(x + i, y + 1 + ((i >> 3) & 1) * 2, 1, h - 3);
    for (let i = 0; i < w; i += 8) { g.fillRect(x + i + 3, y + 4, 2, 1); g.fillRect(x + i + 4, y + 5, 1, 2); }
    g.fillStyle = d; for (let i = 0; i < w; i += 8) g.fillRect(x + i + 1, y + 1, 3, 1);
  } else {
    g.fillStyle = a; g.fillRect(x + 1, y + 4, w - 2, 1);
    g.fillStyle = d; for (const px of [x + 2, x + w - 4]) g.fillRect(px, y + 5, 2, 2);
    g.fillRect(x + (w >> 1) - 2, y + 5, 4, 1);
  }
}

// Ember stone and ice. Each has its own pattern, so they can be told apart
// without colour, and an open block is only a dotted outline.
const FLAME_BLOCK = {
  ember: ["#3d0d16", "#9c2f22", "#e8642c", "#ffc654"],
  ice: ["#10264a", "#3a7fc0", "#86d2f2", "#f0fdff"],
};
const flameCache = new Map();
function flameImage(block, solid) {
  let pair = flameCache.get(block);
  if (!pair) flameCache.set(block, (pair = [paintFlame(block, false), paintFlame(block, true)]));
  return pair[solid ? 1 : 0];
}
function paintFlame(block, solid) {
  const x0 = Math.min(...block.tiles.map((b) => b.x)), y0 = Math.min(...block.tiles.map((b) => b.y));
  const w = Math.max(...block.tiles.map((b) => b.x)) + TILE - x0, h = Math.max(...block.tiles.map((b) => b.y)) + TILE - y0;
  const [c, g] = canvasOf(w, h), [edge, mid, light, hot] = FLAME_BLOCK[block.ice ? "ice" : "ember"];
  const filled = new Set(block.tiles.map((b) => `${(b.x - x0) / TILE},${(b.y - y0) / TILE}`));
  const inside = (x, y) => filled.has(`${Math.floor(x / TILE)},${Math.floor(y / TILE)}`);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!inside(x, y)) continue;
    const rim = (k) => !inside(x - k, y) || !inside(x + k, y) || !inside(x, y - k) || !inside(x, y + k);
    let color;
    if (!solid) {
      if (rim(1)) color = (x + y) % 4 < 2 ? light : null;
      else if (block.ice ? (x + y) % 8 === 0 && x % 2 === 0 : x % 8 === 4 && y % 8 === 4) color = mid;
    } else if (rim(1)) color = edge;
    else if (rim(2)) color = !inside(x, y - 2) || !inside(x - 2, y) ? hot : light;
    else if (block.ice) { // slanting shine
      const s = (x + y) % 16;
      color = s < 2 ? hot : s < 5 ? light : s === 8 ? light : mid;
    } else { // a glowing coal in every tile
      const u = x % 8 - 3.5, v = y % 8 - 3.5, r = Math.abs(u) + Math.abs(v);
      color = r < 2 ? hot : r < 3.5 ? light : r > 6 ? edge : mid;
    }
    if (color) { g.fillStyle = color; g.fillRect(x, y, 1, 1); }
  }
  return { image: c, x: x0, y: y0, white: tinted(c, "#ffffff") };
}

function drawFire(g, x, y, t, big = 1) {
  g.drawImage(LOGS, x - 5, y - 5);
  const cols = TAIL.lit;
  for (let i = 0; i < 4; i++) {
    g.fillStyle = cols[i];
    const h = (15 - i * 3.4) * big, w = 5 - i;
    for (let k = 0; k < h; k++) {
      const f = k / h, half = Math.round(w * Math.sin(Math.PI * Math.min(1, 0.35 + f * 0.65)) * (1 - f * 0.35));
      const sway = Math.round(Math.sin(t * 9 + k * 0.55 + i) * f * 2);
      if (half > 0) g.fillRect(x - half + sway, Math.round(y - 4 - k), half * 2 + (i === 3 ? -1 : 0), 1);
    }
  }
}
