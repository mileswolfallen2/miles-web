// On-screen buttons for phones and tablets. Each finger holds a set of the same
// names the keyboard uses ("left", "jump"...), so the game can't tell them apart.

const pad = document.getElementById("pad"), padZone = document.getElementById("pad-zone"), buttons = document.getElementById("buttons");
const arrows = Object.fromEntries(["up", "right", "down", "left"].map((name, i) => [name, pad.children[i]]));
const presses = [...document.querySelectorAll(".press")];
const fingers = new Map(); // pointer id -> { names, and where the pad's middle is }

function setFingers() {
  const now = new Set([...fingers.values()].flatMap((f) => [...f.names]));
  for (const name of now) if (!touchDown.has(name)) press(name);
  touchDown.clear();
  for (const name of now) touchDown.add(name);
  for (const name in arrows) arrows[name].classList.toggle("on", now.has(name));
  for (const b of presses) b.classList.toggle("on", now.has(b.dataset.press));
}

function middleOf(el) {
  const b = el.getBoundingClientRect();
  return { x: b.left + b.width / 2, y: b.top + b.height / 2, r: b.width / 2 };
}

// The pad: eight ways, and its middle follows a thumb that slides too far
function steer(f, e) {
  let dx = e.clientX - f.x, dy = e.clientY - f.y;
  const far = Math.hypot(dx, dy);
  f.names = new Set();
  if (far > f.r) { f.x += dx - (dx / far) * f.r; f.y += dy - (dy / far) * f.r; }
  if (far > f.r * 0.2) {
    dx /= far; dy /= far;
    if (Math.abs(dx) > 0.42) f.names.add(dx > 0 ? "right" : "left");
    if (Math.abs(dy) > 0.42) f.names.add(dy > 0 ? "down" : "up");
  }
  pad.style.translate = `${f.x - f.home.x}px ${f.y - f.home.y}px`;
}

// The buttons: a near miss counts, and a thumb can roll from one to the next.
// Rolling off Grab keeps holding on, so one thumb can climb and jump.
function roll(f, e) {
  let best = null, near = 1.5;
  for (const b of presses) {
    const m = middleOf(b), d = Math.hypot(e.clientX - m.x, e.clientY - m.y) / m.r;
    if (d < near) { near = d; best = b.dataset.press; }
  }
  if (!best) return;
  f.names = new Set(f.names.has("grab") ? ["grab", best] : [best]);
}

function touchZone(zone, start, move) {
  zone.addEventListener("pointerdown", (e) => {
    zone.setPointerCapture(e.pointerId);
    const f = { names: new Set(), ...start(e) };
    fingers.set(e.pointerId, f);
    move(f, e);
    setFingers();
  });
  zone.addEventListener("pointermove", (e) => {
    const f = fingers.get(e.pointerId);
    if (f) { move(f, e); setFingers(); }
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) zone.addEventListener(type, (e) => {
    if (!fingers.delete(e.pointerId)) return;
    if (zone === padZone) pad.style.translate = "";
    setFingers();
  });
  zone.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false }); // no zoom or text magnifier
}
touchZone(padZone, (e) => {
  pad.style.translate = "";
  const home = middleOf(pad), close = Math.hypot(e.clientX - home.x, e.clientY - home.y) < home.r * 1.4;
  return { home, r: home.r, x: close ? home.x : e.clientX, y: close ? home.y : e.clientY };
}, steer);
touchZone(buttons, () => ({}), roll);

document.getElementById("touch-pause").addEventListener("click", () => hit.add("pause"));
addEventListener("blur", () => { fingers.clear(); pad.style.translate = ""; setFingers(); });
addEventListener("pointerdown", (e) => { if (e.pointerType === "touch") { setDevice("touch"); fit(); } }, true);
addEventListener("pointerup", () => Sound.start()); // phones allow sound when a finger lifts, not when it lands
addEventListener("contextmenu", (e) => { if (device === "touch") e.preventDefault(); });
