// Flipside: a ball runs around a ring. Flip between the outside and the
// inside of the ring to dodge spikes and collect gems.

// ---- Settings (tweak these to change how the game feels) ----
const START_SPEED = 1.5;   // radians per second
const MAX_SPEED = 3.1;
const SPEED_UP = 0.03;     // extra speed gained every second
const FLIP_TIME = 0.11;    // seconds to cross the ring
const GEM_CHANCE = 0.42;   // the rest are spikes
const MIN_GAP = 0.42;      // seconds between two items
const MAX_GAP = 0.85;

// ---- Sizes, in a 400 x 400 drawing space ----
const SIZE = 400;
const RING = 150;          // ring radius
const BALL = 9;            // ball radius
const BALL_OFFSET = 14;    // how far the ball sits from the ring line
const VIEW_AHEAD = 5.1;    // radians of track filled in front of the ball
const VIEW_BEHIND = 0.6;

const COLORS = { ink: "#211a3d", ball: "#d92b3a", gem: "#ffffff" };

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const bigText = document.getElementById("big");
const message = document.getElementById("message");
const bestText = document.getElementById("best");
const pauseButton = document.getElementById("pause");
const TAP = matchMedia("(hover: none) and (pointer: coarse)").matches ? "Tap" : "Press Space or tap";
const calmMotion = matchMedia("(prefers-reduced-motion: reduce)");

let state = "ready";       // ready, playing, paused, over
let angle, speed, side, offset, items, lastItemAngle, itemsMade, score;
let bits = [];             // little particles
let shake = 0;
let overAt = 0;
let best = loadBest();

function loadBest() {
  try {
    return Number(localStorage.getItem("flipside-best")) || 0;
  } catch {
    return 0;
  }
}

function saveBest() {
  try {
    localStorage.setItem("flipside-best", best);
  } catch {
    // Storage can be blocked. The game still works without it.
  }
}

// ---- Game state ----
function reset() {
  angle = -Math.PI / 2;    // top of the ring
  speed = START_SPEED;
  side = 1;                // 1 = outside, -1 = inside
  offset = BALL_OFFSET;
  items = [];
  lastItemAngle = angle + START_SPEED * 0.9;
  itemsMade = 0;
  score = 0;
  bits = [];
}

function setState(next, text = "") {
  state = next;
  document.body.classList.toggle("playing", next === "playing");
  message.textContent = text;
  bestText.textContent = best ? `Best: ${best}` : "";
}

function start() {
  reset();
  setState("playing");
  bigText.textContent = score;
}

function gameOver() {
  const isRecord = score > best;
  if (isRecord) {
    best = score;
    saveBest();
  }
  overAt = performance.now();
  shake = 1;
  burst(COLORS.ball, 22);
  setState("over", `${isRecord ? "New best score!" : "You hit a spike."}\n${TAP} to play again.`);
}

function togglePause() {
  if (state === "playing") {
    setState("paused", `Paused.\n${TAP} to continue.`);
  } else if (state === "paused") {
    setState("playing");
  }
}

// The one button does something different in each state.
function press() {
  if (state === "playing") side = -side;
  else if (state === "paused") togglePause();
  else if (state === "ready") start();
  // Short delay so a late flip doesn't skip the score screen.
  else if (performance.now() - overAt > 450) start();
}

// ---- Update ----
function addItems() {
  while (true) {
    const gap = (MIN_GAP + Math.random() * (MAX_GAP - MIN_GAP)) * speed;
    if (lastItemAngle + gap > angle + VIEW_AHEAD) return;
    lastItemAngle += gap;
    // The first two are always gems, inside then outside, to teach flipping.
    const warmUp = itemsMade < 2;
    items.push({
      type: warmUp || Math.random() < GEM_CHANCE ? "gem" : "spike",
      side: warmUp ? itemsMade * 2 - 1 : Math.random() < 0.5 ? 1 : -1,
      angle: lastItemAngle,
      age: 0,
    });
    itemsMade++;
  }
}

function pointOnRing(a, off) {
  return { x: Math.cos(a) * (RING + off), y: Math.sin(a) * (RING + off) };
}

function distanceToBall(item) {
  const ball = pointOnRing(angle, offset);
  const other = pointOnRing(item.angle, item.side * 12);
  return Math.hypot(ball.x - other.x, ball.y - other.y);
}

function update(dt) {
  angle += speed * dt;

  const step = (2 * BALL_OFFSET / FLIP_TIME) * dt;
  const target = side * BALL_OFFSET;
  offset += Math.max(-step, Math.min(step, target - offset));

  if (state !== "playing") return;

  speed = Math.min(MAX_SPEED, speed + SPEED_UP * dt);
  addItems();

  for (const item of items) {
    item.age += dt;
    const distance = distanceToBall(item);
    if (item.type === "gem" && distance < 19) {
      item.taken = true;
      score++;
      bigText.textContent = score;
      burst(COLORS.gem, 9);
    } else if (item.type === "spike" && distance < 14) {
      gameOver();
      return;
    }
  }
  items = items.filter((i) => !i.taken && i.angle > angle - VIEW_BEHIND);
}

function burst(color, count) {
  const { x, y } = pointOnRing(angle, offset);
  for (let i = 0; i < count; i++) {
    const direction = Math.random() * Math.PI * 2;
    const power = 40 + Math.random() * 130;
    bits.push({
      x, y, color,
      vx: Math.cos(direction) * power,
      vy: Math.sin(direction) * power,
      life: 1,
    });
  }
}

function updateEffects(dt) {
  shake = Math.max(0, shake - dt * 3);
  for (const b of bits) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.life -= dt * 2;
  }
  bits = bits.filter((b) => b.life > 0);
}

// ---- Draw ----
function drawItem(item) {
  // Pop in when new, shrink away once passed.
  const grow = Math.min(1, item.age / 0.25);
  const leave = Math.min(1, Math.max(0, (item.angle - angle + VIEW_BEHIND) / 0.35));
  const scale = grow * leave;

  ctx.save();
  ctx.rotate(item.angle);
  ctx.translate(RING + item.side * 2, 0);
  ctx.scale(item.side * scale, scale);
  ctx.beginPath();
  if (item.type === "spike") {
    ctx.moveTo(0, -10);
    ctx.lineTo(24, 0);
    ctx.lineTo(0, 10);
    ctx.closePath();
    ctx.fillStyle = COLORS.ink;
    ctx.fill();
  } else {
    ctx.moveTo(5, 0);
    ctx.lineTo(14, -8);
    ctx.lineTo(23, 0);
    ctx.lineTo(14, 8);
    ctx.closePath();
    ctx.fillStyle = COLORS.gem;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = COLORS.ink;
    ctx.stroke();
  }
  ctx.restore();
}

function drawBall() {
  // A short fading trail shows which way the ball is moving.
  for (let i = 6; i >= 0; i--) {
    const p = pointOnRing(angle - i * 0.045, offset);
    ctx.globalAlpha = i === 0 ? 1 : 0.28 - i * 0.04;
    ctx.fillStyle = COLORS.ball;
    ctx.beginPath();
    ctx.arc(p.x, p.y, BALL - i * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function draw() {
  // Match the canvas to its size on screen so it stays sharp.
  const pixels = Math.round(canvas.clientWidth * devicePixelRatio);
  if (canvas.width !== pixels) canvas.width = canvas.height = pixels;

  const scale = pixels / SIZE;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, SIZE, SIZE);
  const jolt = calmMotion.matches ? 0 : shake * 7;
  ctx.translate(
    SIZE / 2 + (Math.random() - 0.5) * jolt,
    SIZE / 2 + (Math.random() - 0.5) * jolt
  );

  ctx.lineWidth = 6;
  ctx.strokeStyle = COLORS.ink;
  ctx.beginPath();
  ctx.arc(0, 0, RING, 0, Math.PI * 2);
  ctx.stroke();

  items.forEach(drawItem);
  if (state !== "over") drawBall();

  for (const b of bits) {
    ctx.globalAlpha = b.life;
    ctx.fillStyle = b.color;
    ctx.fillRect(b.x - 2.5, b.y - 2.5, 5, 5);
  }
  ctx.globalAlpha = 1;
}

// ---- Loop and input ----
let lastTime = performance.now();

function frame(now) {
  const dt = Math.min(0.033, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;
  if (state === "playing" || state === "ready") update(dt);
  if (state !== "paused") updateEffects(dt);
  draw();
  requestAnimationFrame(frame);
}

addEventListener("pointerdown", (event) => {
  if (event.target.closest("a, button")) return;
  if (event.isPrimary && event.button === 0) press();
});

addEventListener("keydown", (event) => {
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.target.closest?.("a, button")) return;
  if (event.code === "Space" || event.code === "Enter") {
    event.preventDefault();
    press();
  } else if (event.code === "KeyP") {
    togglePause();
  }
});

pauseButton.addEventListener("click", togglePause);

// Pause by itself when you switch tabs.
document.addEventListener("visibilitychange", () => {
  if (document.hidden && state === "playing") togglePause();
});

reset();
setState("ready", `Grab gems, dodge spikes.\n${TAP} to start.`);
requestAnimationFrame(frame);
