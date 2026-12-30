// Full Send: a low-poly time trial racer. This file runs the menu, the driving
// and the camera. Tracks are in track.js and the car's physics are in car.js.

const $ = (id) => document.getElementById(id);
const calmMotion = matchMedia("(prefers-reduced-motion: reduce)");

// ---- Saved progress ----
// runs holds your best go at each track, by its piece letters, so changing a
// track you built starts it afresh.
const saved = { runs: {}, own: [], sound: true, medals: 0 };
try {
  Object.assign(saved, JSON.parse(localStorage.getItem("full-send")));
} catch {
  // Nothing saved yet, or storage is blocked.
}
function store() {
  saved.medals = TRACKS.filter((track) => medalFor(track, saved.runs[track.code]?.time)).length;
  try {
    localStorage.setItem("full-send", JSON.stringify(saved));
  } catch {
    // The game still works, it just won't remember.
  }
}

// ---- State ----
let state = "menu";          // menu, drive, paused, done, build
let world = null;            // the track being shown
let run = null;
let bot = null;              // drives behind the menu
let testing = false;         // driving a track from the builder?
let ghost = null;            // your best run, to race against
let recording = [];
let closeView = false;       // C switches between the two cameras
let leftOver = 0;            // time not yet turned into physics steps
let lostFor = 0;
let clock = 0;
let previous = null;         // where the car was one step ago, for smoothness
let bits = [];               // dust and sparks
let lastCrash = 0;

let renderer = null;
try {
  renderer = new Renderer($("game"));
} catch (error) {
  console.error(error);
  $("menu").innerHTML = "<h1>Full Send</h1>";
  toast("This game needs WebGL 2, which this browser has turned off.", 1e9);
}

const shapes = {};
if (renderer) {
  shapes.car = renderer.upload(buildCarMesh().array);
  shapes.ghost = renderer.upload(buildCarMesh("#ffffff", "#dfe9f5").array);
  shapes.wheel = renderer.upload(buildWheelMesh().array);
}

function setState(next) {
  state = next;
  document.body.dataset.state = next;
  // A pedal that hides under your finger may never hear it lift
  if (next !== "drive") for (const button of document.querySelectorAll("#pedals .down")) {
    button.classList.remove("down");
    held.delete(button.dataset.hold);
  }
  if (next !== "drive") Sound.quiet();
}

function toast(text, time = 2200) {
  $("toast").textContent = text;
  $("toast").classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => $("toast").classList.remove("show"), time);
}

// 83.4567 becomes "1:23.456"
function showTime(seconds) {
  const thousandths = Math.floor(seconds * 1000 + 0.0001);
  const minutes = Math.floor(thousandths / 60000);
  const rest = ((thousandths % 60000) / 1000).toFixed(3);
  return minutes ? `${minutes}:${rest.padStart(6, "0")}` : rest;
}

const MEDALS = ["gold", "silver", "bronze"];
function medalFor(track, time) {
  if (!track.medals || !time) return "";
  return MEDALS[track.medals.findIndex((goal) => time <= goal)] || "";
}

// ---- Loading a track ----
function loadWorld(track, clouds = 16) {
  const layout = layoutTrack(track.code);
  const scenery = buildScenery(layout, track.theme, clouds);
  world = {
    track,
    layout,
    collider: new Collider(layout),
    theme: THEMES[track.theme],
    centre: scenery.centre,
    size: scenery.size,
  };
  shapes.road = renderer.upload(buildTrackMesh(layout, track.theme).array, shapes.road);
  shapes.scenery = renderer.upload(scenery.mesh.array, shapes.scenery);
  marks.clear();
  bits = [];
}

function startDrive(track, fromBuilder = false) {
  if (!renderer) return;
  if (world?.track !== track || state === "build") loadWorld(track);
  testing = fromBuilder;
  $("track-name").textContent = track.name;
  restart();
}

function restart() {
  const { track, layout, collider } = world;
  run = new Run(layout, collider);
  bot = null;
  recording = [];
  previous = null;
  leftOver = 0;
  lostFor = 0;
  bits = [];
  marks.clear();
  const best = saved.runs[track.code];
  ghost = best?.ghost || null;

  // Show the next medal to go for.
  const goal = $("track-goal");
  goal.replaceChildren();
  const next = track.medals && [2, 1, 0].find((i) => !best || best.time > track.medals[i]);
  if (next !== undefined && next !== null) {
    goal.append(medalDot(MEDALS[next]), showTime(track.medals[next]));
  }
  if (best) goal.append(`Best ${showTime(best.time)}`);
  if (!goal.childNodes.length) goal.append("No time set yet");

  $("split").classList.remove("show");
  setState("drive");
  camera.snap = true;
}

function medalDot(kind) {
  const dot = document.createElement("span");
  dot.className = `medal ${kind}`;
  return dot;
}

function retry() {
  if (!run.started) return;
  if (!run.next) return restart(); // no checkpoint yet, so start over
  run.retry();
  previous = null;
  lostFor = 0;
  marks.lift();
  camera.snap = true;
}

function pause() {
  if (state !== "drive") return;
  setState("paused");
  openPanel({ title: "Paused", buttons: [["Keep driving", resume], ["Restart", restart], leaveButton()] });
}
function resume() {
  setState("drive");
}
function leave() {
  if (testing) openBuilder(world.track);
  else openMenu();
}
const leaveButton = () => [testing ? "Back to building" : "All tracks", leave];

function openPanel({ title, time = "", note = "", medals = [], buttons }) {
  $("panel-title").textContent = title;
  $("panel-time").textContent = time;
  $("panel-note").textContent = note;
  $("medals").replaceChildren(...medals);
  $("panel-buttons").replaceChildren(
    ...buttons.map(([text, action], i) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = i ? "plate" : "plate go";
      button.textContent = text;
      button.addEventListener("click", action);
      return button;
    }),
  );
  $("panel-keys").innerHTML =
    state === "paused"
      ? "<kbd>R</kbd> restart, <kbd>Enter</kbd> last checkpoint, <kbd>C</kbd> camera, <kbd>M</kbd> sound"
      : "<kbd>R</kbd> race again, <kbd>Esc</kbd> leave";
  $("panel-buttons").firstChild.focus({ preventScroll: true });
}

function finishRun() {
  const { track } = world;
  const time = run.time;
  const old = saved.runs[track.code];
  const isBest = !old || time < old.time;
  if (isBest) {
    record(true);
    saved.runs[track.code] = { time, splits: run.splits, ghost: recording };
    store();
  }
  const medal = medalFor(track, time);
  Sound.finish(isBest);

  let note = "First time on the board.";
  if (old) note = isBest ? `New best, by ${(old.time - time).toFixed(3)} seconds.` : `${(time - old.time).toFixed(3)} seconds off your best.`;
  const medals = (track.medals || []).map((goal, i) => {
    const row = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = MEDALS[i][0].toUpperCase() + MEDALS[i].slice(1);
    row.append(medalDot(MEDALS[i]), label, showTime(goal));
    row.className = time <= goal ? "won" : "";
    return row;
  });

  const buttons = [["Race again", restart]];
  const next = TRACKS[TRACKS.indexOf(track) + 1];
  if (TRACKS.includes(track) && next) buttons.push(["Next track", () => startDrive(next)]);
  buttons.push(leaveButton());
  setState("done");
  openPanel({
    title: medal ? `${medal[0].toUpperCase() + medal.slice(1)} medal` : `${track.name} finished`,
    time: showTime(time),
    note,
    medals,
    buttons,
  });
}

// ---- Ghosts: a list of positions and rotations, 20 a second ----
const GHOST_GAP = 1 / 20;
function record(force = false) {
  const due = Math.floor(recording.length / 7) * GHOST_GAP;
  if (!force && run.time < due) return;
  const { p, q } = run.car;
  recording.push(...p.map((n) => +n.toFixed(2)), ...q.map((n) => +n.toFixed(3)));
}
function ghostAt(time) {
  const count = Math.floor(ghost.length / 7);
  const at = clamp(time / GHOST_GAP, 0, count - 1.001);
  const i = Math.max(0, Math.floor(at)) * 7;
  if (count < 2) return null;
  return {
    p: mixVec(ghost.slice(i, i + 3), ghost.slice(i + 7, i + 10), at % 1),
    q: quatMix(ghost.slice(i + 3, i + 7), ghost.slice(i + 10, i + 14), at % 1),
  };
}

// ---- The menu ----
function mapOf(layout) {
  // A tiny picture of the track from above
  const points = layout.samples.filter((_, i) => i % 4 === 0).map(({ p }) => [p[0], p[2]]);
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const wide = Math.max(...xs) - left;
  const high = Math.max(...ys) - top;
  const size = Math.max(wide, high);
  const pad = size * 0.06;
  const line = points.map((p) => p.map((n) => n.toFixed(0)).join()).join(" ");
  const box = [left - (size - wide) / 2 - pad, top - (size - high) / 2 - pad, size + pad * 2, size + pad * 2];
  return `<svg viewBox="${box.map((n) => n.toFixed(0)).join(" ")}" stroke-width="${(size * 0.075).toFixed(1)}" aria-hidden="true"><polyline points="${line}"/></svg>`;
}

function trackSign(track, yellow) {
  const sign = document.createElement("button");
  sign.type = "button";
  sign.className = `sign ${yellow ? "yellow" : track.theme}`;
  sign.innerHTML = mapOf(layoutTrack(track.code));
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = track.name;
  sign.append(name);
  const time = saved.runs[track.code]?.time;
  if (time) {
    const best = document.createElement("span");
    best.className = "time";
    best.textContent = showTime(time);
    sign.append(best);
    const medal = medalFor(track, time);
    if (medal) sign.append(medalDot(medal));
  }
  const preview = () => {
    clearTimeout(trackSign.timer);
    trackSign.timer = setTimeout(() => state === "menu" && showOff(track, sign), 180);
  };
  sign.addEventListener("pointerenter", (event) => event.pointerType === "mouse" && preview());
  sign.addEventListener("focus", preview);
  sign.addEventListener("click", () => startDrive(track));
  return sign;
}

// Let the computer drive this track behind the menu.
function showOff(track, sign) {
  document.querySelectorAll(".sign.picked").forEach((other) => other.classList.remove("picked"));
  sign?.classList.add("picked");
  if (world?.track === track && bot) return;
  loadWorld(track);
  run = new Run(world.layout, world.collider);
  bot = new Bot(run, 0.75);
  ghost = null;
  previous = null;
  leftOver = 0;
  camera.snap = true;
}

function openMenu() {
  const last = world?.track;
  setState("menu");
  testing = false;
  bot = null;
  $("signs").replaceChildren(...TRACKS.map((track) => trackSign(track)));
  $("own-signs").replaceChildren(
    ...saved.own.map((track) => {
      const row = document.createElement("div");
      row.className = "row";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "plate";
      edit.textContent = "Edit";
      edit.setAttribute("aria-label", `Edit ${track.name}`);
      edit.addEventListener("click", () => openBuilder(track));
      row.append(trackSign(track, true), edit);
      return row;
    }),
  );
  if (!renderer) return;
  const index = Math.max(0, TRACKS.indexOf(last));
  showOff(TRACKS[index], $("signs").children[index]);
}

// ---- Controls ----
const KEYS = {
  ArrowUp: "gas", KeyW: "gas",
  ArrowDown: "brake", KeyS: "brake",
  ArrowLeft: "left", KeyA: "left",
  ArrowRight: "right", KeyD: "right",
  Space: "slide",
};
const held = new Set();

function readInput() {
  return {
    gas: held.has("gas"),
    brake: held.has("brake"),
    slide: held.has("slide"),
    steer: (held.has("right") ? 1 : 0) - (held.has("left") ? 1 : 0),
  };
}

addEventListener("keydown", (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.target.matches?.("input, textarea, select") || $("code-box").open) return;
  Sound.wake();
  if (state === "build") return builderKey(event);

  if (state === "menu") {
    const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (move) {
      const signs = [...document.querySelectorAll(".sign")];
      const at = signs.indexOf(document.activeElement);
      const from = at < 0 ? signs.findIndex((sign) => sign.classList.contains("picked")) : at;
      signs[clamp(from + move, 0, signs.length - 1)].focus();
      event.preventDefault();
    }
    if (event.code === "KeyM" && !event.repeat) toggleSound();
    return;
  }

  const action = KEYS[event.code];
  if (action) {
    held.add(action);
    if (state === "drive") event.preventDefault();
  }
  if (event.repeat) return;
  if (event.code === "KeyR") restart();
  else if (event.code === "KeyM") toggleSound();
  else if (event.code === "KeyC") closeView = !closeView;
  else if (event.code === "Escape" || event.code === "KeyP") {
    if (state === "drive") pause();
    else if (state === "paused") resume();
    else if (event.code === "Escape") leave();
  } else if ((event.code === "Enter" || event.code === "Backspace") && state === "drive") {
    retry();
    event.preventDefault();
  }
});
addEventListener("keyup", (event) => held.delete(KEYS[event.code]));
addEventListener("blur", () => {
  held.clear();
  pause();
});
document.addEventListener("visibilitychange", () => document.hidden && pause());
// Phones allow sound when a finger lifts, not when it lands
for (const type of ["pointerdown", "pointerup"]) addEventListener(type, () => Sound.wake());

for (const button of document.querySelectorAll("[data-hold]")) {
  const action = button.dataset.hold;
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    button.classList.add("down");
    held.add(action);
  });
  button.addEventListener("touchstart", (event) => event.preventDefault(), { passive: false }); // no zoom or text magnifier
  for (const type of ["pointerup", "pointercancel"]) {
    button.addEventListener(type, () => {
      button.classList.remove("down");
      held.delete(action);
    });
  }
}

function toggleSound() {
  saved.sound = !saved.sound;
  store();
  showSound();
}
function showSound() {
  Sound.setOn(saved.sound);
  for (const button of document.querySelectorAll(".sound")) button.textContent = `Sound: ${saved.sound ? "on" : "off"}`;
}

// Give focus back so Space and Enter don't press the button again.
$("restart").addEventListener("click", (event) => {
  event.currentTarget.blur();
  restart();
});
$("pause").addEventListener("click", (event) => {
  event.currentTarget.blur();
  pause();
});
document.querySelectorAll(".sound").forEach((button) => button.addEventListener("click", toggleSound));

// ---- Skid marks: a loop of dark strips that overwrites the oldest ----
const marks = {
  max: 500,
  data: new Float32Array(500 * 6 * 9),
  at: 0,
  last: [null, null, null, null],
  changed: true,
  clear() {
    this.data.fill(0);
    this.at = 0;
    this.lift();
    this.changed = true;
  },
  lift() {
    this.last = [null, null, null, null];
  },
  add(i, wheel, sideways) {
    if (!wheel.touching || wheel.sliding < 3) {
      this.last[i] = null;
      return;
    }
    const p = addScaled(wheel.point, wheel.normal, 0.03);
    const now = [addScaled(p, sideways, -0.13), addScaled(p, sideways, 0.13)];
    const last = this.last[i];
    if (last && len(sub(last[0], now[0])) < 0.5) return;
    this.last[i] = now;
    if (!last || len(sub(last[0], now[0])) > 4) return;
    const mesh = new Mesh();
    mesh.quad(last[0], last[1], now[1], now[0], "#14161d");
    this.data.set(mesh.data, (this.at % this.max) * 54);
    this.at++;
    this.changed = true;
  },
};

// ---- Dust and sparks ----
function puff(p, v, hex, size, life) {
  if (bits.length < 220) bits.push({ p, v, hex, size, life, full: life });
}
const wobble = (n) => (Math.random() - 0.5) * n;

function addBits(car) {
  car.wheels.forEach((wheel, i) => {
    marks.add(i, wheel, car.axes.right);
    if (!wheel.touching || !wheel.point) return;
    if (car.onGrass && car.speed > 5 && Math.random() < 0.4) {
      puff(wheel.point, [wobble(4), 2 + Math.random() * 3, wobble(4)], world.theme.ground[1], 0.22, 0.6);
    } else if (wheel.sliding > 4 && Math.random() < 0.5) {
      puff(wheel.point, [wobble(2), 1 + Math.random(), wobble(2)], "#e8e9ec", 0.3, 0.5);
    }
  });
  if (car.boosting) {
    const p = add(car.p, mul(car.axes.back, 2.2));
    puff(p, add(mul(car.v, 0.5), [wobble(5), wobble(5), wobble(5)]), "#ffd42e", 0.24, 0.35);
  }
  if (car.bump > 4 && car.bumpPoint) {
    for (let i = 0; i < 3; i++) {
      puff(car.bumpPoint, add(mul(car.v, 0.4), [wobble(12), Math.random() * 7, wobble(12)]), "#fff3c4", 0.12, 0.4);
    }
  }
}

function moveBits(dt) {
  for (const bit of bits) {
    bit.life -= dt;
    bit.v[1] -= 9 * dt;
    bit.p = addScaled(bit.p, bit.v, dt);
  }
  bits = bits.filter((bit) => bit.life > 0 && bit.p[1] > 0);
}

function drawBits(view) {
  const ahead = norm(sub(view.target, view.eye));
  const right = norm(cross(ahead, view.up));
  const up = cross(right, ahead);
  const mesh = new Mesh();
  for (const { p, hex, size, life, full } of bits) {
    const s = size * (0.3 + 0.7 * (life / full));
    const x = mul(right, s);
    const y = mul(up, s);
    mesh.quad(sub(sub(p, x), y), sub(add(p, x), y), add(add(p, x), y), add(sub(p, x), y), hex);
  }
  shapes.bits = renderer.upload(mesh.array, shapes.bits || renderer.upload(new Float32Array(0)));
}

// ---- Camera ----
const camera = { q: [0, 0, 0, 1], p: [0, 0, 0], fov: 1.1, snap: true, spin: 0 };

function chaseView(car, dt) {
  // Swing round to match the car, a little late so turns feel fast.
  const ease = camera.snap ? 1 : 1 - Math.exp(-dt * (car.airTime > 0.1 ? 3.5 : 9));
  camera.q = quatMix(camera.q, car.q, ease);
  const { up, back } = quatAxes(camera.q);
  const speed = len(car.v);
  const upright = innerHeight > innerWidth ? 0.35 : 0; // see more on an upright phone
  const wide = 1.02 + upright + clamp(speed / 70, 0, 1) * 0.32;
  camera.fov = camera.snap ? wide : mix(camera.fov, wide, 1 - Math.exp(-dt * 4));
  camera.snap = false;
  if (closeView) {
    const eye = add(car.p, add(mul(car.axes.up, 0.95), mul(car.axes.back, 0.1)));
    return { eye, target: addScaled(eye, car.axes.back, -10), up: car.axes.up, fov: camera.fov };
  }
  const eye = add(car.p, add(mul(up, 2.5), mul(back, 6.6)));
  eye[1] = Math.max(eye[1], 0.6);
  return { eye, target: add(car.p, add(mul(up, 0.55), mul(back, -4))), up, fov: camera.fov };
}

function menuView(car, dt) {
  const wide = innerWidth > 700;
  if (calmMotion.matches) {
    // A still picture of the whole track
    const { centre, size } = world;
    const eye = add(centre, [size * 0.5, size * 0.9, size * 1.2]);
    return { eye, target: add(centre, [wide ? -size * 0.35 : 0, 0, 0]), up: [0, 1, 0], fov: 0.9 };
  }
  // Circle the car, keeping it to the right of the signs.
  camera.spin += dt * 0.16;
  camera.p = camera.snap ? car.p : mixVec(camera.p, car.p, 1 - Math.exp(-dt * 9));
  camera.snap = false;
  const eye = add(camera.p, [Math.cos(camera.spin) * 15, 6.5, Math.sin(camera.spin) * 15]);
  const right = norm(cross(sub(camera.p, eye), [0, 1, 0]));
  const target = addScaled(addScaled(camera.p, right, wide ? -4.5 : 0), [0, 1, 0], wide ? 0 : -2);
  return { eye, target, up: [0, 1, 0], fov: 0.95 };
}

// ---- Drawing the car ----
function carThings(shape, p, q, { wheels, steer = 0, roll = 0, alpha = 1 } = {}) {
  const axes = quatAxes(q);
  const extra = { alpha, shadow: alpha === 1 };
  const things = [{ shape, place: matPlace(p, axes), ...extra }];
  WHEELS.forEach((spec, i) => {
    const drop = wheels ? wheels[i].drop : 0.26;
    const at = add(add(add(p, mul(axes.right, spec.x)), mul(axes.up, MOUNT_HEIGHT - drop)), mul(axes.back, spec.z));
    const turn = spec.front ? steer * 0.38 : 0;
    const right = add(mul(axes.right, Math.cos(turn)), mul(axes.back, Math.sin(turn)));
    const back = cross(right, axes.up);
    const up = add(mul(axes.up, Math.cos(roll)), mul(back, -Math.sin(roll)));
    things.push({ shape: shapes.wheel, place: matPlace(at, { right, up, back: cross(right, up) }), ...extra });
  });
  return things;
}

// ---- Every frame ----
function driveStep() {
  previous = { p: run.car.p, q: run.car.q };
  let input;
  if (bot) input = bot.input();
  else if (run.finished) input = { gas: false, brake: run.car.speed > 1.5, steer: 0, slide: false };
  else input = readInput();
  const passed = run.step(input);

  if (bot) {
    if (run.finished || run.car.onGrass) {
      // Start the demo again
      run = new Run(world.layout, world.collider);
      bot = new Bot(run, 0.75);
      previous = null;
      camera.snap = true;
    }
    return;
  }
  if (run.started && !run.finished) record();
  if (passed === "checkpoint") {
    Sound.checkpoint();
    showSplit();
  }
  if (passed === "finish") finishRun();
}

function showSplit() {
  const best = saved.runs[world.track.code]?.splits[run.splits.length - 1];
  const now = run.splits.at(-1);
  const gap = best ? now - best : 0;
  const box = $("split");
  box.textContent = best ? `${gap <= 0 ? "−" : "+"}${Math.abs(gap).toFixed(3)}` : showTime(now);
  box.className = `show ${best ? (gap <= 0 ? "ahead" : "behind") : ""}`;
  clearTimeout(showSplit.timer);
  showSplit.timer = setTimeout(() => box.classList.remove("show"), 1600);
}

function updateHud(dt) {
  const { car } = run;
  $("clock").textContent = showTime(run.time);
  $("speed").firstElementChild.textContent = Math.round(car.speed * 3.6);
  const total = run.gates.length - 1;
  $("gates").textContent = total ? `Checkpoint\n${Math.min(run.next, total)} of ${total}` : "";

  // Off the track, upside down or stuck? Offer a way back.
  const lost = run.started && (car.onGrass || car.axes.up[1] < -0.3 || car.speed < 1.5);
  lostFor = lost && car.grounded + car.bump >= 0 ? lostFor + dt : 0;
  const touch = matchMedia("(pointer: coarse)").matches;
  let hint = "";
  if (!run.started) hint = touch ? "Hold Gas to start the clock" : "Hold ↑ or W to start the clock";
  else if (lostFor > 1.1) hint = touch ? "Tap here to go back to the last checkpoint" : "Press Enter to go back to the last checkpoint";
  if ($("hint").textContent !== hint) $("hint").textContent = hint;
  $("hint").style.pointerEvents = lostFor > 1.1 ? "auto" : "none";

  Sound.drive({
    speed: car.speed,
    gas: held.has("gas"),
    sliding: Math.max(...car.wheels.map((wheel) => wheel.sliding)),
    grounded: car.grounded > 0,
    boosting: car.boosting,
  });
  if (car.bump > 3 && clock - lastCrash > 0.18) {
    lastCrash = clock;
    Sound.crash(car.bump);
  }
}
$("hint").addEventListener("click", retry);

let lastFrame = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastFrame) / 1000 || 0);
  lastFrame = now;
  clock += dt;
  if (!world) return;
  tick(dt);
}

function tick(dt) {
  const moving = state === "drive" || state === "done" || (state === "menu" && !calmMotion.matches);
  if (moving) {
    leftOver += dt;
    while (leftOver >= STEP) {
      leftOver -= STEP;
      driveStep();
    }
    addBits(run.car);
    moveBits(dt);
  }
  if (state === "drive") updateHud(dt);

  const things = [{ shape: shapes.scenery }, { shape: shapes.road }];
  let view;
  let focus;
  let reach = 75;
  let fog;
  if (state === "build") {
    ({ view, focus, reach, fog } = builderView(dt));
  } else {
    // Draw the car part-way between its last two steps so it glides.
    const real = run.car;
    const t = leftOver / STEP;
    const p = previous ? mixVec(previous.p, real.p, t) : real.p;
    const q = previous ? quatMix(previous.q, real.q, t) : real.q;
    const car = { p, q, v: real.v, axes: quatAxes(q), airTime: real.airTime };
    const frozen = state === "paused" ? 0 : dt;
    view = state === "menu" ? menuView(car, frozen) : chaseView(car, frozen);
    focus = addScaled(car.p, norm(sub(view.target, view.eye)), state === "menu" ? 0 : 45);
    if (state === "menu" && calmMotion.matches) {
      focus = world.centre;
      reach = world.size * 1.3;
    }
    if (!(closeView && state !== "menu")) {
      things.push(...carThings(shapes.car, p, q, { wheels: real.wheels, steer: real.steer, roll: real.roll }));
    }
    if (ghost && state !== "menu" && run.started) {
      const spot = ghostAt(run.time);
      const near = spot ? len(sub(spot.p, p)) : 0;
      const alpha = clamp((near - 1) / 6, 0, 1) * 0.5;
      if (alpha > 0.02) things.push(...carThings(shapes.ghost, spot.p, spot.q, { alpha }));
    }
    if (marks.changed) {
      shapes.marks = renderer.upload(marks.data, shapes.marks || renderer.upload(new Float32Array(0)));
      marks.changed = false;
    }
    things.push({ shape: shapes.marks, alpha: 0.45, shadow: false, flat: true });
    drawBits(view);
    things.push({ shape: shapes.bits, alpha: 0.9, shadow: false, flat: true });
  }
  renderer.draw({ view, theme: world.theme, things, focus, reach, fog });
}
