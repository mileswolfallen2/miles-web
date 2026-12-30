// Run, Rex! An endless runner. Drawing is in art.js, sound is in audio.js.

// ---- Settings (tweak these to change how the game feels) ----
const START_SPEED = 380;     // pixels per second
const TOP_SPEED = 820;
const SPEED_UP = 7;          // extra speed gained every second
const GRAVITY = 2600;
const JUMP_POWER = 825;      // higher = bigger jumps
const SHORT_JUMP = 560;      // a quick tap; still clears a small cactus
const POINTS_PER_PIXEL = 1 / 30;
const POINTS_PER_SKY = 300;  // how long each time of day lasts
const BIRDS_FROM = 100;      // score when each obstacle first appears
const BOULDERS_FROM = 220;
const POWER_SECONDS = { magnet: 9, slow: 6 };
const SLOW_FACTOR = 0.6;
const BOULDER_ROLL = 90;     // boulders move this much faster than the ground

const $ = (id) => document.getElementById(id);
const canvas = $("game");
const ctx = canvas.getContext("2d");
const calmMotion = matchMedia("(prefers-reduced-motion: reduce)");

// ---- Saved progress ----
const save = { best: 0, coins: 0, dino: 0, music: true, effects: true };
try {
  Object.assign(save, JSON.parse(localStorage.getItem("run-rex")));
} catch {
  // Nothing saved yet, or storage is blocked.
}
function store() {
  try {
    localStorage.setItem("run-rex", JSON.stringify(save));
  } catch {
    // The game still works, it just won't remember.
  }
}

// ---- State ----
let state = "ready";         // ready, playing, paused, over
let view = { width: 800, height: 480, ground: 400, dinoX: 100, scale: 1 };
let picked = DINOS[save.dino] && save.coins >= DINOS[save.dino].coins ? save.dino : 0;
let clock = 0;               // always runs, used for animation
let overClock = 0;
let toastLeft = 0;
let shake = 0;
let held = { jump: false, duck: false };
let run;

function newRun() {
  run = {
    distance: 0,
    speed: START_SPEED,
    coins: 0,
    height: 0,               // feet above the ground
    velocity: 0,
    jumpWanted: 0,           // remembers a jump pressed just before landing
    stride: 0,
    obstacles: [],
    pickups: [],
    bits: [],
    untilNext: 420,          // pixels until the next obstacle
    untilPower: 9,           // seconds until the next power-up
    shield: false,
    magnet: 0,
    slow: 0,
    safe: 0,                 // brief safety after the shield breaks
    milestone: 0,
  };
}

const score = () => Math.floor(run.distance * POINTS_PER_PIXEL);
const ducking = () => held.duck && run.height === 0;
// Narrow screens show less of the road, so they get a lower top speed.
const topSpeed = () => Math.min(TOP_SPEED, (view.width - view.dinoX) * 1.25);

// ---- Spawning ----
const OBSTACLES = {
  small: { w: 26, h: 44, alt: 0 },
  tall: { w: 32, h: 68, alt: 0 },
  cluster: { w: 72, h: 46, alt: 0 },
  boulder: { w: 44, h: 44, alt: 0 },
  bird: { w: 44, h: 24, alt: 0 },
};

function spawnObstacle() {
  const kinds = ["small", "small", "tall", "cluster"];
  if (score() >= BIRDS_FROM) kinds.push("bird", "bird");
  if (score() >= BOULDERS_FROM) kinds.push("boulder");
  const kind = kinds[Math.floor(Math.random() * kinds.length)];
  const item = { kind, ...OBSTACLES[kind], x: view.width + 80, seed: Math.random() };

  // Low birds are jumped, middle ones ducked, high ones just need you to stay down.
  if (kind === "bird") item.alt = [10, 44, 104][Math.floor(Math.random() * 3)];

  // Start boulders further back so they still arrive with a fair gap.
  if (kind === "boulder") item.x += (BOULDER_ROLL * (item.x - view.dinoX)) / run.speed;
  run.obstacles.push(item);

  const gap = run.speed * (0.98 + Math.random() * 0.75) + item.w;
  run.untilNext = gap;

  const jumpable = kind === "small" || kind === "tall" || kind === "cluster";
  if (jumpable && run.untilPower <= 0) {
    const choices = Object.keys(POWERS).filter((p) => !(p === "shield" && run.shield));
    run.pickups.push({ kind: choices[Math.floor(Math.random() * choices.length)], x: item.x, alt: 142 });
    run.untilPower = 16 + Math.random() * 8;
  } else if (jumpable && Math.random() < 0.45) {
    // Coins along the path of a full jump
    for (let i = -2; i <= 2; i++) {
      const t = i * 0.09;
      run.pickups.push({ kind: "coin", x: item.x + t * run.speed, alt: 158 - 0.5 * GRAVITY * t * t });
    }
  } else if (Math.random() < 0.4) {
    // A row on the ground, in the space before the next obstacle
    for (let i = 0; i < 4; i++) {
      run.pickups.push({ kind: "coin", x: item.x + item.w / 2 + gap * 0.5 + i * 30, alt: 24 });
    }
  }
}

// ---- Update ----
function dinoBox() {
  const x = view.dinoX;
  const y = run.height;
  return ducking()
    ? { left: x - 18, right: x + 32, bottom: y, top: y + 28 }
    : { left: x - 15, right: x + 20, bottom: y, top: y + 56 };
}

function hits(box, item) {
  const inset = 5; // forgiving edges
  return box.right > item.x - item.w / 2 + inset
    && box.left < item.x + item.w / 2 - inset
    && box.top > item.alt + inset / 2
    && box.bottom < item.alt + item.h - inset;
}

function update(dt) {
  if (run.slow > 0) run.slow = Math.max(0, run.slow - dt);
  if (run.magnet > 0) run.magnet = Math.max(0, run.magnet - dt);
  run.safe = Math.max(0, run.safe - dt);
  run.untilPower -= dt;
  if (run.slow > 0) dt *= SLOW_FACTOR;

  run.speed = Math.max(run.speed, Math.min(topSpeed(), run.speed + SPEED_UP * dt));
  const travel = run.speed * dt;
  run.distance += travel;
  run.stride += travel / strideLength(gaitAt(run.speed));

  // Jumping
  run.jumpWanted = Math.max(0, run.jumpWanted - dt);
  if (run.jumpWanted > 0 && run.height === 0) {
    run.velocity = JUMP_POWER;
    run.jumpWanted = 0;
    run.height = 0.01;
    Sound.play("jump");
    dust(5);
  }
  if (run.height > 0) {
    // Letting go early makes a shorter jump. Holding down drops faster.
    if (!held.jump && run.velocity > SHORT_JUMP) run.velocity = SHORT_JUMP;
    run.velocity -= GRAVITY * (held.duck ? 2.6 : 1) * dt;
    run.height += run.velocity * dt;
    if (run.height <= 0) {
      run.height = 0;
      run.velocity = 0;
      dust(6);
    }
  }

  // Obstacles
  run.untilNext -= travel;
  if (run.untilNext <= 0) spawnObstacle();
  const box = dinoBox();
  for (const item of run.obstacles) {
    item.x -= travel + (item.kind === "boulder" ? BOULDER_ROLL * dt : 0);
    if (run.safe > 0 || !hits(box, item)) continue;
    if (!run.shield) {
      crash();
      return;
    }
    run.shield = false;
    run.safe = 1;
    item.gone = true;
    Sound.play("block");
    burst(item.x, item.alt + item.h / 2, POWERS.shield.color, 18);
  }
  run.obstacles = run.obstacles.filter((o) => !o.gone && o.x > -80);

  // Coins and power-ups
  const centerX = view.dinoX + 4;
  const centerY = run.height + (ducking() ? 18 : 34);
  for (const item of run.pickups) {
    item.x -= travel;
    const dx = centerX - item.x;
    const dy = centerY - item.alt;
    const distance = Math.hypot(dx, dy);
    if (item.kind === "coin" && run.magnet > 0 && distance < 240 && distance > 1) {
      const pull = Math.min(distance, 900 * dt);
      item.x += (dx / distance) * pull;
      item.alt += (dy / distance) * pull;
    }
    if (distance < (item.kind === "coin" ? 38 : 48)) collect(item);
  }
  run.pickups = run.pickups.filter((p) => !p.gone && p.x > -40);

  const milestone = Math.floor(score() / 100);
  if (milestone > run.milestone) {
    run.milestone = milestone;
    toast(`${milestone * 100} points`);
    Sound.play("milestone");
  }
}

function collect(item) {
  item.gone = true;
  if (item.kind === "coin") {
    run.coins++;
    Sound.play("coin");
    burst(item.x, item.alt, "#efa31b", 4);
    return;
  }
  if (item.kind === "shield") run.shield = true;
  else run[item.kind] = POWER_SECONDS[item.kind];
  toast(POWERS[item.kind].label);
  Sound.play("power");
  burst(item.x, item.alt, POWERS[item.kind].color, 14);
}

function burst(x, alt, color, count) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const power = 60 + Math.random() * 190;
    run.bits.push({ x, alt, color, vx: Math.cos(angle) * power, vy: Math.sin(angle) * power, size: 3 + Math.random() * 4, life: 1 });
  }
}

function dust(count) {
  for (let i = 0; i < count; i++) {
    run.bits.push({ x: view.dinoX - 6, alt: 3, color: PAPER, vx: -60 - Math.random() * 130, vy: 20 + Math.random() * 60, size: 3 + Math.random() * 4, life: 0.7 });
  }
}

function updateBits(dt) {
  for (const b of run.bits) {
    b.x += b.vx * dt;
    b.alt += b.vy * dt;
    b.vy -= 300 * dt;
    b.life -= dt * 1.9;
  }
  run.bits = run.bits.filter((b) => b.life > 0);
}

// ---- Changing state ----
function start() {
  if (save.coins < DINOS[picked].coins) return;
  save.dino = picked;
  store();
  newRun();
  held = { jump: false, duck: false };
  state = "playing";
  Sound.wake();
  Sound.setMode("play");
  showPanel();
}

function crash() {
  state = "over";
  overClock = 0;
  shake = 1;
  toastLeft = 0;
  burst(view.dinoX + 16, run.height + 34, "#e2483d", 16);
  Sound.play("crash");
  Sound.setMode("over");

  const before = save.coins;
  save.coins += run.coins;
  run.unlocked = DINOS.filter((d) => d.coins > before && d.coins <= save.coins);
  run.record = score() > save.best;
  if (run.record) save.best = score();
  if (run.unlocked.length) Sound.play("unlock");
  store();
}

function pause() {
  if (state !== "playing") return;
  state = "paused";
  held = { jump: false, duck: false };
  Sound.sleep();
  showPanel();
}

function resume() {
  state = "playing";
  Sound.wake();
  showPanel();
}

function primaryAction() {
  if (state === "paused") resume();
  else if (state === "ready" || (state === "over" && overClock > 0.6)) start();
}

// ---- Menu and top bar ----
function showPanel() {
  $("panel").hidden = state === "playing";
  $("pause").hidden = state !== "playing";
  if (state === "playing") return;

  $("picker").hidden = state === "paused";
  $("title").textContent = { ready: "Run, Rex!", paused: "Paused", over: "Ouch!" }[state];
  if (state === "over") {
    const lines = [run.record ? `New best: ${score()}!` : `You scored ${score()}.`];
    lines.push(`${run.coins} ${run.coins === 1 ? "coin" : "coins"} collected.`);
    if (run.unlocked.length) lines.push(`You unlocked ${run.unlocked.map((d) => d.name).join(" and ")}!`);
    $("summary").textContent = lines.join("\n");
  } else {
    $("summary").textContent = "";
  }
  showPicked();
}

function showPicked() {
  const dino = DINOS[picked];
  const locked = save.coins < dino.coins;
  $("dino-name").textContent = dino.name;
  $("dino-note").textContent = locked
    ? `Collect ${dino.coins - save.coins} more coins to unlock`
    : `Dino ${picked + 1} of ${DINOS.length}`;
  const play = $("play");
  play.disabled = locked && state !== "paused";
  play.textContent = state === "paused" ? "Resume" : locked ? "Locked" : state === "over" ? "Run again" : "Play";
}

function pick(change) {
  if ($("panel").hidden || state === "paused") return;
  picked = (picked + change + DINOS.length) % DINOS.length;
  Sound.wake();
  if (state === "over") {
    // Clear the crash so the new dino can be seen
    state = "ready";
    newRun();
    Sound.setMode("menu");
    showPanel();
  }
  showPicked();
}

function toast(text) {
  $("toast").textContent = text;
  toastLeft = 1.3;
}

function setText(id, value) {
  const text = String(value);
  if ($(id).textContent !== text) $(id).textContent = text;
}

for (const [type, power] of Object.entries(POWERS)) {
  const li = document.createElement("li");
  li.id = `power-${type}`;
  li.textContent = power.label;
  li.style.setProperty("--color", power.color);
  li.hidden = true;
  $("powers").append(li);
}

function updateHud() {
  const playing = state === "playing" || state === "paused";
  setText("score", score());
  setText("best", Math.max(save.best, score()));
  // During a run show this run's coins, in the menu show the total.
  setText("coins", playing ? run.coins : save.coins);
  $("toast").classList.toggle("show", toastLeft > 0 && state === "playing");
  for (const type of Object.keys(POWERS)) {
    const left = type === "shield" ? Number(run.shield) : run[type] / POWER_SECONDS[type];
    const li = $(`power-${type}`);
    li.hidden = !playing || left <= 0;
    li.style.setProperty("--left", left);
  }
}

function toggleSwitch(name) {
  save[name] = !save[name];
  store();
  Sound.wake();
  showSwitches();
}

function showSwitches() {
  Sound.musicOn = save.music;
  Sound.effectsOn = save.effects;
  Sound.applySwitches();
  $("music").textContent = `Music ${save.music ? "on" : "off"}`;
  $("effects").textContent = `Sound ${save.effects ? "on" : "off"}`;
  $("music").classList.toggle("off", !save.music);
  $("effects").classList.toggle("off", !save.effects);
}

// ---- Draw ----
function resize() {
  const w = innerWidth;
  const h = innerHeight;
  const scale = Math.min(w / (w < h ? 520 : 800), h / 480);
  const width = w / scale;
  const height = h / scale;
  view = {
    width,
    height,
    scale,
    ground: height > 640 ? height * 0.68 : height - 86,
    dinoX: Math.max(64, Math.min(150, width * 0.13)),
  };
  canvas.width = Math.round(w * devicePixelRatio);
  canvas.height = Math.round(h * devicePixelRatio);
}

function draw() {
  const scale = view.scale * devicePixelRatio;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  const time = (run.distance * POINTS_PER_PIXEL) / POINTS_PER_SKY + 0.25;
  const sky = skyAt(time);
  const { ground, dinoX } = view;
  if (shake > 0 && !calmMotion.matches) {
    ctx.translate((Math.random() - 0.5) * shake * 12, (Math.random() - 0.5) * shake * 12);
  }

  drawScenery(ctx, { ...view, scroll: run.distance, time, sky, clock });
  for (const item of run.obstacles) drawObstacle(ctx, item, item.x, ground - item.alt, clock);
  for (const item of run.pickups) {
    if (item.kind === "coin") drawCoin(ctx, item.x, ground - item.alt, clock);
    else drawPower(ctx, item.kind, item.x, ground - item.alt, clock);
  }

  // Shadow
  ctx.globalAlpha = 0.2 * Math.max(0.3, 1 - run.height / 200);
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(dinoX, ground + 3, 24 - run.height * 0.06, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  const pose = state === "over" ? "dead"
    : state === "ready" ? "idle"
    : run.height > 0 ? "jump"
    : ducking() ? "duck" : "run";
  if (run.safe > 0 && Math.floor(run.safe * 12) % 2) ctx.globalAlpha = 0.45;
  drawDino(ctx, { x: dinoX, y: ground - run.height, dino: DINOS[picked], pose, phase: run.stride, gait: gaitAt(run.speed), time: clock });
  ctx.globalAlpha = 1;

  if (run.shield) {
    const middle = ground - run.height - (ducking() ? 20 : 34);
    ctx.beginPath();
    ctx.arc(dinoX + 2, middle, 48, 0, Math.PI * 2);
    ctx.fillStyle = "rgb(47 134 196 / 0.2)";
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = PAPER;
    ctx.stroke();
  }

  for (const b of run.bits) {
    ctx.globalAlpha = Math.max(0, Math.min(1, b.life));
    dot(ctx, b.x, ground - b.alt, b.size, b.color);
  }
  ctx.globalAlpha = 1;
}

// ---- Loop ----
let lastTime = performance.now();
let leftover = 0;
const TICK = 1 / 120;

function frame(now) {
  const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;
  if (state !== "paused") {
    clock += dt;
    shake = Math.max(0, shake - dt * 3);
    toastLeft = Math.max(0, toastLeft - dt);
    updateBits(dt);
  }
  if (state === "playing") {
    leftover += dt;
    while (leftover >= TICK && state === "playing") {
      update(TICK);
      leftover -= TICK;
    }
    // The music speeds up with the dino, and slows down with time.
    const progress = (run.speed - START_SPEED) / (TOP_SPEED - START_SPEED);
    Sound.bpm = (126 + progress * 34) * (run.slow > 0 ? 0.72 : 1);
    if (state === "playing") Sound.muffle(run.slow > 0 ? 1400 : 9000);
  } else if (state === "over") {
    const before = overClock;
    overClock += dt;
    if (before <= 0.6 && overClock > 0.6) showPanel();
  }
  updateHud();
  draw();
  requestAnimationFrame(frame);
}

// ---- Input ----
function pressJump() {
  held.jump = true;
  run.jumpWanted = 0.13;
}

const JUMP_KEYS = ["Space", "ArrowUp", "KeyW"];
const DUCK_KEYS = ["ArrowDown", "KeyS"];

addEventListener("keydown", (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const { code } = event;
  // Let a focused button or link handle its own Space and Enter.
  if (event.target.closest?.("button, a") && (code === "Space" || code === "Enter")) return;
  if (code === "Space" || code.startsWith("Arrow")) event.preventDefault();
  if (event.repeat) return;

  if (state === "playing") {
    if (JUMP_KEYS.includes(code)) pressJump();
    if (DUCK_KEYS.includes(code)) held.duck = true;
  } else {
    if (code === "Space" || code === "Enter" || code === "ArrowUp") {
      primaryAction();
      return;
    }
    if (code === "ArrowLeft") pick(-1);
    if (code === "ArrowRight") pick(1);
  }
  if (code === "KeyP" || code === "Escape") state === "paused" ? resume() : pause();
  if (code === "KeyM") toggleSwitch("music");
  if (code === "KeyN") toggleSwitch("effects");
});

addEventListener("keyup", ({ code }) => {
  if (JUMP_KEYS.includes(code)) held.jump = false;
  if (DUCK_KEYS.includes(code)) held.duck = false;
});

// Touch: right side jumps, left side ducks. A mouse click always jumps.
const touches = new Map();
canvas.addEventListener("pointerdown", (event) => {
  if (state !== "playing" || event.button !== 0) return;
  const duck = event.pointerType !== "mouse" && event.clientX < innerWidth / 2;
  touches.set(event.pointerId, duck ? "duck" : "jump");
  if (duck) held.duck = true;
  else pressJump();
});
for (const type of ["pointerup", "pointercancel"]) {
  addEventListener(type, (event) => {
    const action = touches.get(event.pointerId);
    touches.delete(event.pointerId);
    if (action) held[action] = [...touches.values()].includes(action);
  });
}

function onClick(id, action) {
  $(id).addEventListener("click", () => {
    action();
    $(id).blur(); // so Space goes back to jumping
  });
}
onClick("play", primaryAction);
onClick("previous", () => pick(-1));
onClick("next", () => pick(1));
onClick("pause", pause);
onClick("music", () => toggleSwitch("music"));
onClick("effects", () => toggleSwitch("effects"));

addEventListener("resize", resize);
addEventListener("blur", pause);
addEventListener("contextmenu", (event) => event.preventDefault());
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    pause();
    Sound.sleep();
  } else if (state !== "paused" && Sound.ac) {
    Sound.wake();
  }
});

resize();
newRun();
showSwitches();
showPanel();
requestAnimationFrame(frame);
