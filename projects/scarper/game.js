// Menus, input, the main loop, and everything you see while playing.

const $ = (id) => document.getElementById(id);
const DT = 1 / 120;
const EMPTY = { x: 0, z: 0, jump: false, slide: false };

// ---- Saved things ----
const saved = { best: {}, levels: [], look: 1, volume: 0.7, sound: true, invert: false, follow: true };
try { Object.assign(saved, JSON.parse(localStorage.getItem("scarper"))); } catch { /* start fresh */ }
function save() {
  try { localStorage.setItem("scarper", JSON.stringify(saved)); return true; } catch { return false; }
}
Sound.on = saved.sound;
Sound.volume = saved.volume;

const clockText = (t) => `${Math.floor(t / 60)}:${(Math.floor((t % 60) * 10) / 10).toFixed(1).padStart(4, "0")}`;
const fineText = (t) => `${Math.floor(t / 60)}:${(Math.floor((t % 60) * 100) / 100).toFixed(2).padStart(5, "0")}`;
const medalFor = (level, t) => (level.par ? ["gold", "silver", "bronze"].find((_, i) => t <= level.par[i]) : undefined);

function toast(text) {
  $("toast").textContent = text;
  $("toast").classList.add("on");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => $("toast").classList.remove("on"), 2400);
}
// A small dialog. Resolves to true or the typed text, or null if cancelled.
function ask(text, yes, typing) {
  const box = $("ask"), input = $("ask-input");
  $("ask-text").textContent = text;
  $("ask-yes").textContent = yes;
  input.hidden = typing === undefined;
  input.value = typing || "";
  box.returnValue = "";
  box.showModal();
  if (!input.hidden) input.select();
  return new Promise((done) => {
    box.onclose = () => done(box.returnValue === "yes" ? (input.hidden ? true : input.value.trim()) : null);
  });
}

// ---- Input ----
const keys = new Set();
const pressed = { jump: false, slide: false, dash: false };
const mouse = { dx: 0, dy: 0 };
const touch = { x: 0, y: 0, jump: false, slide: false }; // touch.js fills this in
const BINDS = { Space: "jump", ShiftLeft: "slide", ShiftRight: "slide", KeyC: "slide", KeyE: "dash", KeyF: "dash" };
const locked = () => document.pointerLockElement === $("game");
const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || $("ask").open;

addEventListener("keydown", (e) => {
  if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
  const playing = Game.state === "play";
  if (playing && (e.code === "Space" || e.code.startsWith("Arrow"))) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  Touch.show(false); // you have a keyboard after all
  if (playing) {
    if (BINDS[e.code]) pressed[BINDS[e.code]] = true;
    if (e.code === "KeyR") Game.retry();
    if (e.code === "KeyT") Game.restart();
  }
  if (e.code === "Escape") {
    if (playing) Game.testing ? Game.backToEditor() : Game.pause();
    else if (Game.state === "pause" && performance.now() - Game.pausedAt > 300) Game.resume();
  }
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("blur", () => {
  keys.clear();
  if (Game.state === "play" && !Game.testing && Game.run.moving) Game.pause();
});
document.addEventListener("visibilitychange", () => { // you switched tab or app
  if (document.hidden && Game.state === "play" && !Game.testing) Game.pause();
  if (Sound.ctx) document.hidden ? Sound.ctx.suspend() : Sound.ctx.resume();
});
addEventListener("mousemove", (e) => {
  if (Game.state !== "play" || !(locked() || e.buttons)) return;
  mouse.dx += clamp(e.movementX, -250, 250);
  mouse.dy += clamp(e.movementY, -250, 250);
});
$("game").addEventListener("mousedown", (e) => {
  if (Game.state !== "play") return;
  if (locked()) { if (e.button === 0) pressed.dash = true; else if (e.button === 2) pressed.slide = true; }
  else grab();
});
$("game").addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("pointerlockchange", () => {
  if (!locked() && Game.state === "play") Game.testing ? Game.backToEditor() : Game.pause();
});
function grab() {
  if (Touch.on) return;
  try { $("game").requestPointerLock?.()?.catch?.(() => {}); } catch { /* dragging still works */ }
}
function release() { if (locked()) document.exitPointerLock(); }

const pad = { last: [] };
function readInput(dt, cam) {
  let sx = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0), sy = (keys.has("KeyW") ? 1 : 0) - (keys.has("KeyS") ? 1 : 0);
  let jump = touch.jump || keys.has("Space"), slide = touch.slide || keys.has("ShiftLeft") || keys.has("ShiftRight") || keys.has("KeyC");
  sx += touch.x; sy += touch.y;
  let lx = mouse.dx * 0.0024 * saved.look, ly = mouse.dy * 0.0022 * saved.look;
  mouse.dx = mouse.dy = 0;
  lx += ((keys.has("ArrowRight") ? 1 : 0) - (keys.has("ArrowLeft") ? 1 : 0)) * 2.6 * dt;
  ly += ((keys.has("ArrowDown") ? 1 : 0) - (keys.has("ArrowUp") ? 1 : 0)) * 1.7 * dt;
  const g = [...(navigator.getGamepads?.() || [])].find((p) => p && p.mapping === "standard");
  if (g) {
    const dead = (v) => (Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84), down = g.buttons.map((b) => b.pressed || b.value > 0.4);
    const hit = (i) => down[i] && !pad.last[i];
    sx += dead(g.axes[0]); sy -= dead(g.axes[1]);
    lx += dead(g.axes[2]) * 3.4 * dt * saved.look; ly += dead(g.axes[3]) * 2.2 * dt * saved.look;
    jump ||= down[0]; slide ||= down[1] || down[6];
    if (hit(0)) pressed.jump = true;
    if (hit(1) || hit(6)) pressed.slide = true;
    if (hit(2) || hit(5) || hit(7)) pressed.dash = true;
    if (hit(3)) Game.retry();
    if (hit(9)) Game.pause();
    pad.last = down;
  }
  cam.look(lx, saved.invert ? -ly : ly);
  const l = Math.hypot(sx, sy);
  if (l > 1) { sx /= l; sy /= l; }
  const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw);
  return { x: fx * sy - fz * sx, z: fz * sy + fx * sx, jump, slide };
}

// ---- The game ----
const TRICKS = { slidejump: "Slide jump", slamjump: "Slam jump", dashjump: "Dash jump", walljump: "Wall kick", wallrun: "Wall run", dash: "Dash", slamland: "Slam" };

const Game = {
  state: "menu", time: 0, bank: 0, testing: false, freeze: 0, dying: 0, finishing: 0, tricks: [], trickTime: 0,
  show(state) {
    this.state = state;
    document.body.dataset.state = state;
    document.body.classList.toggle("testing", this.testing && state === "play");
    keys.clear();
    Touch.clear();
    pressed.jump = pressed.slide = pressed.dash = false;
    if (state !== "play") { release(); Sound.air(0, false); }
  },
  load(level) {
    this.level = level;
    this.theme = THEMES[level.theme] || THEMES.dawn;
    document.body.dataset.theme = level.theme;
    this.run = new Run(level);
    this.begin();
  },
  // Put the goat and camera where the player is
  begin() {
    const p = this.run.player;
    this.prev = [p.x, p.y, p.z];
    this.bank = 0; this.dying = 0; this.finishing = 0; this.freeze = 0;
    this.goat = new Goat();
    this.goat.yaw = p.yaw;
    this.at = [...this.prev]; this.blend = 0;
    this.goat.update(DT, p, this.at);
    this.camera.snap(p.yaw, this.prev);
    this.tricks.length = 0;
    $("fade").classList.remove("on");
    $("tricks").classList.remove("on");
    Dust.clear();
  },
  play(level, testing = false) {
    Sound.start();
    this.testing = testing;
    this.load(level);
    this.show("play");
    $("game").focus();
    grab();
  },
  restart() {
    this.run.restart();
    this.begin();
    if (this.state !== "play") { this.show("play"); grab(); }
  },
  retry() {
    if (this.run.done || this.dying) return;
    this.run.player.die();
  },
  pause() {
    if (this.state !== "play") return;
    this.pausedAt = performance.now();
    this.show("pause");
    $("resume").focus();
  },
  resume() { this.show("play"); $("game").focus(); grab(); },
  backToEditor() { this.testing = false; Editor.open(this.level, true); },
  menu() {
    this.testing = false;
    this.show("menu");
    drawMenu();
    preview(LEVELS.includes(this.level) || saved.levels.includes(this.level) ? this.level : LEVELS[0], true);
  },

  // Turn what happened in the simulation into sound, dust and shake
  react(e) {
    const p = this.run.player, top = this.theme.blocks[0][1], cam = this.camera;
    Sound.play(e.k, e);
    this.goat.react(e);
    if (TRICKS[e.k]) {
      if (this.tricks.length >= 6) this.tricks.shift();
      this.tricks.push(TRICKS[e.k]);
      this.trickTime = 1.6;
      $("tricks").textContent = this.tricks.join(" + ");
      $("tricks").classList.add("on");
    }
    const feet = p.y + 0.08;
    switch (e.k) {
      case "jump": Dust.burst(5, p.x, feet, p.z, WHITE, { speed: 3 }); break;
      case "slidejump": case "dashjump": Dust.burst(10, p.x, feet, p.z, WHITE, { speed: 4 }); Dust.ring(p.x, feet, p.z, 3, WHITE); break;
      case "slamjump": Dust.ring(p.x, feet, p.z, 6, GOLD, 0.5); Dust.burst(16, p.x, feet, p.z, GOLD, { speed: 5, up: 9, glow: 0.5 }); break;
      case "land": if (e.impact > 9) Dust.burst(clamp(e.impact * 0.5, 4, 14), p.x, feet, p.z, top, { speed: clamp(e.impact * 0.3, 3, 8) }); if (e.impact > 22) cam.shake = 0.1; break;
      case "slamland": Dust.ring(p.x, feet, p.z, 7, WHITE, 0.45); Dust.burst(22, p.x, feet, p.z, top, { speed: 11, up: 4 }); cam.shake = 0.28; this.freeze = 0.03; break;
      case "walljump": Dust.burst(9, p.x - e.nx * 0.4, p.y + 0.5, p.z - e.nz * 0.4, WHITE, { speed: 3.5 }); break;
      case "dash": this.freeze = 0.03; cam.kick = 0.16; cam.shake = 0.05; Dust.burst(12, p.x, p.y + 0.8, p.z, SCARF, { speed: 5, up: 3, glow: 0.6, fall: 2 }); break;
      case "bounce": Dust.ring(p.x, feet, p.z, 5, GOLD); cam.kick = 0.08; break;
      case "boost": cam.kick = 0.2; Dust.burst(12, p.x, feet, p.z, hex("#5af2ff"), { speed: 5, glow: 0.8 }); break;
      case "shard": Dust.burst(10, e.o.x, e.o.y, e.o.z, GOLD, { speed: 4, up: 4, glow: 0.7, size: 0.14 }); break;
      case "crystal": Dust.burst(18, e.o.x, e.o.y, e.o.z, SCARF, { speed: 6, up: 5, glow: 0.8 }); this.freeze = 0.03; break;
      case "check": Dust.ring(e.o.x, e.o.y0 + 0.15, e.o.z, 6, SCARF, 0.6); Dust.burst(14, e.o.x, e.o.y0 + 0.4, e.o.z, SCARF, { speed: 3, up: 8, glow: 0.4 }); break;
      case "goal": Dust.ring(e.o.x, e.o.y0 + 0.2, e.o.z, 10, GOLD, 0.8); for (const c of [GOLD, SCARF, WHITE, hex("#5af2ff")]) Dust.burst(16, p.x, p.y + 1, p.z, c, { speed: 8, up: 13, life: 1.5, glow: 0.4 }); this.finishing = 1.1; break;
      case "die": Dust.burst(26, p.x, p.y + 0.8, p.z, SCARF, { speed: 8, up: 6, glow: 0.3 }); cam.shake = 0.2; this.dying = 0.42; break;
    }
  },

  update(dt) {
    this.time += dt;
    const run = this.run, p = run.player, playing = this.state === "play";
    if (this.state === "pause") return;
    const input = playing ? readInput(dt, this.camera) : { ...EMPTY };
    if (this.freeze > 0) this.freeze -= dt;
    else this.bank += dt;
    while (this.bank >= DT) {
      this.bank -= DT;
      this.prev = [p.x, p.y, p.z];
      input.jumpPressed = pressed.jump; input.slidePressed = pressed.slide; input.dashPressed = pressed.dash;
      pressed.jump = pressed.slide = pressed.dash = false;
      const offset = p.stepOffset;
      run.step(DT, input);
      // A step up is smoothed by stepOffset, so don't smooth it twice
      if (Math.abs(p.stepOffset) > Math.abs(offset) + 0.05) this.prev[1] = p.y;
      for (const e of p.events.splice(0)) this.react(e);
    }
    const a = this.bank / DT;
    this.blend = a;
    this.at = [lerp(this.prev[0], p.x, a), lerp(this.prev[1], p.y, a) - p.stepOffset, lerp(this.prev[2], p.z, a)];
    this.goat.update(dt, p, this.at);
    if (this.goat.stepped && !p.dead) {
      Sound.play("step");
      if (p.speed > 8) Dust.burst(1, p.x, p.y + 0.06, p.z, this.theme.blocks[0][1], { speed: 1, size: 0.14, life: 0.35 });
    }
    if (p.sliding) for (let i = 0; i < 2; i++) Dust.add(p.x + (Math.random() - 0.5) * 0.6, p.y + 0.06, p.z + (Math.random() - 0.5) * 0.6, p.vx * 0.3, 1 + Math.random() * 2, p.vz * 0.3, 0.4, 0.17, WHITE);
    if ((p.wallSliding || p.wallRunning) && p.wall && Math.random() < dt * 45) Dust.add(p.x - p.wall.nx * 0.4, p.y + 0.2, p.z - p.wall.nz * 0.4, p.wall.nx, 1.5, p.wall.nz, 0.35, 0.14, WHITE);
    if (p.dashing > 0 || (!p.grounded && p.speed > 16)) Dust.add(this.at[0], this.at[1] + 0.4 + Math.random() * 0.9, this.at[2], 0, 0, 0, 0.3, 0.2, p.dashing > 0 ? SCARF : WHITE, { fall: 0, glow: 0.5 });
    Dust.update(dt);

    if (playing) {
      this.camera.update(dt, p, this.at, run.world, saved);
      Sound.air(p.dead ? 0 : Math.hypot(p.speed, p.grounded ? 0 : p.vy), p.sliding || p.wallSliding);
      this.updateHud(dt, p);
      if (this.dying > 0) {
        this.dying -= dt;
        if (this.dying < 0.2) $("fade").classList.add("on");
        if (this.dying <= 0) { run.retry(); this.begin(); }
      }
      if (this.finishing > 0 && (this.finishing -= dt) <= 0) this.finish();
    } else if (this.state === "finish") {
      this.camera.yaw += dt * 0.25;
      this.camera.update(dt, p, this.at, run.world, { follow: false });
      Sound.air(0, false);
    } else {
      // Menu: circle slowly round the start, keeping it clear of the panel
      const t = this.time * 0.07 + 0.6, s = run.world.spawn, wide = innerWidth > 900 ? 1 : 0;
      const eye = [s.x + Math.sin(t) * 12, s.y + 5.5, s.z + Math.cos(t) * 12];
      const lx = -Math.cos(t), lz = Math.sin(t);
      this.camera.eye = eye;
      this.camera.target = [s.x + lx * 4.6 * wide, s.y + 1.4, s.z + lz * 4.6 * wide];
      this.camera.fov = 1; this.camera.roll = 0;
    }
  },
  updateHud(dt, p) {
    const run = this.run;
    $("clock").textContent = clockText(run.time);
    const all = run.world.shards.length;
    $("count").textContent = `${run.shards} of ${all}`;
    $("count").hidden = !all;
    const speed = Math.round(p.speed);
    if (speed !== this.shown) {
      this.shown = speed;
      $("pace").firstElementChild.textContent = speed;
      $("pace").style.setProperty("--fill", `${clamp(speed / 30, 0, 1) * 100}%`);
    }
    if (p.grounded && !p.sliding && this.trickTime > 0 && (this.trickTime -= dt) <= 0) {
      $("tricks").classList.remove("on");
      this.tricks.length = 0;
    }
    let sign = null, near = 6.5;
    for (const o of run.world.signs) {
      const d = Math.hypot(o.x - p.x, o.y - p.y - 0.7, o.z - p.z);
      if (d < near) { near = d; sign = o; }
    }
    if (sign && sign.def.text) $("hint").textContent = Touch.on ? Touch.words(sign.def.text) : sign.def.text;
    $("hint").classList.toggle("on", !!(sign && sign.def.text));
  },
  finish() {
    const { run, level } = this;
    if (this.testing) { this.backToEditor(); toast(`You finished it in ${fineText(run.time)}`); return; }
    const old = saved.best[level.id], better = !old || run.time < old.time;
    const best = { time: better ? run.time : old.time, shards: Math.max(run.shards, old?.shards || 0) };
    saved.best[level.id] = best;
    save();
    const medal = medalFor(level, run.time), up = level.par?.[["gold", "silver", "bronze"].indexOf(medal) - 1] ?? (medal ? null : level.par?.[2]);
    $("finish-name").textContent = level.name;
    $("finish-time").textContent = fineText(run.time);
    const m = $("finish-medal");
    m.textContent = "";
    if (medal) { const dot = document.createElement("span"); dot.className = `medal ${medal}`; m.append(dot, `${medal[0].toUpperCase()}${medal.slice(1)} medal. `); }
    if (up) m.append(`${["Gold", "Silver", "Bronze"][level.par.indexOf(up)]} is ${clockText(up)}.`);
    const rows = [["Best time", better && old ? `${fineText(best.time)}, beating ${fineText(old.time)}` : fineText(best.time)], ["Falls", run.deaths]];
    if (run.world.shards.length) rows.push(["Shards", `${run.shards} of ${run.world.shards.length}`]);
    $("finish-rows").replaceChildren(...rows.map(([k, v]) => {
      const tr = document.createElement("tr");
      for (const text of [k, v]) { const td = document.createElement("td"); td.textContent = text; tr.append(td); }
      return tr;
    }));
    $("next").hidden = !LEVELS[LEVELS.indexOf(level) + 1] || !LEVELS.includes(level);
    this.show("finish");
    ($("next").hidden ? $("again") : $("next")).focus();
  },

  render() {
    const R = this.renderer;
    if (this.state === "edit") return Editor.render(R, this.time);
    const p = this.run.player;
    R.begin();
    drawWorld(R, this.run.world, this.theme, this.time, { a: this.blend });
    if (!p.dead) {
      this.goat.draw(R);
      // A marker straight below, so you can judge where you'll land
      const hit = this.run.world.cast([this.at[0], this.at[1] + 0.3, this.at[2]], [0, -1, 0], 40);
      if (hit) {
        const drop = hit.t - 0.3, s = 0.95 + clamp(drop / 12, 0, 1) * 0.5, [nx, ny, nz] = hit.n;
        const m = Mat.place(this.at[0], this.at[1] - drop + 0.03, this.at[2], Math.atan2(nz, ny), 0, -Math.atan2(nx, ny), s, 0.01, s);
        R.add("cube", m, s, 0.01, s, INK, { look: DISC, alpha: 0.42, clear: true });
        if (drop > 1.2) {
          const m2 = Mat.place(this.at[0], this.at[1] - drop + 0.05, this.at[2], Math.atan2(nz, ny), 0, -Math.atan2(nx, ny), s * 1.5, 0.01, s * 1.5);
          R.add("cube", m2, s * 1.5, 0.01, s * 1.5, WHITE, { look: DISC, alpha: 0.8, extra: 0.8, clear: true });
        }
      }
    }
    Dust.draw(R);
    R.draw(this.theme, this.camera, this.at, this.time);
  },
};

// ---- Menu ----
function preview(level, force) {
  if (!force && Game.level === level) return;
  Game.load(level);
}
function button(text, cls, click) {
  const b = document.createElement("button");
  b.type = "button"; b.className = cls; b.textContent = text;
  b.addEventListener("click", click);
  return b;
}
function routeRow(level, extras) {
  const row = document.createElement("div");
  row.className = "route";
  const go = button("", "go", () => Game.play(level));
  const map = document.createElement("canvas");
  map.width = 980; map.height = 144;
  drawMap(map, level);
  const words = document.createElement("span");
  words.className = "words";
  const add = (cls, text) => { const s = document.createElement("span"); s.className = cls; s.textContent = text; words.append(s); return s; };
  add("name", level.name);
  add("about", level.about || "");
  const best = saved.best[level.id];
  if (best) {
    const s = add("best", clockText(best.time)), medal = medalFor(level, best.time);
    if (medal) { const dot = document.createElement("span"); dot.className = `medal ${medal}`; dot.title = `${medal} medal`; s.prepend(dot); }
  }
  go.append(map, words);
  for (const on of ["mouseenter", "focus"]) go.addEventListener(on, () => preview(level));
  row.append(go);
  if (extras.length) {
    const more = document.createElement("div");
    more.className = "extra";
    more.append(...extras);
    row.append(more);
  }
  return row;
}
function drawMenu() {
  $("routes").replaceChildren(...LEVELS.map((level) => {
    const row = routeRow(level, []);
    row.append(button("Edit a copy", "copy", () => Editor.open(copyLevel(level))));
    return row;
  }));
  const own = saved.levels.map((level) => routeRow(level, [
    button("Edit", "link", () => Editor.open(level)),
    button("Copy code", "link", () => copyCode(level)),
    button("Delete", "link", async () => {
      if (!(await ask(`Delete “${level.name}”? You can't undo this.`, "Delete level"))) return;
      saved.levels.splice(saved.levels.indexOf(level), 1);
      delete saved.best[level.id];
      save();
      if (Game.level === level) preview(LEVELS[0]);
      drawMenu();
    }),
  ]));
  if (!own.length) {
    const p = document.createElement("p");
    p.textContent = "Build one from scratch, or start from a copy of a level above.";
    own.push(p);
  }
  $("own").replaceChildren(...own);
}

// ---- Buttons ----
$("resume").onclick = () => Game.resume();
$("restart").onclick = $("again").onclick = () => Game.restart();
$("checkpoint").onclick = () => { Game.resume(); Game.retry(); };
$("next").onclick = () => Game.play(LEVELS[LEVELS.indexOf(Game.level) + 1]);
$("back-edit").onclick = () => Game.backToEditor();
for (const b of document.querySelectorAll(".to-menu")) b.onclick = () => Game.menu();
for (const b of document.querySelectorAll(".sound")) {
  const label = () => (b.textContent = `Sound: ${saved.sound ? "on" : "off"}`);
  b.onclick = () => { Sound.start(); Sound.on = saved.sound = !saved.sound; Sound.level(); save(); label(); };
  label();
}
$("sense").value = saved.look;
$("volume").value = saved.volume;
$("invert").checked = saved.invert;
$("follow").checked = saved.follow;
$("sense").oninput = (e) => { saved.look = +e.target.value; save(); };
$("volume").oninput = (e) => { saved.volume = Sound.volume = +e.target.value; Sound.level(); save(); };
$("invert").onchange = (e) => { saved.invert = e.target.checked; save(); };
$("follow").onchange = (e) => { saved.follow = e.target.checked; save(); };

// ---- Go ----
addEventListener("load", () => {
  try { Game.renderer = new Renderer($("game")); } catch (error) {
    console.error(error);
    $("guide").textContent = "Scarper needs WebGL 2, which this browser has turned off or doesn't support. Try a recent version of Chrome, Edge, Firefox or Safari.";
    return;
  }
  Game.camera = new ChaseCamera();
  Game.menu();
  let last = performance.now(), slow = 0, seen = 0;
  requestAnimationFrame(function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.1);
    last = now;
    if (Game.manual) return;
    Game.tick(dt);
    // Draw fewer pixels if the machine can't keep up
    if (dt < 0.09) { slow += dt; seen++; }
    if (seen >= 90) {
      if (slow / seen > 1 / 45 && Game.renderer.scale > 0.55) Game.renderer.scale -= 0.15;
      slow = seen = 0;
    }
  });
});
Game.tick = function (dt) {
  if (this.state === "edit") { this.time += dt; Editor.update(dt); } else this.update(dt);
  this.render();
};
