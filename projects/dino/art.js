// All the drawing. Everything in the foreground is a "sticker": a flat shape
// with a cream paper edge, so it stays readable from noon to midnight.

const PAPER = "#fff6e0";
const INK = "#1d2b33";

// coins = lifetime coins needed to unlock
const DINOS = [
  { name: "Rex", coins: 0, body: "#3f9b6c", belly: "#a9d99b", crest: "plates", trim: "#1f6b57", scarf: "#e2483d" },
  { name: "Ember", coins: 40, body: "#e8693f", belly: "#ffc48a", crest: "sail", trim: "#a8322f", scarf: "#1f7f86" },
  { name: "Frost", coins: 120, body: "#4f9fcb", belly: "#c9ecf2", crest: "horns", trim: "#1f4f80", scarf: "#f0a51e" },
  { name: "Plume", coins: 250, body: "#8a5aa8", belly: "#e3bfe0", crest: "feathers", trim: "#f2b632", scarf: "#2f9d83" },
  { name: "Goldie", coins: 500, body: "#e5ab22", belly: "#fff0b0", crest: "crown", trim: "#d2413a", scarf: "#33489c" },
];

const POWERS = {
  shield: { label: "Shield", color: "#2f86c4" },
  magnet: { label: "Magnet", color: "#d9433f" },
  slow: { label: "Slow time", color: "#7a56a5" },
};

// ---- Times of day ----
const SKIES = [
  { top: "#86cdd0", bottom: "#f8edca", far: "#b9d5b8", mid: "#86b596", near: "#5c927b", ground: "#ecbd78", soil: "#d1935a", orb: "#fff3bd", stars: 0 },
  { top: "#d9576a", bottom: "#ffc67f", far: "#cf6a7b", mid: "#98456c", near: "#612d58", ground: "#dd8b57", soil: "#a95843", orb: "#ffe08a", stars: 0 },
  { top: "#0d1a31", bottom: "#2f5073", far: "#25415f", mid: "#1b314c", near: "#13243a", ground: "#566b86", soil: "#3a4c66", orb: "#f3ecd4", stars: 1 },
  { top: "#6d9fc8", bottom: "#ffdbc2", far: "#d6adb3", mid: "#ab8399", near: "#716288", ground: "#e5ad8b", soil: "#be806b", orb: "#fff1d2", stars: 0 },
];

function mixColor(a, b, t) {
  const channel = (hex, i) => parseInt(hex.slice(i, i + 2), 16);
  const mix = [1, 3, 5].map((i) => Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * t));
  return `rgb(${mix.join(",")})`;
}

// time counts up; each whole number is one time of day.
function skyAt(time) {
  const index = Math.floor(time);
  const from = SKIES[index % SKIES.length];
  const to = SKIES[(index + 1) % SKIES.length];
  const raw = Math.max(0, (time - index - 0.7) / 0.3); // change during the last 30%
  const t = raw * raw * (3 - 2 * raw);
  const sky = { stars: from.stars + (to.stars - from.stars) * t };
  for (const key of ["top", "bottom", "far", "mid", "near", "ground", "soil", "orb"]) {
    sky[key] = mixColor(from[key], to[key], t);
  }
  return sky;
}

// The same "random" number every time for the same input.
function hash(n) {
  const s = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
}

// ---- Sticker helper: draw once as a cream edge, then again in color ----
function sticker(ctx, draw, edge = 6) {
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const coloring of [false, true]) {
    draw({
      fill(color, path) {
        ctx.beginPath();
        path(ctx);
        if (coloring) {
          ctx.fillStyle = color;
          ctx.fill();
        } else {
          ctx.lineWidth = edge;
          ctx.strokeStyle = PAPER;
          ctx.stroke();
        }
      },
      line(color, width, path) {
        ctx.beginPath();
        path(ctx);
        ctx.lineWidth = coloring ? width : width + edge;
        ctx.strokeStyle = coloring ? color : PAPER;
        ctx.stroke();
      },
      // Inner details that don't need an edge
      detail(path) {
        if (coloring) path(ctx);
      },
    });
  }
}

function dot(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

// ---- Running ----
// reach: how far a foot lands in front of the hip, in pixels
// contact: the part of each stride that a foot spends on the ground
function gaitAt(speed) {
  const fast = Math.max(0, Math.min(1, (speed - 380) / 440));
  return { reach: 14 + fast * 6, contact: 0.3 - fast * 0.06 };
}

// Ground covered by one full stride. Using this keeps planted feet from sliding.
const strideLength = ({ reach, contact }) => (reach * 2) / contact;

// Where a foot is at one moment of its stride (turn goes from 0 to 1).
function footAt(turn, { reach, contact }) {
  if (turn < contact) {
    // Planted: moves back at exactly the speed of the ground
    return { x: reach - (turn / contact) * reach * 2, y: 0, toe: 0 };
  }
  // In the air: lifts and swings forward, toes trailing at first
  const swing = (turn - contact) / (1 - contact);
  const eased = swing * swing * (3 - 2 * swing);
  const lift = Math.sin(swing * Math.PI);
  return { x: -reach + eased * reach * 2, y: -lift * 12, toe: lift * (1 - swing) };
}

// ---- Dino. x, y is the point between its feet. phase counts strides. ----
function drawDino(ctx, { x, y, dino, pose, phase = 0, gait = gaitAt(380), time = 0 }) {
  const duck = pose === "duck";
  const running = pose === "run" || duck;
  // The body dips as each foot takes the weight and rises between steps.
  const bob = running ? Math.cos((phase * 2 - gait.contact) * Math.PI * 2) * (duck ? 1.2 : 2.2)
    : pose === "idle" ? Math.sin(time * 3) : 0;
  const head = duck ? { x: 12, y: -35 } : { x: 0, y: -65 };
  const back = duck
    ? [[-29, -21], [-19, -28], [-8, -32], [3, -33]]
    : [[-27, -33], [-19, -41], [-11, -49], [-5, -59]];

  const leg = (index) => {
    const hip = { x: -7 + index * 4, y: -19 + bob };
    let foot = { x: index ? 4 : -4, y: 0, toe: 0 };
    if (running) foot = footAt((phase + index / 2) % 1, gait);
    else if (pose === "jump") foot = index ? { x: 9, y: -7, toe: 0.2 } : { x: -13, y: -4, toe: 0.7 };

    // Bend the knee forward so thigh and shin keep their length
    const bone = 12.5;
    const ankle = { x: hip.x + foot.x, y: foot.y - 3 };
    const dx = ankle.x - hip.x;
    const dy = ankle.y - hip.y;
    const distance = Math.hypot(dx, dy);
    const bend = Math.sqrt(Math.max(0, bone * bone - (distance * distance) / 4));
    const knee = {
      x: hip.x + dx / 2 + (dy / distance) * bend,
      y: hip.y + dy / 2 - (dx / distance) * bend,
    };
    return (c) => {
      c.moveTo(hip.x, hip.y);
      c.lineTo(knee.x, knee.y);
      c.lineTo(ankle.x, ankle.y);
      c.lineTo(ankle.x + Math.cos(foot.toe) * 7, ankle.y + Math.sin(foot.toe) * 7);
    };
  };

  ctx.save();
  ctx.translate(x, y);
  sticker(ctx, (pen) => {
    pen.line(dino.trim, 6, leg(0));

    ctx.save();
    ctx.translate(0, bob);

    // Crest sits behind the body
    if (dino.crest === "plates") {
      for (const [px, py] of back) {
        pen.fill(dino.trim, (c) => {
          c.moveTo(px - 5, py + 5);
          c.lineTo(px - 6, py - 8);
          c.lineTo(px + 7, py + 1);
          c.closePath();
        });
      }
    } else if (dino.crest === "sail") {
      const [a, b] = [back[0], back[3]];
      pen.fill(dino.trim, (c) => {
        c.moveTo(a[0], a[1] + 4);
        c.quadraticCurveTo(-28, duck ? -52 : -66, b[0], b[1] + 2);
        c.lineTo(0, duck ? -20 : -34);
        c.closePath();
      });
    } else if (dino.crest === "feathers") {
      for (let i = 0; i < 3; i++) {
        const sway = Math.sin(time * 9 + i) * 2;
        pen.line(i === 1 ? "#e2483d" : dino.trim, 5, (c) => {
          c.moveTo(head.x + 5, head.y + 6);
          c.quadraticCurveTo(head.x - 6, head.y - 8 + i * 5, head.x - 15, head.y - 7 + i * 7 + sway);
        });
      }
    }

    // Tail
    const wag = Math.sin(running ? phase * Math.PI * 2 : time * 3) * 2;
    pen.fill(dino.body, (c) => {
      if (duck) {
        c.moveTo(-14, -28);
        c.quadraticCurveTo(-30, -25, -46, -28 + wag);
        c.quadraticCurveTo(-30, -12, -12, -11);
      } else {
        c.moveTo(-10, -39);
        c.quadraticCurveTo(-22, -28, -42, -36 + wag);
        c.quadraticCurveTo(-32, -13, -8, -13);
      }
      c.closePath();
    });

    // Body, neck and head
    pen.fill(dino.body, (c) => {
      if (duck) c.ellipse(-4, -21, 21, 12, 0, 0, Math.PI * 2);
      else c.ellipse(-4, -26, 17, 16, -0.4, 0, Math.PI * 2);
    });
    pen.fill(dino.body, (c) => {
      if (duck) {
        c.moveTo(0, -32); c.lineTo(20, -33); c.lineTo(20, -15); c.lineTo(0, -11);
      } else {
        c.moveTo(1, -56); c.lineTo(16, -50); c.lineTo(13, -24); c.lineTo(-14, -34);
      }
      c.closePath();
    });
    pen.fill(dino.body, (c) => c.roundRect(head.x, head.y, 34, 21, [9, 10, 6, 6]));

    pen.detail((c) => {
      c.fillStyle = dino.belly;
      c.beginPath();
      if (duck) c.ellipse(0, -15, 14, 5, 0, 0, Math.PI * 2);
      else c.ellipse(4, -24, 8, 11, -0.25, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.roundRect(head.x + 13, head.y + 14, 20, 6, 3);
      c.fill();
      // Mouth, nostril and eye
      c.strokeStyle = INK;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(head.x + 17, head.y + 14);
      c.lineTo(head.x + 32, head.y + 14);
      c.stroke();
      dot(c, head.x + 30, head.y + 7, 1.3, INK);
      if (pose === "dead") {
        c.beginPath();
        c.moveTo(head.x + 11, head.y + 4); c.lineTo(head.x + 18, head.y + 11);
        c.moveTo(head.x + 18, head.y + 4); c.lineTo(head.x + 11, head.y + 11);
        c.stroke();
      } else if (time % 3.4 < 0.12) {
        c.beginPath();
        c.moveTo(head.x + 11, head.y + 8); c.lineTo(head.x + 19, head.y + 8);
        c.stroke();
      } else {
        dot(c, head.x + 15, head.y + 8, 4.6, "#ffffff");
        dot(c, head.x + 16.5, head.y + 8, 2.5, INK);
      }
    });

    if (dino.crest === "horns") {
      for (const [hx, hy, size] of [[6, 1, 13], [27, 2, 9]]) {
        pen.fill(dino.trim, (c) => {
          c.moveTo(head.x + hx - 4, head.y + hy);
          c.lineTo(head.x + hx + 4, head.y + hy - size);
          c.lineTo(head.x + hx + 5, head.y + hy);
          c.closePath();
        });
      }
    } else if (dino.crest === "crown") {
      pen.fill(dino.trim, (c) => {
        const cx = head.x + 5;
        const cy = head.y + 1;
        c.moveTo(cx, cy);
        c.lineTo(cx - 2, cy - 12); c.lineTo(cx + 5, cy - 6);
        c.lineTo(cx + 9, cy - 14); c.lineTo(cx + 13, cy - 6);
        c.lineTo(cx + 20, cy - 12); c.lineTo(cx + 18, cy);
        c.closePath();
      });
    }

    // Scarf, with a loose end that flaps behind
    const neck = duck ? { x: 7, y: -24 } : { x: 3, y: -41 };
    const flap = pose === "dead" ? 8 : Math.sin(time * 14) * 4;
    pen.line(dino.scarf, 6, (c) => {
      c.moveTo(neck.x - 5, neck.y);
      c.quadraticCurveTo(neck.x - 15, neck.y - 7 + flap, neck.x - 25, neck.y - 1 - flap);
    });
    pen.line(dino.scarf, 7, (c) => {
      if (duck) { c.moveTo(neck.x + 2, neck.y - 8); c.lineTo(neck.x + 1, neck.y + 9); }
      else { c.moveTo(neck.x - 6, neck.y - 2); c.lineTo(neck.x + 11, neck.y + 2); }
    });

    if (!duck) {
      pen.line(dino.body, 5, (c) => {
        const swing = running ? Math.sin(phase * Math.PI * 2) * 2 : 0;
        c.moveTo(9, -31);
        c.lineTo(17 + swing, -28);
        c.lineTo(19 + swing, -31 - swing * 0.5);
      });
    }
    ctx.restore();

    pen.line(dino.body, 7, leg(1));
  });
  ctx.restore();
}

// ---- Obstacles. x is the middle, y is the bottom. ----
function cactusPart(pen, x, height, width, flip) {
  const green = "#2c7d60";
  pen.line(green, width, (c) => {
    c.moveTo(x, -2);
    c.lineTo(x, -height + width / 2);
  });
  pen.line(green, width * 0.62, (c) => {
    c.moveTo(x, -height * 0.36);
    c.lineTo(x + flip * width * 0.95, -height * 0.36);
    c.lineTo(x + flip * width * 0.95, -height * 0.66);
  });
  if (height > 55) {
    pen.line(green, width * 0.62, (c) => {
      c.moveTo(x, -height * 0.5);
      c.lineTo(x - flip * width * 0.95, -height * 0.5);
      c.lineTo(x - flip * width * 0.95, -height * 0.78);
    });
  }
  pen.detail((c) => {
    c.strokeStyle = "#63b088";
    c.lineWidth = 2;
    c.beginPath();
    for (let y = 12; y < height - 10; y += 12) {
      c.moveTo(x - 2, -y);
      c.lineTo(x - 2, -y - 5);
    }
    c.stroke();
    dot(c, x, -height + 1, 4, "#ee6f86");
    dot(c, x, -height + 1, 1.6, "#ffd76b");
  });
}

function drawObstacle(ctx, item, x, y, time) {
  ctx.save();
  ctx.translate(x, y);
  if (item.kind === "bird") {
    const flap = Math.sin(time * 11 + item.seed * 6);
    ctx.translate(0, -item.h / 2);
    sticker(ctx, (pen) => {
      const tip = -32 * flap - 3;
      const wing = (color, shift) => pen.fill(color, (c) => {
        c.moveTo(-9 + shift, -2);
        c.quadraticCurveTo(-7 + shift, tip * 0.7, 9 + shift, tip);
        c.quadraticCurveTo(9 + shift, tip * 0.45, 17 + shift, tip * 0.4);
        c.quadraticCurveTo(13 + shift, tip * 0.15, 15 + shift, 1);
        c.closePath();
      });
      wing("#7d2840", 7);
      // Body and tail
      pen.fill("#c9475a", (c) => {
        c.moveTo(-14, -5);
        c.quadraticCurveTo(4, -9, 32, -3);
        c.quadraticCurveTo(6, 10, -13, 4);
        c.closePath();
      });
      // Crest, head and beak
      pen.fill("#f0a51e", (c) => {
        c.moveTo(-16, -9); c.lineTo(1, -17); c.lineTo(-8, -3); c.closePath();
      });
      pen.fill("#f0a51e", (c) => {
        c.moveTo(-16, -8); c.lineTo(-38, 3); c.lineTo(-14, 3); c.closePath();
      });
      pen.fill("#c9475a", (c) => c.ellipse(-14, -3, 7, 6, 0, 0, Math.PI * 2));
      pen.detail((c) => {
        dot(c, -15, -4, 2.6, "#ffffff");
        dot(c, -15.8, -4, 1.5, INK);
      });
      wing("#e06a72", 0);
    }, 5);
  } else if (item.kind === "boulder") {
    ctx.translate(0, -item.h / 2);
    ctx.rotate(-time * 5);
    sticker(ctx, (pen) => {
      pen.fill("#8b6b5c", (c) => {
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * Math.PI * 2;
          const r = 20 + hash(item.seed * 50 + i) * 4;
          c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        c.closePath();
      });
      pen.detail((c) => {
        dot(c, -6, -7, 5, "#a98a78");
        dot(c, 8, 4, 3.5, "#6d5046");
        dot(c, -5, 10, 2.5, "#6d5046");
      });
    });
  } else {
    sticker(ctx, (pen) => {
      if (item.kind === "tall") cactusPart(pen, 0, 68, 14, 1);
      else if (item.kind === "small") cactusPart(pen, 0, 44, 12, item.seed > 0.5 ? 1 : -1);
      else {
        cactusPart(pen, -23, 38, 11, -1);
        cactusPart(pen, 23, 36, 11, 1);
        cactusPart(pen, 1, 46, 12, 1);
      }
    });
  }
  ctx.restore();
}

function drawCoin(ctx, x, y, time) {
  const turn = Math.cos(time * 5 + x * 0.01);
  ctx.save();
  ctx.translate(x, y);
  sticker(ctx, (pen) => {
    pen.fill("#efa31b", (c) => c.ellipse(0, 0, Math.max(2, Math.abs(turn) * 10), 10, 0, 0, Math.PI * 2));
    pen.detail((c) => {
      c.fillStyle = "#ffd76b";
      c.beginPath();
      c.ellipse(0, 0, Math.abs(turn) * 5.5, 5.5, 0, 0, Math.PI * 2);
      c.fill();
    });
  }, 4);
  ctx.restore();
}

function drawPower(ctx, type, x, y, time) {
  ctx.save();
  ctx.translate(x, y + Math.sin(time * 4) * 4);
  sticker(ctx, (pen) => {
    pen.fill(POWERS[type].color, (c) => c.arc(0, 0, 18, 0, Math.PI * 2));
    pen.detail((c) => {
      c.fillStyle = c.strokeStyle = PAPER;
      c.beginPath();
      if (type === "shield") {
        c.moveTo(0, -10); c.lineTo(9, -7);
        c.quadraticCurveTo(9, 6, 0, 11);
        c.quadraticCurveTo(-9, 6, -9, -7);
        c.closePath();
        c.fill();
      } else if (type === "magnet") {
        c.lineCap = "butt";
        c.lineWidth = 6;
        c.moveTo(-7, -9); c.lineTo(-7, 1);
        c.arc(0, 1, 7, Math.PI, 0, true);
        c.lineTo(7, -9);
        c.stroke();
      } else {
        c.moveTo(-8, -10); c.lineTo(8, -10); c.lineTo(-8, 10); c.lineTo(8, 10);
        c.closePath();
        c.fill();
      }
    });
  });
  ctx.restore();
}

// ---- Background ----
function drawScenery(ctx, { width, height, ground, scroll, time, sky, clock }) {
  const gradient = ctx.createLinearGradient(0, 0, 0, ground);
  gradient.addColorStop(0, sky.top);
  gradient.addColorStop(1, sky.bottom);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, ground);

  if (sky.stars > 0) {
    for (let i = 0; i < 60; i++) {
      ctx.globalAlpha = sky.stars * (0.4 + 0.6 * Math.abs(Math.sin(clock + i)));
      dot(ctx, hash(i) * width, hash(i + 99) * (ground - 150), 0.8 + hash(i + 7) * 1.4, PAPER);
    }
    ctx.globalAlpha = 1;
  }

  // Sun or moon crosses the sky once per time of day
  const part = time - Math.floor(time);
  const arc = Math.sin(part * Math.PI);
  ctx.globalAlpha = Math.min(1, arc * 4);
  dot(ctx, width * (0.9 - part * 0.7), ground - 110 - arc * 180, 34, sky.orb);
  ctx.globalAlpha = 1;

  // Clouds
  ctx.fillStyle = PAPER;
  const cloudScroll = scroll * 0.06 + clock * 5;
  for (let i = Math.floor(cloudScroll / 260) - 1; i * 260 - cloudScroll < width + 120; i++) {
    const x = i * 260 - cloudScroll + hash(i) * 120;
    const y = ground - 330 + hash(i + 31) * 110;
    const size = 0.7 + hash(i + 5) * 0.6;
    ctx.globalAlpha = 0.75 - sky.stars * 0.6;
    ctx.beginPath();
    ctx.roundRect(x, y, 96 * size, 18 * size, 9 * size);
    ctx.roundRect(x + 20 * size, y - 13 * size, 48 * size, 24 * size, 12 * size);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Far: mesas and volcanoes
  const far = scroll * 0.12;
  ctx.fillStyle = sky.far;
  ctx.fillRect(0, ground - 46, width, 46);
  for (let i = Math.floor(far / 210) - 1; i * 210 - far < width; i++) {
    const x = i * 210 - far + hash(i + 3) * 60;
    const h = 90 + hash(i + 17) * 75;
    const volcano = hash(i + 41) > 0.6;
    const topWidth = volcano ? 28 : 90;
    ctx.fillStyle = sky.far;
    ctx.beginPath();
    ctx.moveTo(x, ground);
    ctx.lineTo(x + 105 - topWidth / 2, ground - h);
    if (volcano) ctx.lineTo(x + 105, ground - h + 9);
    ctx.lineTo(x + 105 + topWidth / 2, ground - h);
    ctx.lineTo(x + 210, ground);
    ctx.fill();
    if (volcano) {
      for (let p = 0; p < 4; p++) {
        const rise = (clock * 0.12 + p / 4) % 1;
        ctx.globalAlpha = (1 - rise) * 0.7;
        dot(ctx, x + 105 + rise * 34, ground - h - rise * 58, 6 + rise * 12, sky.far);
      }
      ctx.globalAlpha = 1;
    }
  }

  // Middle: rolling hills
  const mid = scroll * 0.28;
  ctx.fillStyle = sky.mid;
  ctx.beginPath();
  ctx.moveTo(0, ground);
  for (let x = 0; x <= width + 12; x += 12) {
    const wx = x + mid;
    ctx.lineTo(x, ground - 52 - Math.sin(wx * 0.009) * 22 - Math.sin(wx * 0.021 + 2) * 10);
  }
  ctx.lineTo(width, ground);
  ctx.fill();

  // Near: low hills with palms
  const near = scroll * 0.5;
  const nearTop = (wx) => 24 + Math.sin(wx * 0.013) * 9 + Math.sin(wx * 0.031) * 4;
  ctx.fillStyle = ctx.strokeStyle = sky.near;
  ctx.beginPath();
  ctx.moveTo(0, ground);
  for (let x = 0; x <= width + 12; x += 12) ctx.lineTo(x, ground - nearTop(x + near));
  ctx.lineTo(width, ground);
  ctx.fill();
  ctx.lineCap = "round";
  for (let i = Math.floor(near / 190) - 1; i * 190 - near < width + 60; i++) {
    if (hash(i + 77) < 0.35) continue;
    const wx = i * 190 + hash(i) * 110;
    const x = wx - near;
    const base = ground - nearTop(wx) + 5;
    const h = 42 + hash(i + 12) * 34;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(x, base);
    ctx.quadraticCurveTo(x + 3, base - h * 0.6, x + 11, base - h);
    ctx.stroke();
    ctx.lineWidth = 5;
    for (const [dx, dy] of [[-27, 4], [-20, -14], [2, -20], [22, -12], [28, 6]]) {
      ctx.beginPath();
      ctx.moveTo(x + 11, base - h);
      ctx.quadraticCurveTo(x + 11 + dx * 0.6, base - h + dy - 9, x + 11 + dx, base - h + dy);
      ctx.stroke();
    }
  }

  // Ground
  ctx.fillStyle = sky.soil;
  ctx.fillRect(0, ground, width, height - ground);
  ctx.fillStyle = sky.ground;
  ctx.beginPath();
  ctx.moveTo(0, ground - 3);
  ctx.lineTo(width, ground - 3);
  for (let x = width + 20; x >= -20; x -= 20) {
    ctx.lineTo(x, ground + 17 + Math.sin((x + scroll - (scroll % 20)) * 0.05) * 4);
  }
  ctx.fill();
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, ground - 4, width, 3);

  // Pebbles, bones and tufts that scroll with the ground
  for (let i = Math.floor(scroll / 74) - 1; i * 74 - scroll < width + 40; i++) {
    const x = i * 74 - scroll + hash(i + 200) * 50;
    const y = ground + 30 + hash(i + 300) * Math.min(120, height - ground - 40);
    ctx.fillStyle = ctx.strokeStyle = sky.ground;
    if (hash(i + 400) > 0.86) {
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 16, y - 5);
      ctx.stroke();
      for (const [bx, by] of [[-2, -2], [0, 3], [16, -8], [19, -4]]) dot(ctx, x + bx, y + by, 3.4, sky.ground);
    } else {
      ctx.beginPath();
      ctx.roundRect(x, y, 6 + hash(i + 500) * 16, 5, 2.5);
      ctx.fill();
    }
  }
}
