// The level editor. Everything you place is an entry in level.objects.

// ---- Sharing levels as text ----
const KEEP = ["w", "h", "d", "r", "c", "dx", "dy", "dz", "period", "phase", "power", "text"];
const LIMITS = { x: 2000, y: 400, z: 2000, w: 400, h: 400, d: 400, dx: 400, dy: 400, dz: 400, period: 60, phase: 1, power: 60, r: 3, c: 3 };

// Turn anything (a pasted code, say) into a level that is safe to load, or throw
function cleanLevel(raw) {
  if (!raw || !Array.isArray(raw.objects)) throw new Error("not a level");
  const objects = [];
  for (const o of raw.objects.slice(0, 3000)) {
    if (!o || !Object.hasOwn(KINDS, o.t)) continue;
    const out = { t: o.t };
    for (const k of ["x", "y", "z", ...KEEP]) {
      if (k === "text") { if (KINDS[o.t].text) out.text = String(o.text ?? "").slice(0, 240); continue; }
      const v = o[k];
      if (v === undefined && k !== "x" && k !== "y" && k !== "z") continue;
      if (typeof v !== "number" || !Number.isFinite(v)) throw new Error("bad number");
      const small = ["w", "h", "d"].includes(k) ? 0.1 : k === "period" ? 0.5 : k === "power" ? 5 : ["r", "c", "phase"].includes(k) ? 0 : -LIMITS[k];
      out[k] = clamp(["r", "c"].includes(k) ? Math.round(v) : v, small, LIMITS[k]);
    }
    if (KINDS[o.t].once && objects.some((q) => q.t === o.t)) continue;
    objects.push(out);
  }
  if (!objects.some((o) => o.t === "spawn")) throw new Error("no start");
  return { name: String(raw.name || "Untitled").slice(0, 40), theme: Object.hasOwn(THEMES, raw.theme) ? raw.theme : "dawn", objects };
}
async function squeeze(bytes, Stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new Stream("deflate-raw"))).arrayBuffer());
}
async function toCode({ name, theme, objects }) {
  const bytes = await squeeze(new TextEncoder().encode(JSON.stringify({ name, theme, objects })), CompressionStream);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
async function fromCode(code) {
  const s = atob(code.replace(/\s/g, ""));
  const bytes = await squeeze(Uint8Array.from(s, (c) => c.charCodeAt(0)), DecompressionStream);
  return cleanLevel(JSON.parse(new TextDecoder().decode(bytes)));
}
async function copyCode(level) {
  const code = await toCode(level);
  try {
    await navigator.clipboard.writeText(code);
    toast("Level code copied");
  } catch {
    ask("Copy this code to share the level.", "Close", code);
  }
}
const newId = () => `own-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const copyLevel = (level) => ({ id: newId(), name: `${level.name} copy`.slice(0, 40), theme: level.theme, objects: JSON.parse(JSON.stringify(level.objects)) });
const starter = () => ({
  id: newId(), name: "My level", theme: "dawn",
  objects: [
    { t: "spawn", x: 0, y: 0.1, z: 4, r: 3 },
    { t: "block", x: 0, y: -8, z: 0, w: 10, h: 16, d: 14, c: 0 },
    { t: "block", x: 0, y: -7.5, z: -18, w: 8, h: 17, d: 10, c: 0 },
    { t: "goal", x: 0, y: 1.1, z: -20, r: 3 },
  ],
});

$("new-level").onclick = () => Editor.open(starter());
$("use-code").onclick = async () => {
  const code = await ask("Paste a level code.", "Add level", "");
  if (!code) return;
  try {
    const level = { id: newId(), ...(await fromCode(code)) };
    saved.levels.push(level);
    drawMenu();
    toast(save() ? `Added “${level.name}”` : "Added, but this browser won't save it");
  } catch {
    toast("That code didn't work. Copy the whole code and try again.");
  }
};

// ---- The editor ----
const TOOL_COLOURS = { block: "#4fae7b", ramp: "#e0a458", mover: "#6fb2c9", crumble: "#e8dccb", bounce: "#ffc931", boost: "#5af2ff", spikes: "#e5243f", crystal: "#ff4b30", shard: "#ffc931", check: "#ffffff", sign: "#b98a6a", spawn: "#7f8fe8", goal: "#ff8a6d" };
const FACES = [["x", 1, "w"], ["x", -1, "w"], ["y", 1, "h"], ["y", -1, "h"], ["z", 1, "d"], ["z", -1, "d"]];
const AXIS = { x: 0, y: 1, z: 2 };

const Editor = {
  tool: "select", sel: null, drag: null, hover: null, ghost: null, last: {}, plane: 0, turn: 3,
  cursor: null, eye: [0, 12, 20], yaw: Math.PI, pitch: 0.5,

  open(level, returning) {
    Sound.start();
    this.level = level;
    if (!returning) {
      this.undo = []; this.redo = []; this.sel = null; this.tool = "select";
      const s = level.objects.find((o) => o.t === "spawn");
      this.yaw = yawOf(s.r) + 0.5; this.pitch = 0.6;
      this.eye = [s.x - Math.sin(this.yaw) * 17, s.y + 13, s.z - Math.cos(this.yaw) * 17];
      this.plane = s.y - 0.1;
    }
    this.fresh = !saved.levels.includes(level);
    this.drag = this.ghost = null;
    this.world = null;
    this.rebuild();
    Game.testing = false;
    Game.show("edit");
    $("ed-name").value = level.name;
    $("ed-theme").value = level.theme;
    $("ed-status").textContent = "";
    this.setTool(this.tool);
  },
  rebuild() {
    const backdrop = this.world?.backdrop;
    this.world = new World(this.level);
    this.world.backdrop = backdrop;
    this.theme = THEMES[this.level.theme];
    document.body.dataset.theme = this.level.theme;
  },
  // Remember how things were, then make a change
  change(fn) {
    const before = JSON.stringify(this.level.objects);
    fn();
    this.commit(before);
  },
  commit(before) {
    if (before === JSON.stringify(this.level.objects)) return;
    this.undo.push(before);
    if (this.undo.length > 100) this.undo.shift();
    this.redo.length = 0;
    this.changed();
  },
  changed() {
    this.rebuild();
    this.store();
    this.showProps();
    $("ed-undo").disabled = !this.undo.length;
    $("ed-redo").disabled = !this.redo.length;
  },
  store() {
    if (this.fresh) { saved.levels.push(this.level); this.fresh = false; }
    delete saved.best[this.level.id]; // an old time means nothing on a changed level
    $("ed-status").textContent = save() ? "Saved" : "Not saved. Copy the level code to keep it.";
  },
  step(from, to) {
    if (!from.length || this.drag) return;
    const index = this.level.objects.indexOf(this.sel);
    to.push(JSON.stringify(this.level.objects));
    this.level.objects = JSON.parse(from.pop());
    this.sel = this.level.objects[index] || null;
    this.changed();
  },

  setTool(tool) {
    this.tool = tool;
    if (tool !== "select") this.sel = null;
    for (const b of $("ed-tools").children) b.setAttribute("aria-pressed", b.dataset.tool === tool);
    this.showProps();
    $("ed-undo").disabled = !this.undo.length;
    $("ed-redo").disabled = !this.redo.length;
    if (Touch.on) $("ed-help").textContent = tool === "select"
      ? "Tap to select, then drag to move it. Drag anywhere else to look. Two fingers to fly, pinch to go closer."
      : "Tap to place. Drag to look. Two fingers to fly, pinch to go closer.";
    else $("ed-help").textContent = tool === "select"
      ? "Click to select. Drag to move, or hold Shift to move up and down. Drag a dot to resize. Drag the sky or right-drag to look, W A S D to fly, Q and E for down and up."
      : "Click to place. Press Z to turn it, [ and ] to move the grid down and up, and Esc when you're done.";
  },

  // ---- Where the mouse is pointing ----
  ray() {
    return Game.renderer.ray(this.cursor[0], this.cursor[1], this.camera());
  },
  camera() {
    const c = Math.cos(this.pitch), d = [Math.sin(this.yaw) * c, -Math.sin(this.pitch), Math.cos(this.yaw) * c];
    return { eye: this.eye, target: this.eye.map((v, i) => v + d[i]), fov: 1.05, roll: 0 };
  },
  project(p) {
    const m = Game.renderer.viewProjection;
    if (!m) return null;
    const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    if (w <= 0) return null;
    const at = (r) => (m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]) / w;
    return [(at(0) * 0.5 + 0.5) * innerWidth, (0.5 - at(1) * 0.5) * innerHeight];
  },
  size(def) {
    const s = KINDS[def.t].size;
    return { w: def.w ?? s[0], h: def.h ?? s[1], d: def.d ?? s[2] };
  },
  handles() {
    if (!this.sel || this.tool !== "select") return [];
    const o = this.sel, out = [];
    if (KINDS[o.t].sized) {
      const s = this.size(o);
      for (const [axis, sign, key] of FACES) {
        const p = [o.x, o.y, o.z];
        p[AXIS[axis]] += (sign * s[key]) / 2;
        if (axis !== "y") p[1] = Math.max(o.y, o.y + s.h / 2 - 2.5); // keep them in reach on tall cliffs
        out.push({ p, axis, sign, key });
      }
    }
    if (KINDS[o.t].moves) out.push({ p: [o.x + (o.dx || 0), o.y + (o.dy || 0), o.z + (o.dz || 0)], end: true });
    return out;
  },
  handleAt() {
    let best = null, near = Touch.on ? 24 : 16;
    for (const h of this.handles()) {
      const s = this.project(h.p);
      if (!s) continue;
      const d = Math.hypot(s[0] - this.cursor[0], s[1] - this.cursor[1]);
      if (d < near) { near = d; best = h; }
    }
    return best;
  },
  // Where the ray crosses a flat plane through p facing n
  cross(dir, p, n) {
    const speed = dir[0] * n[0] + dir[1] * n[1] + dir[2] * n[2];
    if (Math.abs(speed) < 1e-4) return null;
    const t = ((p[0] - this.eye[0]) * n[0] + (p[1] - this.eye[1]) * n[1] + (p[2] - this.eye[2]) * n[2]) / speed;
    return t > 0 && t < 400 ? this.eye.map((v, i) => v + dir[i] * t) : null;
  },
  upright(dir) { const l = Math.hypot(dir[0], dir[2]) || 1; return [dir[0] / l, 0, dir[2] / l]; },

  // What clicking right now would place
  aim() {
    this.ghost = null;
    if (this.tool === "select" || !this.cursor) return;
    const kind = KINDS[this.tool], dir = this.ray();
    const def = { t: this.tool, x: 0, y: 0, z: 0, ...(this.last[this.tool] || {}) };
    if (kind.sized) Object.assign(def, this.size(def));
    if (kind.turns) def.r = this.turn;
    if (kind.moves) { def.dx ??= 8; def.dy ??= 0; def.dz ??= 0; def.period ??= 5; def.phase ??= 0; }
    if (kind.power) def.power ??= 22;
    if (kind.text) def.text = "Write your hint here.";
    const s = this.size(def), half = [s.w / 2, s.h / 2, s.d / 2];
    const hit = this.world.cast(this.eye, dir, 200, 0, this.world.objects);
    let p, n = [0, 1, 0];
    if (hit) { p = this.eye.map((v, i) => v + dir[i] * hit.t); n = hit.n; } else p = this.cross(dir, [0, this.plane, 0], n);
    if (!p) return;
    const flat = Math.max(...n.map(Math.abs)) > 0.99, at = p.map((v, i) => {
      if (flat && Math.abs(n[i]) > 0.9) return v + Math.sign(n[i]) * half[i];
      if (i === 1 && !flat) return v + half[1]; // on a slope
      return kind.sized ? Math.round((v - half[i]) * 2) / 2 + half[i] : Math.round(v * 2) / 2;
    });
    if (kind.centred && n[1] > 0.5) at[1] += 0.8;
    [def.x, def.y, def.z] = at.map((v) => Math.round(v * 1000) / 1000);
    this.ghost = def;
  },
  place() {
    const def = this.ghost;
    if (!def) return;
    this.change(() => {
      if (KINDS[def.t].once) this.level.objects = this.level.objects.filter((o) => o.t !== def.t);
      this.level.objects.push({ ...def });
    });
    Sound.play("land", { impact: 14 });
    if (KINDS[def.t].text || KINDS[def.t].once) {
      this.setTool("select");
      this.select(this.level.objects.at(-1));
    }
  },
  select(def) { if (def !== this.sel) this.lift = false; this.sel = def; this.showProps(); },
  remove() {
    if (!this.sel) return;
    if (this.sel.t === "spawn") { toast("Every level needs a start. You can move it instead."); return; }
    const gone = this.sel;
    this.sel = null;
    this.change(() => this.level.objects.splice(this.level.objects.indexOf(gone), 1));
  },
  duplicate() {
    if (!this.sel || KINDS[this.sel.t].once) return;
    const copy = JSON.parse(JSON.stringify(this.sel)), s = this.size(copy);
    // Step sideways as you see it, so the copy doesn't hide the original
    const right = [-Math.cos(this.yaw), Math.sin(this.yaw)];
    if (Math.abs(right[0]) > Math.abs(right[1])) copy.x += Math.sign(right[0]) * s.w; else copy.z += Math.sign(right[1]) * s.d;
    this.change(() => { this.level.objects.push(copy); this.sel = copy; });
  },
  rotate() {
    if (this.tool !== "select") {
      this.turn = (this.turn + 1) % 4;
      const l = this.last[this.tool];
      if (l && l.w) [l.w, l.d] = [l.d, l.w];
      return;
    }
    const o = this.sel;
    if (!o || !(KINDS[o.t].turns || KINDS[o.t].sized)) return;
    this.change(() => {
      if (KINDS[o.t].turns) o.r = ((o.r || 0) + 1) % 4;
      if (KINDS[o.t].sized) { const s = this.size(o); o.w = s.d; o.d = s.w; }
      if (KINDS[o.t].moves) [o.dx, o.dz] = [-(o.dz || 0), o.dx || 0];
    });
  },
  focus() {
    if (!this.sel) return;
    const s = this.size(this.sel), back = 8 + Math.max(s.w, Math.min(s.h, 14), s.d), c = Math.cos(this.pitch);
    const top = this.sel.y + s.h / 2;
    this.eye = [this.sel.x - Math.sin(this.yaw) * c * back, top + Math.sin(this.pitch) * back, this.sel.z - Math.cos(this.yaw) * c * back];
  },
  test() {
    if (!this.level.objects.some((o) => o.t === "goal")) toast("There's no finish yet, so this run won't end.");
    Game.play(this.level, true);
  },
  async done() {
    this.drag = null;
    Game.level = this.level;
    Game.menu();
  },

  // ---- Mouse ----
  down(e) {
    document.activeElement?.blur?.();
    this.move(e);
    if (e.button !== 0) { this.drag = { look: true }; return; }
    if (this.tool !== "select") { this.aim(); this.place(); return; }
    const before = JSON.stringify(this.level.objects), h = this.handleAt(), dir = this.ray();
    if (h) {
      this.drag = { before, handle: h, start: { ...this.sel, ...this.size(this.sel) }, shift: e.shiftKey };
      this.anchor(dir, h.p);
      return;
    }
    const hit = this.world.cast(this.eye, dir, 400, 0, this.world.objects);
    if (!hit) { this.drag = { look: true, click: [...this.cursor] }; return; }
    this.select(hit.o.def);
    this.drag = { before, start: { ...this.sel }, shift: e.shiftKey, press: [...this.cursor] };
    this.anchor(dir, this.eye.map((v, i) => v + dir[i] * hit.t));
  },
  // Fix the plane a drag slides along
  anchor(dir, p) {
    const d = this.drag, h = d.handle;
    if (h?.axis) {
      // Resizing: the plane that contains the axis and best faces the camera
      const a = AXIS[h.axis], n = [...dir];
      n[a] = 0;
      const l = Math.hypot(...n) || 1;
      d.normal = n.map((v) => v / l);
    } else d.normal = d.shift ? this.upright(dir) : [0, 1, 0];
    d.point = p;
  },
  move(e) {
    this.cursor = [e.clientX, e.clientY];
    const d = this.drag;
    if (!d) return;
    if (d.look) {
      this.yaw -= e.movementX * 0.005; this.pitch = clamp(this.pitch + e.movementY * 0.005, -1.5, 1.5);
      return;
    }
    if (d.press && Math.hypot(this.cursor[0] - d.press[0], this.cursor[1] - d.press[1]) < 4) return;
    d.press = null;
    const o = this.sel, dir = this.ray();
    if (!d.handle?.axis && e.shiftKey !== d.shift) {
      // Shift pressed or let go part way: carry on from here in the new direction
      d.shift = e.shiftKey;
      d.start = { ...o };
      const p = d.handle ? [o.x + (o.dx || 0), o.y + (o.dy || 0), o.z + (o.dz || 0)] : this.cross(dir, d.point, d.normal) || d.point;
      this.anchor(dir, p);
      return;
    }
    const now = this.cross(dir, d.point, d.normal);
    if (!now) return;
    const by = now.map((v, i) => Math.round((v - d.point[i]) * 2) / 2);
    if (d.handle?.axis) {
      const { axis, sign, key } = d.handle, least = d.start[key] < 0.5 ? d.start[key] : 0.5;
      const size = Math.max(least, d.start[key] + by[AXIS[axis]] * sign);
      Object.assign(o, this.size(o));
      o[key] = size;
      o[axis] = d.start[axis] + ((size - d.start[key]) / 2) * sign;
    } else if (d.handle) {
      if (d.shift) o.dy = (d.start.dy || 0) + by[1];
      else { o.dx = (d.start.dx || 0) + by[0]; o.dz = (d.start.dz || 0) + by[2]; }
    } else if (d.shift) o.y = d.start.y + by[1];
    else { o.x = d.start.x + by[0]; o.z = d.start.z + by[2]; }
    this.rebuild();
  },
  up() {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.click && Math.hypot(this.cursor[0] - d.click[0], this.cursor[1] - d.click[1]) < 4) this.select(null);
    if (d.before) {
      this.commit(d.before);
      if (this.sel && KINDS[this.sel.t].sized) this.last[this.sel.t] = { ...this.size(this.sel), ...(this.sel.c === undefined ? {} : { c: this.sel.c }) };
    }
  },

  update(dt) {
    const f = (a, b) => (keys.has(a) ? 1 : 0) - (keys.has(b) ? 1 : 0);
    const fast = 24 * dt, c = Math.cos(this.pitch), go = f("KeyW", "KeyS") * fast, side = f("KeyD", "KeyA") * fast;
    this.yaw += f("ArrowLeft", "ArrowRight") * 1.8 * dt;
    this.pitch = clamp(this.pitch + f("ArrowDown", "ArrowUp") * 1.4 * dt, -1.5, 1.5);
    this.eye[0] += Math.sin(this.yaw) * c * go - Math.cos(this.yaw) * side;
    this.eye[1] += -Math.sin(this.pitch) * go + f("KeyE", "KeyQ") * fast;
    this.eye[2] += Math.cos(this.yaw) * c * go + Math.sin(this.yaw) * side;
    this.eye[1] = Math.max(this.eye[1], CLOUD_Y + 2);
  },

  // ---- Drawing ----
  render(R, time) {
    const cam = this.camera();
    R.begin();
    drawWorld(R, this.world, this.theme, time, { editing: true });
    if (R.viewProjection) this.aim();
    if (this.tool !== "select") this.drawGrid(R);
    if (this.ghost) this.drawGhost(R, time);
    for (const o of this.world.movers) {
      // Where a platform goes, and the line it follows
      const { dx = 0, dy = 0, dz = 0 } = o.def, l = Math.hypot(dx, dy, dz);
      if (!l) continue;
      R.box(o.x + dx, o.y + dy, o.z + dz, o.w, o.h, o.d, SCARF, { alpha: 0.35 });
      R.add("cube", Mat.place(o.x + dx / 2, o.y + dy / 2, o.z + dz / 2, -Math.asin(dy / l), Math.atan2(dx, dz), 0, 0.12, 0.12, l), 0.12, 0.12, l, SCARF, { glow: 0.6 });
    }
    if (this.sel) {
      const s = this.size(this.sel), { x, y, z } = this.sel, t = 0.03 + this.far(x, y, z) * 0.0022;
      for (const a of [-1, 1]) for (const b of [-1, 1]) {
        R.box(x, y + a * s.h / 2, z + b * s.d / 2, s.w + t, t, t, WHITE, { glow: 1 });
        R.box(x + a * s.w / 2, y, z + b * s.d / 2, t, s.h + t, t, WHITE, { glow: 1 });
        R.box(x + a * s.w / 2, y + b * s.h / 2, z, t, t, s.d + t, WHITE, { glow: 1 });
      }
      const over = this.cursor && !this.drag ? this.handleAt() : this.drag?.handle;
      for (const h of this.handles()) {
        const lit = over && over.axis === h.axis && over.sign === h.sign, r = this.far(...h.p) * (lit ? 0.03 : 0.022);
        R.add("sphere", Mat.place(...h.p, 0, 0, 0, r, r, r), r, r, r, lit ? GOLD : h.end ? hex("#5af2ff") : SCARF, { glow: 1 });
      }
    }
    const look = cam.target.map((v, i) => v - this.eye[i]);
    R.draw(this.theme, cam, this.eye.map((v, i) => v + look[i] * 26), time);
    $("game").style.cursor = this.drag?.look ? "grabbing" : this.tool !== "select" ? "crosshair" : "default";
  },
  far(x, y, z) { return Math.hypot(x - this.eye[0], y - this.eye[1], z - this.eye[2]); },
  drawGhost(R, time) {
    // Reuse the real drawing, with a see-through box round it
    const o = this.ghost, s = this.size(o), one = { objects: [], level: this.level, time: 0, backdrop: [] };
    const made = World.prototype.build.call(this.world, o);
    made.mx = made.my = made.mz = 0;
    one.objects.push(made);
    drawWorld(R, one, this.theme, time, { editing: true });
    R.box(o.x, o.y, o.z, s.w + 0.12, s.h + 0.12, s.d + 0.12, WHITE, { alpha: 0.28 + 0.08 * Math.sin(time * 5), glow: 0.5 });
  },
  drawGrid(R) {
    if (!this.cursor) return;
    const at = this.cross(this.ray(), [0, this.plane, 0], [0, 1, 0]);
    if (!at || this.far(...at) > 160) return;
    const x = Math.round(at[0] / 2) * 2, z = Math.round(at[2] / 2) * 2, y = this.plane;
    for (let i = -10; i <= 10; i++) {
      const alpha = 0.42 * (1 - Math.abs(i) / 11);
      R.box(x + i * 2, y, z, 0.05, 0.01, 40, WHITE, { alpha, glow: 0.6 });
      R.box(x, y, z + i * 2, 40, 0.01, 0.05, WHITE, { alpha, glow: 0.6 });
    }
  },

  // ---- The panel for the selected object ----
  showProps() {
    const box = $("ed-props"), o = this.sel;
    box.replaceChildren();
    if (!o && Touch.on && this.tool !== "select") {
      // On a keyboard these are Z, [ and ]
      const grid = (by) => button(by > 0 ? "Grid up" : "Grid down", "", () => { this.plane += by; });
      const row = document.createElement("div");
      row.className = "row";
      if (KINDS[this.tool].turns || KINDS[this.tool].sized) row.append(button("Turn", "", () => this.rotate()));
      row.append(grid(0.5), grid(-0.5));
      box.append(row);
    }
    if (!o) return;
    const kind = KINDS[o.t], make = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
    box.append(make("h3", { textContent: kind.label }));
    const number = (label, key, get, set, { step = 0.5, min, max } = {}) => {
      const input = make("input", { type: "number", step, value: Math.round(get() * 100) / 100 });
      if (min !== undefined) input.min = min;
      if (max !== undefined) input.max = max;
      input.onchange = () => {
        const v = input.valueAsNumber;
        if (!Number.isFinite(v)) { input.value = get(); return; }
        this.change(() => set(clamp(v, min ?? -2000, max ?? 2000)));
      };
      return make("label", {}, label, input);
    };
    const group = (name, ...fields) => box.append(make("fieldset", {}, make("legend", { textContent: name }), ...fields));
    const plain = (label, key, more) => number(label, key, () => o[key] ?? 0, (v) => (o[key] = v), more);
    group("Position", plain("X", "x"), plain("Y", "y"), plain("Z", "z"));
    if (kind.sized) {
      const size = (label, key) => number(label, key, () => this.size(o)[key], (v) => { Object.assign(o, this.size(o)); o[key] = v; }, { min: 0.1, max: 400 });
      group("Size", size("Wide", "w"), size("High", "h"), size("Deep", "d"));
    }
    if (kind.moves) {
      group("Moves by", plain("X", "dx"), plain("Up", "dy"), plain("Z", "dz"));
      group("Timing", plain("Seconds", "period", { min: 0.5, max: 60 }), plain("Offset", "phase", { min: 0, max: 1, step: 0.1 }));
    }
    if (kind.power) {
      const g = MOVE.riseGravity * 2;
      group("Throws you", number("Metres up", "power", () => (o.power || 22) ** 2 / g, (v) => (o.power = Math.sqrt(v * g)), { min: 1, max: 50 }));
    }
    if (kind.colours) {
      const field = make("fieldset", { className: "swatches" }, make("legend", { textContent: "Colour" }));
      this.theme.blocks.forEach(([side, top], i) => {
        const css = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join()})`;
        const b = button("", "", () => { this.change(() => (o.c = i)); this.last[o.t] = { ...this.size(o), c: i }; });
        b.style.setProperty("--top", css(top));
        b.style.setProperty("--side", css(side));
        b.setAttribute("aria-label", `Colour ${i + 1}`);
        b.setAttribute("aria-pressed", (o.c || 0) === i);
        field.append(b);
      });
      box.append(field);
    }
    if (kind.text) {
      const area = make("textarea", { rows: 4, maxLength: 240, value: o.text || "" });
      area.onchange = () => this.change(() => (o.text = area.value));
      box.append(make("label", { className: "wide" }, "Shown when you come close", area));
    }
    const row = make("div", { className: "row" });
    if (kind.turns || kind.sized) row.append(button("Turn", "", () => this.rotate()));
    if (Touch.on) {
      // On a keyboard this is Shift
      const lift = button("Up and down", "", () => { this.lift = !this.lift; lift.setAttribute("aria-pressed", this.lift); });
      lift.setAttribute("aria-pressed", !!this.lift);
      row.append(lift);
    }
    if (!kind.once) row.append(button("Duplicate", "", () => this.duplicate()), button("Delete", "", () => this.remove()));
    box.append(row);
  },
};

// ---- Wiring ----
{
  const tools = $("ed-tools"), add = (tool, label, cls) => {
    const b = button("", cls, () => { b.blur(); Editor.setTool(tool); });
    b.dataset.tool = tool;
    if (TOOL_COLOURS[tool]) {
      const swatch = document.createElement("i");
      swatch.style.setProperty("--c", TOOL_COLOURS[tool]);
      b.append(swatch);
    }
    b.append(label);
    tools.append(b);
  };
  add("select", "Select and move", "pick");
  for (const t in KINDS) add(t, KINDS[t].label, "");
  for (const k in THEMES) $("ed-theme").append(new Option(THEMES[k].label, k));

  const canvas = $("game"), editing = () => Game.state === "edit";
  canvas.addEventListener("mousedown", (e) => editing() && Editor.down(e));
  addEventListener("mousemove", (e) => { if (editing() && (Editor.drag || e.target === canvas)) Editor.move(e); else if (editing()) Editor.cursor = null; });
  addEventListener("mouseup", () => editing() && Editor.up());
  canvas.addEventListener("wheel", (e) => {
    if (!editing()) return;
    e.preventDefault();
    const dir = Editor.cursor && Game.renderer.viewProjection ? Editor.ray() : [0, 0, 0], by = clamp(-e.deltaY, -120, 120) * 0.05;
    Editor.eye = Editor.eye.map((v, i) => v + dir[i] * by);
  }, { passive: false });

  addEventListener("keydown", (e) => {
    if (!editing() || typing(e)) return;
    const cmd = e.metaKey || e.ctrlKey;
    if (cmd && e.code === "KeyZ") { e.preventDefault(); e.shiftKey ? Editor.step(Editor.redo, Editor.undo) : Editor.step(Editor.undo, Editor.redo); }
    else if (cmd && e.code === "KeyY") { e.preventDefault(); Editor.step(Editor.redo, Editor.undo); }
    else if (cmd && e.code === "KeyD") { e.preventDefault(); if (!e.repeat) Editor.duplicate(); }
    else if (cmd || e.altKey) return;
    else if (e.code === "Delete" || e.code === "Backspace") { e.preventDefault(); if (!Editor.drag) Editor.remove(); }
    else if (e.code === "Escape") { Editor.tool === "select" ? Editor.select(null) : Editor.setTool("select"); }
    else if (e.code === "KeyZ") Editor.rotate();
    else if (e.code === "KeyF") Editor.focus();
    else if (e.code === "KeyT" && !e.repeat) Editor.test();
    else if (e.code === "BracketLeft") Editor.plane -= 0.5;
    else if (e.code === "BracketRight") Editor.plane += 0.5;
    else if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
  });
  // ---- Touch: tap to select or place, drag to move or look, two fingers to fly ----
  const fingers = new Map();
  let tap = null;
  const at = (e, was) => ({ clientX: e.clientX, clientY: e.clientY, movementX: e.clientX - was[0], movementY: e.clientY - was[1], button: 0, shiftKey: !!Editor.lift });
  canvas.addEventListener("touchstart", (e) => { if (editing()) e.preventDefault(); }, { passive: false }); // or the tap comes again as a mouse click
  canvas.addEventListener("pointerdown", (e) => {
    if (!editing() || e.pointerType === "mouse") return;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size > 1) { // a second finger: put back anything the first had begun to move
      if (Editor.drag?.before) { Object.assign(Editor.sel, Editor.drag.start); Editor.rebuild(); }
      Editor.drag = Editor.cursor = tap = null;
      return;
    }
    document.activeElement?.blur?.();
    tap = [e.clientX, e.clientY];
    Editor.cursor = [...tap];
    const hit = Editor.tool === "select" && Editor.sel && !Editor.handleAt() ? Editor.world.cast(Editor.eye, Editor.ray(), 400, 0, Editor.world.objects) : null;
    // Only what is already selected can be dragged, so looking round never moves things
    if (Editor.tool === "select" && Editor.sel && (Editor.handleAt() || hit?.o.def === Editor.sel)) Editor.down(at(e, tap));
    else Editor.drag = { look: true };
  });
  addEventListener("pointermove", (e) => {
    const was = fingers.get(e.pointerId);
    if (!was || !editing()) return;
    const now = [e.clientX, e.clientY];
    if (fingers.size === 1) {
      if (tap && Math.hypot(now[0] - tap[0], now[1] - tap[1]) > 9) tap = null;
      if (!tap && Editor.drag) Editor.move(at(e, was));
    } else {
      const other = [...fingers].find(([id]) => id !== e.pointerId)[1], gap = (p) => Math.hypot(p[0] - other[0], p[1] - other[1]);
      const c = Math.cos(Editor.pitch), sin = Math.sin(Editor.yaw), cos = Math.cos(Editor.yaw);
      const go = (gap(now) - gap(was)) * 0.09, side = (was[0] - now[0]) * 0.03, up = (now[1] - was[1]) * 0.03;
      Editor.eye[0] += sin * c * go - cos * side;
      Editor.eye[1] = Math.max(Editor.eye[1] - Math.sin(Editor.pitch) * go + up, CLOUD_Y + 2);
      Editor.eye[2] += cos * c * go + sin * side;
    }
    fingers.set(e.pointerId, now);
  });
  for (const type of ["pointerup", "pointercancel"]) addEventListener(type, (e) => {
    if (!fingers.delete(e.pointerId) || !editing()) return;
    if (tap && type === "pointerup") {
      Editor.cursor = tap;
      if (Editor.tool !== "select") { Editor.drag = null; Editor.aim(); Editor.place(); }
      else {
        const same = Editor.drag?.before; // tapped what was selected already
        Editor.drag = null;
        if (!same) Editor.select(Editor.world.cast(Editor.eye, Editor.ray(), 400, 0, Editor.world.objects)?.o.def || null);
      }
    } else if (Editor.drag) Editor.up();
    tap = Editor.cursor = null;
  });

  $("ed-name").onchange = (e) => { Editor.level.name = e.target.value.trim() || "Untitled"; e.target.value = Editor.level.name; const best = saved.best[Editor.level.id]; Editor.store(); if (best) { saved.best[Editor.level.id] = best; save(); } };
  $("ed-name").onkeydown = (e) => { if (e.key === "Enter") e.target.blur(); };
  $("ed-theme").onchange = (e) => { Editor.level.theme = e.target.value; Editor.changed(); e.target.blur(); };
  $("ed-undo").onclick = () => Editor.step(Editor.undo, Editor.redo);
  $("ed-redo").onclick = () => Editor.step(Editor.redo, Editor.undo);
  $("ed-code").onclick = () => copyCode(Editor.level);
  $("ed-done").onclick = () => Editor.done();
  $("ed-test").onclick = () => Editor.test();
}
