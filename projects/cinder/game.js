// The game around the movement: keys, camera, rooms, menus, saves and effects.

const canvas = document.getElementById("game"), g = canvas.getContext("2d");
const statusText = document.getElementById("status");
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
g.imageSmoothingEnabled = false;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const save = { unlocked: 1, berries: {}, best: {}, deaths: 0, music: true, effects: true };
try { Object.assign(save, JSON.parse(localStorage.getItem("cinder-summit"))); } catch { /* start fresh */ }
// A chapter added since you last played opens if you had finished the one before
for (const c of Object.keys(save.best)) save.unlocked = clamp(Number(c) + 1, save.unlocked, CHAPTERS.length);
function store() { try { localStorage.setItem("cinder-summit", JSON.stringify(save)); } catch { /* play on without saving */ } }
Sound.set(save.music, save.effects);

const lerp = (a, b, k) => a + (b - a) * k;
const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2);
const clockText = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

// ---- Keys and gamepad ----

const KEYS = {
  ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down",
  KeyC: "jump", Space: "jump", KeyJ: "jump", KeyX: "dash", KeyK: "dash", KeyZ: "grab", KeyL: "grab", ShiftLeft: "grab", ShiftRight: "grab",
  Enter: "ok", Escape: "pause", KeyP: "pause", KeyR: "retry", KeyM: "mute",
};
const LABELS = { keys: { jump: "C", dash: "X", grab: "Z" }, pad: { jump: "A", dash: "X", grab: "RT" }, touch: { jump: "A", dash: "B", grab: "G" } };
const down = new Set(), hit = new Set(), padDown = new Set(), touchDown = new Set(); // touch.js fills touchDown
const order = { x: 0, y: 0 }; // when both ways are held, the newest wins
let device;
function setDevice(name) { // the on-screen buttons only show while you play by touch
  if (device === name) return;
  device = name;
  document.body.classList.toggle("touch", name === "touch");
}
setDevice(matchMedia("(hover: none) and (pointer: coarse)").matches ? "touch" : "keys");

function press(name) {
  hit.add(name);
  if (name === "left") order.x = -1;
  if (name === "right") order.x = 1;
  if (name === "up") order.y = -1;
  if (name === "down") order.y = 1;
}
addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const name = KEYS[e.code];
  if (!name) return;
  e.preventDefault();
  if (e.repeat) return;
  Sound.start();
  setDevice("keys");
  down.add(e.code);
  press(name);
});
addEventListener("keyup", (e) => down.delete(e.code));
addEventListener("blur", () => { down.clear(); if (mode === "play") pause(); });
document.addEventListener("visibilitychange", () => Sound.pause(document.hidden));

const isHeld = (name) => padDown.has(name) || touchDown.has(name) || [...down].some((code) => KEYS[code] === name);
function axis(kind, neg, pos) {
  const a = isHeld(neg), b = isHeld(pos);
  return a && b ? order[kind] : a ? -1 : b ? 1 : 0;
}
function readPad() {
  const pad = [...(navigator.getGamepads?.() || [])].find((p) => p && p.connected);
  const now = new Set();
  if (pad) {
    const on = (i) => pad.buttons[i]?.pressed, [x = 0, y = 0] = pad.axes;
    if (on(14) || x < -0.4) now.add("left");
    if (on(15) || x > 0.4) now.add("right");
    if (on(12) || y < -0.4) now.add("up");
    if (on(13) || y > 0.4) now.add("down");
    if (on(0) || on(3)) now.add("jump");
    if (on(2) || on(1)) now.add("dash");
    if (on(4) || on(5) || on(6) || on(7)) now.add("grab");
    if (on(9)) now.add("pause");
    if (on(8)) now.add("retry");
  }
  for (const n of now) if (!padDown.has(n)) { setDevice("pad"); Sound.start(); press(n); }
  padDown.clear();
  for (const n of now) padDown.add(n);
}

// ---- State ----

let mode = "title"; // title, map, play, pause, done
let t = 0;          // seconds since the page opened, for idle animation
let cursor = 0;     // which menu line is picked
let mapPick = clamp(save.unlocked, 1, CHAPTERS.length) - 1;
let wipe = null;    // { k, then } a sweep across the screen
let game = null;

const rooms = CHAPTERS.map((c) => c.rooms.map(() => null));
function roomAt(c, r) { // built the first time it is needed
  if (!rooms[c][r]) {
    const room = new Room(CHAPTERS[c].rooms[r]);
    rooms[c][r] = { room, image: paintRoom(room, CHAPTERS[c].theme) };
  }
  return rooms[c][r];
}
const berryKey = (c, r) => `${c + 1}-${r + 1}`;
const berriesIn = (c) => CHAPTERS[c].rooms.filter((_, r) => save.berries[berryKey(c, r)]).length;
const berriesTotal = () => CHAPTERS.reduce((n, _, c) => n + berriesIn(c), 0);
const berryCount = CHAPTERS.reduce((n, c) => n + c.rooms.length, 0);

function go(then) { if (!wipe) wipe = { k: 0, then }; }
function say(text) { statusText.textContent = text; }

function startChapter(c, r = 0) {
  game = {
    c, r, theme: CHAPTERS[c].theme, time: 0, deaths: 0, found: 0,
    cam: { x: 0, y: 0 }, world: { x: 0, y: 0 }, shake: 0, state: "run", k: 0,
    bits: [], ghosts: [], tail: [], old: null, stepAt: 0, squash: 0, swapped: 0, title: 2.4, flash: 0, springT: [], berryPos: null,
  };
  mode = "play";
  Sound.music(game.theme);
  enter(c, r);
  snapCamera();
  say(`${CHAPTERS[c].name}. Room 1 of ${CHAPTERS[c].rooms.length}.`);
}
function enter(c, r) {
  const { room, image } = roomAt(c, r);
  game.r = r;
  game.room = room;
  game.image = image;
  game.run = new Run(room, !!save.berries[berryKey(c, r)]);
  game.springT = room.springs.map(() => 0);
  game.berryPos = null;
  resetTail();
}
function resetTail() {
  const p = game.run.p;
  game.tail = Array.from({ length: 6 }, () => ({ x: p.x + 4, y: p.y + 8 }));
}
function pause() { mode = "pause"; cursor = 0; Sound.play("move"); }

function cameraGoal(p = game.run.p, room = game.room) {
  return { x: clamp(p.x + 4 + p.facing * 10 - VIEW_W / 2, 0, room.w * TILE - VIEW_W), y: clamp(p.y + 2 - VIEW_H / 2, 0, room.h * TILE - VIEW_H) };
}
function snapCamera() { Object.assign(game.cam, cameraGoal()); }

// ---- Going from room to room ----

// The next room is placed so that its way in lines up with the way out
function lineUp(from, to) {
  if (from.exit === "right") {
    const floor = (room, tx) => { for (let ty = room.h - 1; ty > 0; ty--) if (room.solid[ty * room.w + tx] && !room.solid[(ty - 1) * room.w + tx]) return ty; return room.h; };
    return { x: from.w * TILE, y: (floor(from, from.w - 1) - floor(to, 0)) * TILE };
  }
  const gap = (room, ty) => { for (let tx = 0; tx < room.w; tx++) if (!room.solid[ty * room.w + tx]) return tx; return 0; };
  return { x: (gap(from, 0) - gap(to, to.h - 1)) * TILE, y: -to.h * TILE };
}

function nextRoom() {
  const old = { image: game.image, room: game.room, run: game.run }, oldP = game.run.p, tail = game.tail;
  const next = roomAt(game.c, game.r + 1).room, shift = lineUp(game.room, next);
  enter(game.c, game.r + 1);
  const p = game.run.p, up = old.room.exit === "up";
  const from = { x: oldP.x - shift.x, y: oldP.y - shift.y };
  let to = { x: p.x, y: p.y };
  if (!up) { // keep running straight through
    to = { x: 6, y: from.y };
    if (game.run.solidAt(to.x, to.y)) to = { x: p.x, y: p.y };
    else { p.vx = Math.max(60, oldP.vx); p.vy = oldP.vy; p.holdT = oldP.holdT; p.holdV = oldP.holdV; }
  }
  p.facing = oldP.facing;
  p.x = to.x; p.y = to.y;
  game.tail = tail.map((n) => ({ x: n.x - shift.x, y: n.y - shift.y }));
  for (const b of game.bits) { b.x -= shift.x; b.y -= shift.y; }
  game.ghosts = [];
  game.world.x += shift.x; game.world.y += shift.y;
  game.old = { ...old, x: -shift.x, y: -shift.y };
  game.move = { from, to, camFrom: { x: game.cam.x - shift.x, y: game.cam.y - shift.y }, camTo: cameraGoal({ ...p, ...to }), up };
  p.x = from.x; p.y = from.y;
  Object.assign(game.cam, game.move.camFrom);
  game.state = "move"; game.k = 0;
  say(`Room ${game.r + 1} of ${CHAPTERS[game.c].rooms.length}.`);
}

function finishChapter() {
  const c = game.c, key = c + 1;
  game.record = !save.best[key] || game.time < save.best[key];
  if (game.record) save.best[key] = Math.round(game.time * 10) / 10;
  save.unlocked = Math.max(save.unlocked, Math.min(CHAPTERS.length, c + 2));
  store();
  mode = "done"; cursor = 0; game.k = 0;
  say(`${CHAPTERS[c].name} complete in ${clockText(game.time)}. ${berriesIn(c)} of ${CHAPTERS[c].rooms.length} berries.`);
}

// ---- One step of play ----

function stepPlay() {
  const run = game.run, p = run.p;
  game.title = Math.max(0, game.title - STEP);
  game.flash = Math.max(0, game.flash - STEP);
  game.shake = Math.max(0, game.shake - STEP);
  game.swapped = Math.max(0, game.swapped - STEP);
  game.squash *= 0.82;
  game.springT = game.springT.map((s) => Math.max(0, s - STEP));

  if (game.state === "run") {
    if (hit.has("pause")) { pause(); return; }
    if (hit.has("retry")) run.die();
    game.time += STEP;
    run.step({
      x: axis("x", "left", "right"), y: axis("y", "up", "down"),
      jump: hit.has("jump"), jumpHeld: isHeld("jump"), dash: hit.has("dash"), grab: isHeld("grab"),
    });
    for (const e of run.events.splice(0)) react(e);
    if (p.state === "dash" && !p.dashAim && run.clock % 3 === 0) game.ghosts.push({ x: p.x, y: p.y, f: p.facing, pose: "dash", life: 0.35 });
    if (Math.abs(p.vx) > 200 && p.state === "move" && run.clock % 4 === 0) game.ghosts.push({ x: p.x, y: p.y, f: p.facing, pose: "jump", life: 0.25 });
    if (p.grounded && Math.abs(p.vx) > 30) {
      game.stepAt += Math.abs(p.vx) * STEP;
      if (game.stepAt > 22) { game.stepAt = 0; Sound.play("step"); puff(p.x + 4 - p.facing * 3, p.y + 11, 1, 12); }
    }
    if (p.sliding && run.clock % 5 === 0) puff(p.x + 4 + p.sliding * 4, p.y + 4, 1, 8);
    const goal = cameraGoal();
    game.cam.x = lerp(game.cam.x, goal.x, 0.12);
    game.cam.y = lerp(game.cam.y, goal.y, 0.12);
    if (p.dead) { game.state = "dead"; game.k = 0; }
    else if (run.won) { game.state = "won"; game.k = 0; }
    else if (run.exited) nextRoom();
  } else if (game.state === "move") {
    const m = game.move;
    game.k += STEP / (m.up ? 0.7 : 0.5);
    const k = ease(Math.min(1, game.k));
    p.x = Math.round(lerp(m.from.x, m.to.x, k));
    p.y = Math.round(lerp(m.from.y, m.to.y, k) - (m.up ? Math.sin(Math.PI * k) * 14 : 0));
    game.cam.x = lerp(m.camFrom.x, m.camTo.x, k);
    game.cam.y = lerp(m.camFrom.y, m.camTo.y, k);
    if (game.k >= 1) { game.state = "run"; game.old = null; }
  } else if (game.state === "dead") {
    game.k += STEP;
    if (game.k > 0.38) go(() => {
      enter(game.c, game.r);
      snapCamera();
      game.state = "run"; game.old = null; game.bits = []; game.ghosts = [];
      Sound.play("respawn");
    });
  } else if (game.state === "won") {
    game.k += STEP;
    if (Math.random() < 0.5) bit(game.room.goal.x + 6 + (Math.random() - 0.5) * 8, game.room.goal.y + 6, (Math.random() - 0.5) * 30, -40 - Math.random() * 50, 0.9, pickOne(TAIL.lit), -20);
    if (game.k > 1.5) finishChapter();
  }
  stepTail();
  stepBits();
}

// ---- Effects ----

const pickOne = (list) => list[Math.floor(Math.random() * list.length)];
function bit(x, y, vx, vy, life, color, pull = 0, size = 1) { game.bits.push({ x, y, vx, vy, life, max: life, color, pull, size }); }
function puff(x, y, n, speed) {
  const cap = THEMES[game.theme].cap;
  for (let i = 0; i < n; i++) bit(x + (Math.random() - 0.5) * 6, y - 1, (Math.random() - 0.5) * speed * 2, -Math.random() * speed, 0.25 + Math.random() * 0.2, pickOne(cap), 30, Math.random() < 0.4 ? 2 : 1);
}
function burst(x, y, n, speed, colors, life = 0.5) {
  for (let i = 0; i < n; i++) { const a = Math.random() * 7, s = speed * (0.4 + Math.random() * 0.6); bit(x, y, Math.cos(a) * s, Math.sin(a) * s, life * (0.6 + Math.random() * 0.4), pickOne(colors), 0, Math.random() < 0.3 ? 2 : 1); }
}

function react(e) {
  const theme = THEMES[game.theme];
  if (e.k !== "land" || e.speed > 110) Sound.play(e.k);
  switch (e.k) {
    case "jump": puff(e.x, e.y, 4, 25); game.squash = 0.35; break;
    case "superjump": puff(e.x, e.y, 8, 45); game.squash = 0.4; break;
    case "walljump": puff(e.x, e.y, 4, 25); game.squash = 0.3; break;
    case "land": if (e.speed > 110) { puff(e.x, e.y, 5, 25); game.squash = -0.35; } break;
    case "dash":
      game.shake = 0.12;
      for (let i = 0; i < 8; i++) bit(e.x, e.y, -e.dx * 60 + (Math.random() - 0.5) * 60, -e.dy * 60 + (Math.random() - 0.5) * 60, 0.4, pickOne(TAIL.spent));
      break;
    case "swap": game.swapped = 0.12; break;
    case "refill": game.flash = 0.1; break;
    case "crystal": game.flash = 0.15; game.shake = 0.1; burst(e.x, e.y, 14, 90, ["#fff8d8", "#ffd957", "#ff9a35"]); break;
    case "crystalback": burst(e.x, e.y, 6, 30, ["#ffd957", "#ff9a35"]); break;
    case "spring": game.springT[e.i] = 0.25; game.squash = 0.5; puff(e.x, e.y, 5, 30); break;
    case "shake": case "crumble":
      for (let i = 0; i < e.w / 3; i++) bit(e.x + (Math.random() - 0.5) * e.w, e.y, (Math.random() - 0.5) * 20, Math.random() * 20, 0.6, pickOne(theme.cap), 240, e.k === "crumble" ? 2 : 1);
      break;
    case "berry": burst(e.x, e.y, 10, 60, ["#f0365a", "#ffd45a", "#ffd0d0"]); break;
    case "keep":
      save.berries[berryKey(game.c, game.r)] = true;
      store();
      game.found++;
      burst(game.berryPos?.x ?? e.x, game.berryPos?.y ?? e.y, 18, 80, ["#f0365a", "#ffd45a", "#ffffff"], 0.7);
      game.popup = { x: e.x, y: e.y - 12, k: 0 };
      say("Ember berry collected.");
      break;
    case "die":
      game.shake = 0.25;
      game.deaths++; save.deaths++; store();
      break;
    case "goal": game.shake = 0.2; burst(e.x, e.y, 30, 120, TAIL.lit, 1); break;
  }
}

function stepTail() { // a flame that trails behind like a ribbon
  const p = game.run.p, n = game.tail;
  n[0].x = p.x + 4 - p.facing * 4; n[0].y = p.y + 8;
  for (let i = 1; i < n.length; i++) {
    const want = { x: n[i - 1].x - p.facing * 1.6, y: n[i - 1].y - 1 + Math.sin(t * 7 - i * 0.9) * 0.7 };
    n[i].x = lerp(n[i].x, want.x, 0.45); n[i].y = lerp(n[i].y, want.y, 0.45);
    const dx = n[i].x - n[i - 1].x, dy = n[i].y - n[i - 1].y, l = Math.hypot(dx, dy);
    if (l > 2.6) { n[i].x = n[i - 1].x + (dx / l) * 2.6; n[i].y = n[i - 1].y + (dy / l) * 2.6; }
  }
}
function stepBits() {
  for (const b of game.bits) { b.life -= STEP; b.vy += b.pull * STEP; b.x += b.vx * STEP; b.y += b.vy * STEP; b.vx *= 0.96; if (!b.pull) b.vy *= 0.96; }
  game.bits = game.bits.filter((b) => b.life > 0);
  for (const q of game.ghosts) q.life -= STEP;
  game.ghosts = game.ghosts.filter((q) => q.life > 0);
  if (game.popup && (game.popup.k += STEP) > 1.2) game.popup = null;

  // The berry floats after you until you land
  if (game.run.berry === 1) {
    const p = game.run.p, b = game.room.berries[0];
    game.berryPos ||= { x: b.x + 6, y: b.y + 6 };
    game.berryPos.x = lerp(game.berryPos.x, p.x + 4 - p.facing * 14, 0.12);
    game.berryPos.y = lerp(game.berryPos.y, p.y - 4, 0.12);
  }
}

// ---- Menus ----

const toMap = () => go(() => { mode = "map"; game = null; Sound.music("title"); });
const MENUS = {
  title: () => [
    ["Play", toMap],
    [`Music ${save.music ? "on" : "off"}`, () => toggle("music")],
    [`Sounds ${save.effects ? "on" : "off"}`, () => toggle("effects")],
    ["All games", () => { location.href = "../../games.html#lunch"; }],
  ],
  pause: () => [
    ["Resume", () => { mode = "play"; }],
    ["Retry room", () => { mode = "play"; game.run.die(); for (const e of game.run.events.splice(0)) react(e); game.state = "dead"; game.k = 0; }],
    ["Restart chapter", () => go(() => startChapter(game.c))],
    [`Music ${save.music ? "on" : "off"}`, () => toggle("music")],
    [`Sounds ${save.effects ? "on" : "off"}`, () => toggle("effects")],
    ["Leave", toMap],
  ],
  done: () => [
    game.c + 1 < CHAPTERS.length ? ["Next chapter", () => { mapPick = game.c + 1; go(() => startChapter(mapPick)); }] : ["Finish", toMap],
    ["Play again", () => go(() => startChapter(game.c))],
    ["Chapters", toMap],
  ],
};
function toggle(k) { save[k] = !save[k]; Sound.set(save.music, save.effects); store(); }

function stepMenu() {
  if (wipe) return;
  const yes = hit.has("ok") || hit.has("jump");
  if (mode === "map") {
    const move = (hit.has("right") ? 1 : 0) - (hit.has("left") ? 1 : 0), was = mapPick;
    mapPick = clamp(mapPick + move, 0, CHAPTERS.length - 1);
    if (mapPick !== was) { Sound.play("move"); say(`${CHAPTERS[mapPick].name}${mapPick < save.unlocked ? "" : ", locked"}`); }
    if (yes) pickChapter();
    else if (hit.has("pause") || hit.has("dash")) go(() => { mode = "title"; cursor = 0; });
    return;
  }
  const items = MENUS[mode](), move = (hit.has("down") ? 1 : 0) - (hit.has("up") ? 1 : 0);
  if (mode === "done" && game.k < 0.4) return;
  if (move) { cursor = (cursor + move + items.length) % items.length; Sound.play("move"); say(items[cursor][0]); }
  if (yes) { Sound.play("pick"); items[cursor][1](); }
  else if (mode === "pause" && hit.has("pause")) mode = "play";
}
function pickChapter() {
  if (mapPick >= save.unlocked) { Sound.play("no"); return; }
  Sound.play("pick");
  const c = mapPick;
  go(() => startChapter(c));
}

// The mouse and touch work in menus too. Each frame lists what can be clicked.
let spots = [];
function mouseAt(e) {
  const b = canvas.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * VIEW_W, y = ((e.clientY - b.top) / b.height) * VIEW_H;
  return spots.find((s) => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h);
}
canvas.addEventListener("pointermove", (e) => { const s = mouseAt(e); canvas.style.cursor = s ? "pointer" : ""; s?.over?.(); });
canvas.addEventListener("click", (e) => { Sound.start(); const s = mouseAt(e); if (s && !wipe) { s.over?.(); hit.add(s.press || "ok"); } });

// ---- Drawing ----

const EDGE = "#160e28";
const MIDDLE = { align: 0.5, edge: EDGE };

function poseOf(run) {
  const p = run.p;
  if (p.state === "climb") return Math.abs(p.vy) > 5 ? (Math.floor(p.y / 5) % 2 ? "climb1" : "climb0") : "climb0";
  if (p.state === "dash") return "dash";
  if (p.sliding) return "climb0";
  if (!p.grounded) return p.vy < 0 ? "jump" : "fall";
  if (Math.abs(p.vx) > 12) return `run${Math.floor(p.x / 7) & 3}`;
  return t % 3.4 > 3.25 ? "blink" : "idle";
}

function drawTail(p, ox, oy) {
  const cols = game.flash > 0 ? ["#ffffff", "#ffffff", "#ffffff", "#ffffff"] : p.dashes > 0 ? TAIL.lit : TAIL.spent;
  for (const [i, inset] of [[0, 0], [1, 1], [2, 2]]) {
    g.fillStyle = cols[i];
    game.tail.forEach((n, k) => {
      const r = [3, 4, 4, 3, 2, 1][k] - inset;
      if (r <= 0) return;
      const x = Math.round(n.x + ox), y = Math.round(n.y + oy);
      g.fillRect(x - r, y - r + 1, r * 2, r * 2 - 2);
      if (r > 1) g.fillRect(x - r + 1, y - r, r * 2 - 2, r * 2);
    });
  }
}

function drawPlayer(ox, oy) {
  const run = game.run, p = run.p;
  for (const q of game.ghosts) {
    g.globalAlpha = q.life * 1.6;
    g.drawImage(tintedGhost(q.pose, q.f), Math.round(q.x - 3 + ox), Math.round(q.y - 2 + oy));
    g.globalAlpha = 1;
  }
  if (p.dead) { // eight sparks fly out
    const k = clamp(game.k / 0.38, 0, 1), r = 4 + k * 26;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + k, x = Math.round(p.x + 4 + Math.cos(a) * r + ox), y = Math.round(p.y + 6 + Math.sin(a) * r + oy), s = Math.max(1, Math.round(4 * (1 - k)));
      g.fillStyle = TAIL.lit[1]; g.fillRect(x - s, y - s, s * 2, s * 2);
      g.fillStyle = TAIL.lit[2]; g.fillRect(x - (s >> 1), y - (s >> 1), s, s);
    }
    return;
  }
  drawGlow(g, p.x + 4 + ox, p.y + 6 + oy, 36, p.dashes > 0 ? "#ff8a3a" : "#4a9ae0", 0.55);
  drawTail(p, ox, oy);
  const img = FOX[poseOf(run)][p.facing], w = Math.round(14 * (1 - game.squash * 0.5)), h = Math.round(13 * (1 + game.squash * 0.5));
  const tiredFlash = p.state === "climb" && p.stamina < 35 && Math.floor(t * 10) % 2;
  const x = Math.round(p.x + 4 - w / 2 + ox), y = Math.round(p.y + 11 - h + oy);
  g.drawImage(img, x, y, w, h);
  if (tiredFlash) { g.globalAlpha = 0.6; g.drawImage(tintedPose(poseOf(run), p.facing, "#ff3a4a"), x, y, w, h); g.globalAlpha = 1; }
}
const tintCache = new Map();
function tintedPose(pose, f, color) {
  const key = pose + f + color;
  if (!tintCache.has(key)) tintCache.set(key, tinted(FOX[pose][f], color));
  return tintCache.get(key);
}
const tintedGhost = (pose, f) => tintedPose(pose, f, "#7fd4ff");

function drawRoom(view, ox, oy, current) {
  const { room, run, image } = view, theme = THEMES[game.theme];
  ox = Math.round(ox); oy = Math.round(oy);
  g.drawImage(image, ox, oy);
  room.springs.forEach((s, i) => {
    const flat = current && game.springT[i] > 0.12;
    g.drawImage(flat ? SPRING_FLAT : SPRING_UP, s.x - 1 + ox, s.y + 5 - (flat ? 5 : 9) + oy);
  });
  room.flames.forEach((f, i) => {
    const { image: block, white, x, y } = flameImage(f, run.flames[i]);
    g.globalAlpha = run.flames[i] ? 1 : 0.85;
    g.drawImage(block, x + ox, y + oy);
    if (run.flames[i] && current && game.swapped > 0) { g.globalAlpha = game.swapped * 6; g.drawImage(white, x + ox, y + oy); }
    g.globalAlpha = 1;
  });
  run.crumbles.forEach((c, i) => {
    const b = room.crumbles[i], j = c.phase === 1 ? Math.round(Math.sin(t * 70 + i)) : 0;
    if (c.phase < 2) drawBlock(g, theme, b.x + ox + j, b.y + oy, b.w, b.h, "crumble");
    else { g.globalAlpha = 0.35; g.fillStyle = theme.cap[1]; for (let x = 0; x < b.w; x += 4) { g.fillRect(b.x + ox + x, b.y + oy, 2, 1); g.fillRect(b.x + ox + x, b.y + oy + 7, 2, 1); } g.globalAlpha = 1; }
  });
  room.movers.forEach((m, i) => { // a dotted rail shows where it goes
    g.fillStyle = "rgba(255,207,122,.35)";
    const n = Math.max(Math.abs(m.dx), Math.abs(m.dy)) / 6;
    for (let k = 0; k <= n; k++) g.fillRect(Math.round(m.x + m.w / 2 + (m.dx * k) / n) + ox, Math.round(m.y + m.h / 2 + (m.dy * k) / n) + oy, 1, 1);
    const at = run.movers[i];
    drawBlock(g, theme, at.x + ox, at.y + oy, at.w, at.h, "mover");
  });
  room.crystals.forEach((c, i) => {
    const y = c.y + oy + Math.round(Math.sin(t * 2.5 + i) * 1.2);
    if (run.crystals[i] > 0) { g.globalAlpha = 0.45; g.drawImage(CRYSTAL_GONE, c.x + ox, c.y + oy); g.globalAlpha = 1; }
    else { drawGlow(g, c.x + 5 + ox, y + 5, 20, "#ffa040", 0.8); g.drawImage(CRYSTAL, c.x + ox, y); }
  });
  if (room.goal) {
    const x = room.goal.x + 6 + ox, y = room.goal.y + 14 + oy, won = run.won;
    drawGlow(g, x, y - 8, won ? 70 : 44, "#ff9a4a", 0.8 + Math.sin(t * 11) * 0.1);
    drawFire(g, x, y, t, won ? 1.6 : 1);
  }
  const key = berryKey(game.c, view.r), b = room.berries[0];
  if (b && run.berry < 2) {
    const at = run.berry === 1 && game.berryPos ? game.berryPos : { x: b.x + 6, y: b.y + 6 + Math.sin(t * 2) * 1.5 };
    drawGlow(g, at.x + ox, at.y + oy, 16, "#ff4a6a", 0.6);
    g.drawImage(BERRY, Math.round(at.x - 5 + ox), Math.round(at.y - 5 + oy));
  } else if (b && save.berries[key]) {
    g.globalAlpha = 0.22; g.drawImage(BERRY, b.x + 1 + ox, b.y + 1 + oy); g.globalAlpha = 1;
  }
  for (const s of room.def.signs || []) drawSign(s.text, s.x * TILE + ox, s.y * TILE + oy);
}

// "{jump} JUMP" becomes a little picture of the key, then the word
function drawSign(text, x, y) {
  const parts = text.split(/[{}]/).map((s, i) => (i % 2 ? { key: LABELS[device][s] } : { s: s.trim() })).filter((q) => q.key || q.s);
  const wide = (q) => (q.key ? textWidth(q.key) + 6 : textWidth(q.s));
  let at = Math.round(x - parts.reduce((n, q) => n + wide(q) + 4, -4) / 2);
  y = Math.round(y);
  for (const q of parts) {
    if (q.key) {
      const w = wide(q);
      g.fillStyle = EDGE; g.fillRect(at - 1, y - 4, w + 2, 14);
      g.fillStyle = "#a9a3c9"; g.fillRect(at, y - 3, w, 12);
      g.fillStyle = "#ffffff"; g.fillRect(at, y - 3, w, 10);
      drawText(g, q.key, at + 3, y - 1, "#2b1f47");
    } else drawText(g, q.s, at, y, "#ffffff", { edge: EDGE });
    at += wide(q) + 4;
  }
}

const flakes = Array.from({ length: 70 }, (_, i) => ({ x: Math.random() * VIEW_W, y: Math.random() * VIEW_H, k: 0.4 + Math.random(), n: i }));
function drawWeather(theme, cx, cy) {
  // Snow falls, but cave dust and crater sparks drift upwards
  const cave = theme === "cave", crater = theme === "crater", rising = cave || crater, many = theme === "aurora" ? 70 : cave ? 26 : 46;
  for (const f of flakes.slice(0, many)) {
    const wind = theme === "aurora" ? -46 : cave ? 3 : crater ? 12 : -16;
    const x = (((f.x + t * wind * f.k + Math.sin(t + f.n) * 6 - cx * f.k * 0.8) % VIEW_W) + VIEW_W) % VIEW_W;
    const y = (((f.y + t * (cave ? -6 : crater ? -26 : 22) * f.k - cy * f.k * 0.8) % VIEW_H) + VIEW_H) % VIEW_H;
    g.globalAlpha = rising ? 0.35 + 0.35 * Math.sin(t * 2 + f.n) : 0.35 + f.k * 0.35;
    g.fillStyle = cave ? "#8ff5e0" : crater ? (f.n % 3 ? "#ff8c3a" : "#ffd45a") : "#ffffff";
    const s = f.k > 1.15 && !rising ? 2 : 1;
    g.fillRect(Math.floor(x), Math.floor(y), s, s);
  }
  g.globalAlpha = 1;
}

function drawPlay() {
  let sx = 0, sy = 0;
  if (game.shake > 0 && !calm) { sx = Math.round((Math.random() - 0.5) * 4); sy = Math.round((Math.random() - 0.5) * 4); }
  const cx = Math.round(game.cam.x) + sx, cy = Math.round(game.cam.y) + sy;
  const wx = game.cam.x + game.world.x, wy = game.cam.y + game.world.y;
  drawBackdrop(g, game.theme, wx, wy, t);
  if (game.old) drawRoom({ ...game.old, r: game.r - 1 }, game.old.x - cx, game.old.y - cy, false);
  drawRoom({ ...game, r: game.r }, -cx, -cy, true);
  for (const b of game.bits) {
    g.fillStyle = b.color;
    const s = b.life < b.max * 0.4 ? 1 : b.size;
    g.fillRect(Math.round(b.x - cx), Math.round(b.y - cy), s, s);
  }
  drawPlayer(-cx, -cy);
  drawWeather(game.theme, wx, wy);
  if (game.popup) drawText(g, "+1 berry", game.popup.x - cx, game.popup.y - cy - game.popup.k * 10, "#ffd45a", MIDDLE);

  // Corner counters
  g.drawImage(BERRY, 5, 4);
  drawText(g, `${berriesIn(game.c)}/${CHAPTERS[game.c].rooms.length}`, 19, 7, "#fff", { edge: EDGE });
  drawText(g, clockText(game.time), VIEW_W - (device === "touch" ? 34 : 6), 7, "#fff", { align: 1, edge: EDGE });
  if (game.title > 0) {
    g.globalAlpha = Math.min(1, game.title * 1.5);
    g.fillStyle = "rgba(15,9,30,.72)"; g.fillRect(0, 68, VIEW_W, 36);
    drawText(g, `Chapter ${game.c + 1}`, VIEW_W / 2, 74, "#ffcf57", MIDDLE);
    drawText(g, CHAPTERS[game.c].name, VIEW_W / 2, 86, "#ffffff", { ...MIDDLE, scale: 2 });
    g.globalAlpha = 1;
  }
}

function drawMenu(items, x, y, gap = menuGap(), align = 0.5) {
  items.forEach(([label], i) => {
    const on = i === cursor, w = textWidth(label.toUpperCase()), left = Math.round(x - w * align);
    drawText(g, label, left, y + i * gap, on ? "#ffcf57" : "#dcd6ef", { edge: EDGE });
    if (on) drawFlameMark(left - 9, y + i * gap + 5);
    const wide = Math.max(w + 28, device === "touch" ? 110 : 0);
    spots.push({ x: Math.round(x - wide / 2), y: y + i * gap + 4 - gap / 2, w: wide, h: gap, over: () => { if (cursor !== i) { cursor = i; Sound.play("move"); } } });
  });
}
const menuGap = () => (device === "touch" ? 21 : 12); // room for a fingertip
function drawFlameMark(x, y) {
  const s = Math.round(Math.sin(t * 8));
  g.fillStyle = "#c9302c"; g.fillRect(x - 2, y - 4, 5, 5); g.fillRect(x - 1 + s, y - 6, 3, 2);
  g.fillStyle = "#ff7a2e"; g.fillRect(x - 1, y - 3, 3, 4); g.fillRect(x + s, y - 5, 1, 2);
  g.fillStyle = "#ffcf57"; g.fillRect(x, y - 2, 1, 3);
}

const LOGO_A = logo("CINDER", ["#fff6cf", "#ffe07a", "#ffbe4a", "#ff8f38", "#f2602f", "#cf3a2e"], "#2a0f28", 3);
const LOGO_B = logo("SUMMIT", ["#ffffff", "#f0f6ff", "#d3e2ff", "#a9bdf2"], "#2a0f28", 2);

const TITLE_LEDGE = paintRoom(new Room({ map: [
  ".................", ".................", ".................", ".................",
  "############.....", "############.....", "#############....", "##############...",
] }), "dusk");

function drawTitle() {
  drawBackdrop(g, "dusk", t * 14, 0, t);
  g.drawImage(TITLE_LEDGE, 0, VIEW_H - TITLE_LEDGE.height);
  drawFire(g, 74, 148, t);
  drawGlow(g, 74, 140, 50, "#ff9a4a", 0.9);
  g.drawImage(FOX[t % 3.4 > 3.25 ? "blink" : "idle"][1], 42, 135);
  const tail = TAIL.lit;
  for (const [i, inset] of [[0, 0], [1, 1], [2, 2]]) for (let k = 0; k < 5; k++) {
    const r = [3, 4, 3, 2, 1][k] - inset;
    if (r > 0) { g.fillStyle = tail[i]; g.fillRect(Math.round(43 - k * 2 - r), Math.round(144 - k * 1.6 + Math.sin(t * 6 - k) * 1.1 - r), r * 2, r * 2); }
  }
  drawWeather("dusk", 0, 0);
  g.drawImage(LOGO_A, Math.round((VIEW_W - LOGO_A.width) / 2), 18);
  g.drawImage(LOGO_B, Math.round((VIEW_W - LOGO_B.width) / 2), 52);
  drawMenu(MENUS.title(), 216, 94);
  if (device === "touch") return; // the buttons on screen say what they do
  const l = LABELS[device];
  drawText(g, `${l.jump} jump   ${l.dash} dash   ${l.grab} grab`, 216, 158, "#ffffff", MIDDLE);
  drawText(g, device === "keys" ? "or Space, K and Shift" : "stick to move", 216, 167, "#c9b8dd", MIDDLE);
}

function drawMap() {
  drawBackdrop(g, CHAPTERS[mapPick].theme, 120 + t * 8, 0, t);
  drawWeather(CHAPTERS[mapPick].theme, 0, 0);
  g.fillStyle = "rgba(12,8,26,.45)"; g.fillRect(0, 0, VIEW_W, VIEW_H);
  drawText(g, "Choose a chapter", VIEW_W / 2, 14, "#ffffff", { ...MIDDLE, scale: 2 });
  CHAPTERS.forEach((ch, i) => {
    const open = i < save.unlocked, on = i === mapPick, w = 72, gap = 6, x = Math.round((VIEW_W - CHAPTERS.length * (w + gap) + gap) / 2) + i * (w + gap), y = on ? 38 : 42, h = 100, mid = x + w / 2;
    g.fillStyle = on ? "#ffcf57" : "#3a3160"; g.fillRect(x - 2, y - 2, w + 4, h + 4);
    g.fillStyle = "#1a1330"; g.fillRect(x, y, w, h);
    const b = backdrop(ch.theme);
    g.save();
    g.beginPath(); g.rect(x + 2, y + 2, w - 4, 52); g.clip();
    g.drawImage(b.sky, x + 2, y + 2, 160, 90);
    g.drawImage(b.hills[0], x - 60, y - 68); g.drawImage(b.hills[1], x - 30, y - 82);
    g.drawImage(roomAt(i, 0).image, 0, 96, w, 60, x + 2, y + 12, w, 60);
    if (!open) { g.fillStyle = "rgba(14,9,30,.78)"; g.fillRect(x, y, w, 60); }
    g.restore();
    if (!open) {
      g.fillStyle = "#b9b0d8"; g.fillRect(mid - 7, y + 24, 14, 11); g.fillRect(mid - 5, y + 17, 2, 8); g.fillRect(mid + 3, y + 17, 2, 8); g.fillRect(mid - 4, y + 16, 8, 2);
      g.fillStyle = "#1a1330"; g.fillRect(mid - 1, y + 27, 2, 4);
    }
    drawText(g, ch.name, mid, y + 60, open ? "#ffffff" : "#8d85ad", MIDDLE);
    if (open) {
      const n = ch.rooms.length;
      ch.rooms.forEach((_, r) => {
        g.globalAlpha = save.berries[berryKey(i, r)] ? 1 : 0.22;
        g.drawImage(BERRY, mid - n * 7 + r * 14 + 1, y + 70);
        g.globalAlpha = 1;
      });
      drawText(g, save.best[i + 1] ? `Best ${clockText(save.best[i + 1])}` : "Not finished", mid, y + 88, save.best[i + 1] ? "#ffcf57" : "#a59cc6", MIDDLE);
    } else drawText(g, `Finish chapter ${i}`, mid, y + 76, "#8d85ad", MIDDLE);
    spots.push({ x, y, w, h, over: () => { if (mapPick !== i) { mapPick = i; Sound.play("move"); } } });
  });
  drawText(g, `Berries ${berriesTotal()}/${berryCount}   Falls ${save.deaths}`, VIEW_W / 2, 154, "#ffffff", MIDDLE);
  if (device === "touch") {
    drawText(g, "← Back", 10, 14, "#ffcf57", { edge: EDGE });
    spots.push({ x: 0, y: 0, w: 60, h: 34, press: "pause" });
    drawText(g, "Tap a chapter to start", VIEW_W / 2, 166, "#c9b8dd", MIDDLE);
  } else drawText(g, `← → choose   ${LABELS[device].jump} start   ${LABELS[device].dash} back`, VIEW_W / 2, 166, "#c9b8dd", MIDDLE);
}

function drawPanel(w, h) {
  g.fillStyle = "rgba(10,6,22,.6)"; g.fillRect(0, 0, VIEW_W, VIEW_H);
  const x = (VIEW_W - w) / 2, y = (VIEW_H - h) / 2;
  g.fillStyle = "#ffcf57"; g.fillRect(x - 1, y - 1, w + 2, h + 2);
  g.fillStyle = "#1c1436"; g.fillRect(x, y, w, h);
  g.fillStyle = "#2a1f4c"; g.fillRect(x + 2, y + 2, w - 4, 20);
  return y;
}

function draw() {
  spots = [];
  if (document.body.dataset.mode !== mode) document.body.dataset.mode = mode;
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (mode === "title") drawTitle();
  else if (mode === "map") drawMap();
  else drawPlay();
  if (mode === "pause") {
    const touch = device === "touch", y = drawPanel(150, touch ? 160 : 132), l = LABELS[device];
    drawText(g, "Paused", VIEW_W / 2, y + 7, "#ffffff", { ...MIDDLE, scale: 2 });
    drawMenu(MENUS.pause(), VIEW_W / 2, y + (touch ? 35 : 32));
    if (!touch) {
      drawText(g, `${l.jump} jump  ${l.dash} dash  ${l.grab} grab`, VIEW_W / 2, y + 110, "#a59cc6", MIDDLE);
      drawText(g, device === "keys" ? "R retry" : "Select retry", VIEW_W / 2, y + 120, "#a59cc6", MIDDLE);
    }
  }
  if (mode === "done") {
    const last = game.c + 1 === CHAPTERS.length, y = drawPanel(180, device === "touch" ? 148 : 124);
    drawText(g, last ? "You finished the climb!" : "Chapter complete", VIEW_W / 2, y + (last ? 9 : 7), "#ffcf57", { ...MIDDLE, scale: last ? 1 : 2 });
    drawText(g, `Time ${clockText(game.time)}${game.record ? "  new best!" : ""}`, VIEW_W / 2, y + 32, "#ffffff", MIDDLE);
    drawText(g, `Falls ${game.deaths}`, VIEW_W / 2, y + 43, "#ffffff", MIDDLE);
    const n = CHAPTERS[game.c].rooms.length;
    CHAPTERS[game.c].rooms.forEach((_, r) => { g.globalAlpha = save.berries[berryKey(game.c, r)] ? 1 : 0.22; g.drawImage(BERRY, VIEW_W / 2 - n * 7 + r * 14 + 1, y + 54); g.globalAlpha = 1; });
    drawText(g, last ? `All berries ${berriesTotal()}/${berryCount}` : "", VIEW_W / 2, y + 70, "#ff9fb2", MIDDLE);
    drawMenu(MENUS.done(), VIEW_W / 2, y + 84);
  }
  if (wipe) { // a jagged curtain sweeps left to right
    g.fillStyle = "#0b0816";
    for (let y = 0; y < VIEW_H; y += 4) {
      const zig = Math.abs((y % 40) - 20) * 1.4, span = VIEW_W + 40;
      const head = wipe.k * span - zig, tail = (wipe.k - 1) * span - zig;
      const a = wipe.k <= 1 ? 0 : tail, b = wipe.k <= 1 ? head : VIEW_W;
      if (b > a) g.fillRect(Math.floor(a), y, Math.ceil(b - a), 4);
    }
  }
}

// ---- The loop ----

function tick() {
  t += STEP;
  readPad();
  if (hit.has("mute")) { const on = !(save.music || save.effects); save.music = save.effects = on; Sound.set(on, on); store(); }
  if (wipe) {
    const was = wipe.k;
    wipe.k += STEP / 0.28;
    if (was < 1 && wipe.k >= 1) { wipe.k = 1; wipe.then(); }
    if (wipe.k >= 2) wipe = null;
  }
  if (mode === "play") stepPlay();
  else { if (mode === "done") { game.k += STEP; stepBits(); } stepMenu(); }
  hit.clear();
}

function fit() {
  const dpr = devicePixelRatio || 1, room = Math.min((innerWidth * dpr) / VIEW_W, (innerHeight * dpr) / VIEW_H);
  // Whole pixels stay crisp, but on a small screen a bigger picture matters more
  const whole = Math.floor(room), scale = (whole >= 1 && (device !== "touch" || whole / room > 0.93) ? whole : room) / dpr;
  canvas.style.width = `${VIEW_W * scale}px`;
  canvas.style.height = `${VIEW_H * scale}px`;
}
addEventListener("resize", fit);
fit();

let last = 0, owed = 0;
function frame(now) {
  let dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (Math.abs(dt - STEP) < 0.002) dt = STEP; // smooth out tiny timer wobbles
  owed += dt;
  while (owed >= STEP - 1e-6) { tick(); owed -= STEP; }
  draw();
  requestAnimationFrame(frame);
}
Sound.music("title");
canvas.focus();
requestAnimationFrame(frame);
