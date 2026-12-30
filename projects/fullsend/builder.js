// The track builder: tap a piece and it snaps onto the end of your track.

const ICONS = {
  S: "M20 35V6",
  L: "M30 35V22Q30 12 20 12H7M13 5L6 12L13 19",
  R: "M10 35V22Q10 12 20 12H33M27 5L34 12L27 19",
  l: "M27 35V25Q27 17 12 6M22 5L11 5L11 16",
  r: "M13 35V25Q13 17 28 6M18 5L29 5L29 16",
  "(": "M34 34Q33 9 7 8M24 34Q23 19 7 18M29 34L34 34M13 2L7 8L13 13",
  ")": "M6 34Q7 9 33 8M16 34Q17 19 33 18M11 34L6 34M27 2L33 8L27 13",
  u: "M5 32H12L28 10H35",
  d: "M5 10H12L28 32H35",
  B: "M9 20L20 9L31 20M9 33L20 22L31 33",
  J: "M4 32L15 25M26 32H36M15 15Q22 7 30 20M31 12L30 21L22 18",
  O: "M4 33H36M20 33A13 13 0 1 1 21 33",
  N: "M8 35V28L16 22V16L8 10V5M32 35V28L24 22V16L32 10V5",
  X: "M7 5V35M33 5V35M9 27H18M22 13H31",
  C: "M8 35V8H32V35M8 16H32",
};

let building = null;         // the track being built
const orbit = { spin: 0.6, tilt: 0.62, far: 85, at: null };

function openBuilder(track) {
  building = track;
  setState("build");
  bot = null;
  $("own-name").value = track.name;
  $("own-theme").value = track.theme;
  resetDelete();
  orbit.at = null;
  rebuild();
}

function rebuild() {
  loadWorld(building, 0); // no clouds, they get in the way from up here
  store();
  // Grey out the pieces that won't fit here.
  for (const button of $("pieces").children) {
    const reason = whyNot(building.code, button.dataset.letter);
    button.setAttribute("aria-disabled", !!reason);
    button.title = reason;
  }
  $("undo").disabled = !building.code;
}

function addPiece(letter) {
  resetDelete();
  const reason = whyNot(building.code, letter);
  if (reason) {
    Sound.nope();
    toast(reason);
    return;
  }
  Sound.click();
  building.code += letter;
  rebuild();
}

function undo() {
  resetDelete();
  if (!building.code) return;
  Sound.click();
  building.code = building.code.slice(0, -1);
  rebuild();
}

function builderKey(event) {
  if (event.code === "Backspace") undo();
  else if (event.repeat) return;
  else if (event.code === "Escape") openMenu();
  else if (event.code === "Enter") {
    // Enter on a focused button should press that button.
    if (event.target.matches("button")) return;
    startDrive(building, true);
  } else {
    const letter = Object.keys(PIECES).find((piece) => PIECES[piece].key === event.key.toLowerCase());
    if (!letter) return;
    addPiece(letter);
  }
  event.preventDefault();
}

// ---- Looking around: drag to turn, scroll or pinch to zoom ----
function builderView(dt) {
  const { samples, lastPiece } = world.layout;
  const end = samples[lastPiece].p;
  orbit.at = orbit.at ? mixVec(orbit.at, end, 1 - Math.exp(-dt * 6)) : end;
  const flat = Math.cos(orbit.tilt) * orbit.far;
  const eye = add(orbit.at, [Math.sin(orbit.spin) * flat, Math.sin(orbit.tilt) * orbit.far, Math.cos(orbit.spin) * flat]);
  const reach = clamp(orbit.far * 1.3, 90, 320);
  // Aim a bit low, so the end of the track sits above the buttons.
  const target = add(orbit.at, [0, -orbit.far * 0.1, 0]);
  return { view: { eye, target, up: [0, 1, 0], fov: 0.95 }, focus: orbit.at, reach, fog: 0.0007 };
}

const fingers = new Map();
$("game").addEventListener("pointerdown", (event) => {
  if (state !== "build") return;
  document.activeElement?.blur();
  $("game").setPointerCapture(event.pointerId);
  fingers.set(event.pointerId, [event.clientX, event.clientY]);
});
$("game").addEventListener("pointermove", (event) => {
  const last = fingers.get(event.pointerId);
  if (!last || state !== "build") return;
  const now = [event.clientX, event.clientY];
  if (fingers.size === 1) {
    orbit.spin -= (now[0] - last[0]) * 0.006;
    orbit.tilt = clamp(orbit.tilt + (now[1] - last[1]) * 0.005, 0.12, 1.45);
  } else {
    const other = [...fingers].find(([id]) => id !== event.pointerId)[1];
    const gap = (p) => Math.hypot(p[0] - other[0], p[1] - other[1]) || 1;
    orbit.far = clamp((orbit.far * gap(last)) / gap(now), 25, 320);
  }
  fingers.set(event.pointerId, now);
});
for (const type of ["pointerup", "pointercancel"]) {
  $("game").addEventListener(type, (event) => fingers.delete(event.pointerId));
}
$("game").addEventListener("wheel", (event) => {
  if (state !== "build") return;
  event.preventDefault();
  orbit.far = clamp(orbit.far * Math.exp(event.deltaY * 0.0015), 25, 320);
}, { passive: false });

// ---- Track codes, for sending a track to a friend ----
function toCode(track) {
  return [track.theme, encodeURIComponent(track.name), track.code].join(" ");
}

// Someone else wrote this, so check every part before using it.
function fromCode(text) {
  const parts = text.trim().split(/\s+/);
  if (parts.length !== 3) return null;
  const [theme, name, code] = parts;
  if (!Object.hasOwn(THEMES, theme) || code.length > MAX_PIECES) return null;
  let level = 0;
  for (const letter of code) {
    if (!Object.hasOwn(PIECES, letter)) return null;
    const piece = PIECES[letter];
    if (piece.flat && level !== 0) return null;
    level += piece.slope || 0;
    if (Math.abs(level) > MAX_SLOPE) return null;
  }
  if (findClash(layoutTrack(code).samples)) return null;
  try {
    return { theme, name: decodeURIComponent(name).slice(0, 24) || "Track", code };
  } catch {
    return null;
  }
}

function openCodeBox(track) {
  $("code-title").textContent = track ? "Track code" : "Use a track code";
  $("code-text").textContent = track
    ? "Send this to a friend. They can paste it in from the menu."
    : "Paste a code here to add the track to your menu.";
  $("code-field").value = track ? toCode(track) : "";
  $("code-field").readOnly = !!track;
  $("code-ok").textContent = track ? "Copy" : "Add track";
  $("code-error").textContent = "";
  $("code-box").showModal();
  $("code-field").focus();
  $("code-field").select();
}

$("code-ok").addEventListener("click", async () => {
  if ($("code-field").readOnly) {
    $("code-field").select();
    try {
      await navigator.clipboard.writeText($("code-field").value);
    } catch {
      document.execCommand("copy");
    }
    $("code-box").close();
    toast("Track code copied.");
    return;
  }
  const track = fromCode($("code-field").value);
  if (!track) {
    $("code-error").textContent = "That code doesn't work. Check you copied all of it.";
    return;
  }
  saved.own.push(track);
  store();
  $("code-box").close();
  openMenu();
  toast(`${track.name} added.`);
});

// ---- Buttons ----
let deleteArmed = false;
function resetDelete() {
  deleteArmed = false;
  $("delete-track").textContent = "Delete track";
}

for (const [letter, piece] of Object.entries(PIECES)) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "piece";
  button.dataset.letter = letter;
  button.innerHTML = `<svg viewBox="0 0 40 40" aria-hidden="true"><path d="${ICONS[letter]}"/></svg>${piece.name}<kbd class="keys-only" aria-hidden="true">${piece.key.toUpperCase()}</kbd>`;
  button.addEventListener("click", (event) => {
    addPiece(letter);
    if (event.detail) button.blur(); // after a mouse click, Enter means "Drive it"
  });
  $("pieces").append(button);
}
for (const [key, theme] of Object.entries(THEMES)) $("own-theme").add(new Option(theme.name, key));

$("new-track").addEventListener("click", () => {
  if (!renderer) return;
  const track = { name: `My track ${saved.own.length + 1}`, theme: "meadow", code: "SS" };
  saved.own.push(track);
  openBuilder(track);
});
$("own-name").addEventListener("input", (event) => {
  building.name = event.target.value.trim() || "My track";
  store();
});
$("own-name").addEventListener("keydown", (event) => event.key === "Enter" && event.target.blur());
$("own-theme").addEventListener("change", (event) => {
  building.theme = event.target.value;
  event.target.blur();
  rebuild();
});
$("undo").addEventListener("click", undo);
$("test").addEventListener("click", () => startDrive(building, true));
$("share").addEventListener("click", () => openCodeBox(building));
$("paste-track").addEventListener("click", () => openCodeBox(null));
$("leave").addEventListener("click", openMenu);
$("delete-track").addEventListener("click", () => {
  if (!deleteArmed) {
    deleteArmed = true;
    $("delete-track").textContent = "Really delete?";
    return;
  }
  saved.own.splice(saved.own.indexOf(building), 1);
  store();
  openMenu();
});

// ---- Go ----
showSound();
openMenu();
if (renderer) requestAnimationFrame(frame);
