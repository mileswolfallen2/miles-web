// Playing with your fingers: the left side of the screen runs, the right side
// looks around, and the buttons sit under your right thumb.

const Touch = {
  on: false,
  look: 2.4, // a finger has less room to move than a mouse
  fingers: new Map(),

  show(on) {
    if (on === this.on) return;
    this.on = on;
    document.body.classList.toggle("touch", on);
    this.clear();
  },
  clear() {
    this.fingers.clear();
    touch.x = touch.y = 0;
    touch.jump = touch.slide = false;
    for (const b of document.querySelectorAll(".press")) b.classList.remove("on");
    $("stick").style.translate = $("stick").firstElementChild.style.translate = "";
  },

  // Hints in levels name keys. Say what to touch instead.
  words(text) {
    for (const [keys, fingers] of this.swaps) text = text.replace(keys, fingers);
    return text;
  },
  swaps: [
    ["Move with W A S D and look with the mouse. Press Space to jump, and hold it to jump higher.", "Drag on the left to run and on the right to look. Tap Jump, or hold it to jump higher."],
    [/\bClick or press E\b/g, "Press Dash"],
    [/\bShift\b/g, "Slide"],
    [/\bSpace\b/g, "Jump"],
  ],

  // ---- The stick appears under your thumb and follows it if it slides too far ----
  run(f, e) {
    const r = 50;
    let dx = e.clientX - f.x, dy = e.clientY - f.y;
    const far = Math.hypot(dx, dy);
    if (far > r) {
      f.x += dx - (dx / far) * r; f.y += dy - (dy / far) * r;
      dx *= r / far; dy *= r / far;
    }
    // A small dead middle, then full speed well before the edge
    const k = clamp((Math.min(far, r) / r - 0.16) / 0.6, 0, 1), l = Math.hypot(dx, dy) || 1;
    touch.x = (dx / l) * k; touch.y = (-dy / l) * k;
    $("stick").style.translate = `${f.x - f.home[0]}px ${f.y - f.home[1]}px`;
    $("stick").firstElementChild.style.translate = `${dx}px ${dy}px`;
  },
};

{
  const middle = (el) => { const b = el.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2, b.width / 2]; };
  const playing = () => Game.state === "play", runs = $("run-zone"), looks = $("look-zone"), all = [...document.querySelectorAll(".press")];
  const refresh = () => {
    const now = new Set([...Touch.fingers.values()].map((f) => f.press));
    for (const b of all) b.classList.toggle("on", now.has(b.dataset.press));
    touch.jump = now.has("jump"); touch.slide = now.has("slide");
  };

  runs.addEventListener("pointerdown", (e) => {
    if (!playing() || [...Touch.fingers.values()].some((f) => f.run)) return;
    runs.setPointerCapture(e.pointerId);
    $("stick").style.translate = "";
    const f = { run: true, home: middle($("stick")), x: e.clientX, y: e.clientY };
    Touch.fingers.set(e.pointerId, f);
    Touch.run(f, e);
  });
  looks.addEventListener("pointerdown", (e) => {
    if (!playing()) return;
    looks.setPointerCapture(e.pointerId);
    let press = null, near = 1.3; // a near miss still counts
    for (const b of all) {
      const [x, y, r] = middle(b), d = Math.hypot(e.clientX - x, e.clientY - y) / r;
      if (d < near) { near = d; press = b.dataset.press; }
    }
    Touch.fingers.set(e.pointerId, { press, x: e.clientX, y: e.clientY });
    if (press) pressed[press] = true;
    refresh();
  });
  // Dragging looks around, even from a button, so you can steer while you jump
  addEventListener("pointermove", (e) => {
    const f = Touch.fingers.get(e.pointerId);
    if (!f) return;
    if (f.run) { Touch.run(f, e); return; }
    mouse.dx += (e.clientX - f.x) * Touch.look; mouse.dy += (e.clientY - f.y) * Touch.look;
    f.x = e.clientX; f.y = e.clientY;
  });
  for (const type of ["pointerup", "pointercancel"]) addEventListener(type, (e) => {
    const f = Touch.fingers.get(e.pointerId);
    if (!f) return;
    Touch.fingers.delete(e.pointerId);
    if (f.run) { touch.x = touch.y = 0; $("stick").style.translate = $("stick").firstElementChild.style.translate = ""; }
    refresh();
  });
  for (const zone of [runs, looks]) zone.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false }); // no zoom or text magnifier

  $("touch-pause").onclick = () => Game.pause();
  addEventListener("pointerdown", (e) => { if (e.pointerType === "touch") Touch.show(true); }, true);
  addEventListener("pointerup", () => { if (Sound.ctx) Sound.start(); }); // phones can put sound to sleep while you're away
  addEventListener("contextmenu", (e) => { if (Touch.on && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) e.preventDefault(); });
  Touch.on = matchMedia("(hover: none) and (pointer: coarse)").matches;
  document.body.classList.toggle("touch", Touch.on);
}
