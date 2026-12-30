// The look of each time of day, and the four built-in levels.

const unit = (v) => { const l = Math.hypot(...v); return v.map((n) => n / l); };
// blocks: pairs of [side, top] colours that the "colour" of a block picks from
const THEMES = {
  dawn: {
    label: "Dawn",
    skyTop: hex("#2f97e0"), horizon: hex("#ffe9d2"), glow: [0.9, 0.5, 0.25], sunDir: unit([0.62, 0.62, 0.42]), stars: 0,
    sun: [1.25, 1.08, 0.86], skyLight: [0.55, 0.66, 0.82], groundLight: [0.5, 0.42, 0.4], fog: 0.0055,
    cloud: hex("#fff3e6"), cloudDark: hex("#e9c9c4"),
    blocks: [["#e8dccb", "#4fae7b"], ["#c9664b", "#f0a35c"], ["#d7d2cf", "#f6f1ea"], ["#3f6f8f", "#6fb2c9"]],
  },
  noon: {
    label: "Noon",
    skyTop: hex("#1583c7"), horizon: hex("#c4ecf0"), glow: [0.5, 0.45, 0.3], sunDir: unit([-0.42, 0.85, 0.3]), stars: 0,
    sun: [1.08, 1.0, 0.84], skyLight: [0.46, 0.6, 0.72], groundLight: [0.55, 0.42, 0.32], fog: 0.0048,
    cloud: hex("#ffffff"), cloudDark: hex("#a9d6e6"),
    blocks: [["#cf7440", "#f0b04f"], ["#7a4a6b", "#d9739a"], ["#e8c9a0", "#fff0d0"], ["#1f7a74", "#46bfa6"]],
  },
  dusk: {
    label: "Dusk",
    skyTop: hex("#4a3b86"), horizon: hex("#ff9f7f"), glow: [1.0, 0.45, 0.3], sunDir: unit([-0.7, 0.42, -0.5]), stars: 0.25,
    sun: [1.35, 0.8, 0.6], skyLight: [0.5, 0.44, 0.78], groundLight: [0.42, 0.26, 0.42], fog: 0.0055,
    cloud: hex("#ffb59c"), cloudDark: hex("#a9608f"),
    blocks: [["#7d6bb0", "#f2a0a0"], ["#3c3b78", "#6f8fe0"], ["#c9a9c9", "#ffe0cf"], ["#8a3f63", "#e8605f"]],
  },
  night: {
    label: "Night",
    skyTop: hex("#0a1440"), horizon: hex("#3d5f9e"), glow: [0.35, 0.45, 0.7], sunDir: unit([0.5, 0.75, -0.45]), stars: 0.9,
    sun: [0.62, 0.74, 1.05], skyLight: [0.36, 0.46, 0.85], groundLight: [0.2, 0.22, 0.45], fog: 0.0055,
    cloud: hex("#5a78b8"), cloudDark: hex("#26376f"),
    blocks: [["#4d63a6", "#62c6c0"], ["#5a3f86", "#c07ae0"], ["#8fa3cf", "#dfe9ff"], ["#28406e", "#3f7fd0"]],
  },
};
for (const k in THEMES) {
  const theme = THEMES[k];
  theme.blocks = theme.blocks.map((pair) => pair.map(hex));
  // Scenery is paler, so it never looks like somewhere to land
  theme.far = theme.blocks.map((pair) => pair.map((c) => c.map((v, i) => lerp(v, theme.horizon[i], 0.5))));
}

const LEVELS = (() => {
  // Levels are laid out by how far forward (f), right (x) and up you are
  const plan = (id, name, theme, about, par, draw) => {
    const objects = [];
    const add = (t, x, y, f, more) => { objects.push({ t, x, y, z: -f, ...more }); };
    const box = (t, x0, x1, y0, y1, f0, f1, more) => add(t, (x0 + x1) / 2, (y0 + y1) / 2, (f0 + f1) / 2, { w: x1 - x0, h: y1 - y0, d: f1 - f0, ...more });
    const on = (t, x, top, f, more) => add(t, x, top + KINDS[t].size[1] / 2, f, more);
    draw({
      // A cliff rising out of the cloud, or a slab if you give it a height
      ground: (x, w, top, f0, f1, more = {}) => {
        const { h = top - CLOUD_Y + 2, ...rest } = more;
        box("block", x - w / 2, x + w / 2, top - h, top, f0, f1, rest);
      },
      block: (x0, x1, y0, y1, f0, f1, c = 0) => box("block", x0, x1, y0, y1, f0, f1, { c }),
      // A slope going forward, from height a to height b, with rock beneath
      slope: (x, w, f0, f1, a, b, c = 0) => {
        const low = Math.min(a, b);
        box("ramp", x - w / 2, x + w / 2, low, Math.max(a, b), f0, f1, { r: b > a ? 3 : 1, c });
        box("block", x - w / 2, x + w / 2, CLOUD_Y - 2, low, f0, f1, { c });
      },
      spikes: (x0, x1, y0, y1, f0, f1) => box("spikes", x0, x1, y0, y1, f0, f1),
      crumble: (x, top, f, w = 3) => box("crumble", x - w / 2, x + w / 2, top - 0.8, top, f - w / 2, f + w / 2),
      mover: (x, top, f, w, d, dx, dy, df, period, phase = 0) => box("mover", x - w / 2, x + w / 2, top - 0.8, top, f - d / 2, f + d / 2, { dx, dy, dz: -df, period, phase }),
      bounce: (x, top, f, power = 22, w = 3) => add("bounce", x, top + 0.25, f, { w, h: 0.5, d: w, power }),
      boost: (x, top, f, w = 4, d = 6) => add("boost", x, top + 0.1, f, { w, h: 0.2, d, r: 3 }),
      crystal: (x, y, f) => add("crystal", x, y, f),
      shard: (x, y, f) => add("shard", x, y, f),
      shards: (n, x, y, f, dx, dy, df) => { for (let i = 0; i < n; i++) add("shard", x + dx * i, y + dy * i, f + df * i); },
      check: (x, top, f, r = 3) => on("check", x, top, f, { r }),
      sign: (x, top, f, text, r = 3) => on("sign", x, top, f, { text, r }),
      spawn: (x, top, f, r = 3) => on("spawn", x, top, f, { r }),
      goal: (x, top, f, r = 3) => on("goal", x, top, f, { r }),
    });
    return { id, name, theme, about, par, objects };
  };

  return [
    plan("first-light", "First Light", "dawn", "Learn to run, climb, slide and kick off walls.", [17, 25, 42], (b) => {
      b.spawn(0, 0, -3);
      b.ground(0, 12, 0, -8, 11);
      b.sign(-4, 0, 1, "Move with W A S D and look with the mouse. Press Space to jump, and hold it to jump higher.");
      b.shards(3, 0, 1, 3, 0, 0, 2.5);
      b.ground(0, 9, 0, 16, 24);
      b.ground(0, 9, 1.5, 29, 37);
      b.sign(-3, 1.5, 30.5, "Too high to jump? Jump and keep holding forward. You will pull yourself up onto the ledge.");
      b.ground(0, 9, 4.6, 37, 58.5);
      b.check(0, 4.6, 40);
      b.sign(-3.4, 4.6, 42.5, "Press Shift while running to slide under low gaps.");
      b.block(-4.5, 4.5, 5.7, 9.6, 46, 50, 1);
      b.shards(2, 0, 5.2, 47, 0, 0, 2);
      b.check(0, 4.6, 51.8);
      b.sign(-3.4, 4.6, 52.5, "Slide, then jump. You keep the speed and go much further.");
      b.shards(3, 0, 7.4, 60, 0, 0, 2.2);
      b.ground(0, 9, 4.6, 69, 84);
      b.check(0, 4.6, 73);
      b.sign(-3.4, 4.6, 74.5, "Jump at a wall, then jump again to kick off it. Go from wall to wall to climb.");
      b.block(-5.5, -3, 4.6, 16.5, 78, 84, 1);
      b.block(3, 5.5, 4.6, 16.5, 78, 84, 1);
      b.shards(3, 0, 7.5, 81, 0, 2.4, 0);
      b.ground(0, 11, 13.6, 84, 97);
      b.check(0, 13.6, 87);
      b.sign(-4, 13.6, 90, "Slide down slopes to build up speed. Click or press E in the air to dash.");
      b.slope(0, 8, 97, 113, 13.6, 5.6);
      b.shards(3, 0, 11.6, 102.5, 0, -2, 4);
      b.ground(0, 8, 5.6, 113, 122);
      b.crystal(0, 8, 129);
      b.ground(0, 12, 5.6, 136, 152);
      b.goal(0, 5.6, 146);
      // Scenery and a hidden route along the side
      b.block(9, 12, -18, 3.4, 22, 26, 2);
      b.shard(10.5, 4.4, 24);
      b.block(-13, -9, -18, 9, 58, 63, 2);
      b.shard(-11, 10, 60.5);
    }),

    plan("the-flume", "The Flume", "noon", "Long slopes, boost strips and big jumps.", [24, 33, 52], (b) => {
      b.spawn(0, 20, -4);
      b.ground(0, 10, 20, -8, 8);
      b.sign(-3.4, 20, 0, "Hold Shift the whole way down. Slopes keep adding speed.");
      b.slope(0, 9, 8, 34, 20, 9);
      b.shards(4, 0, 18.6, 13, 0, -2.1, 5);
      b.ground(0, 9, 9, 34, 48);
      b.block(-4.5, 4.5, 10.1, 13.6, 39, 43, 1);
      b.shards(3, 0, 12.5, 51, 0, 0, 3.5);
      b.ground(0, 10, 9, 62, 74);
      b.check(0, 9, 66);
      b.sign(-3.6, 9, 67.5, "Pads throw you up. Hold forward to grab the edge.");
      b.bounce(0, 9, 72);
      b.ground(0, 14, 17, 74, 88);
      b.check(0, 17, 78, 0);
      b.sign(4.6, 17, 85.5, "Time your jump. The platform carries you, and so does its speed.", 0);
      b.mover(11, 17, 81, 5, 5, 13, 0, 0, 5.5);
      b.shards(3, 13, 18.6, 81, 5, 0, 0);
      b.ground(34, 12, 17, 74, 108);
      b.check(33, 17, 82);
      b.sign(30, 17, 88, "Run over the boost strip and jump at the very end.");
      b.boost(34, 17, 99, 5, 10);
      b.shards(4, 34, 20, 112, 0, 0, 4);
      b.ground(34, 12, 14, 126, 140);
      b.check(34, 14, 130);
      b.slope(34, 14, 140, 170, 14, 2);
      b.spikes(27, 33, 8.2, 10, 151, 152.2);
      b.spikes(35, 41, 5, 6.8, 159, 160.2);
      b.shards(2, 37.5, 10.4, 151.5, -7, -3.2, 8);
      b.ground(34, 14, 2, 170, 186);
      b.check(34, 2, 173.5);
      b.boost(34, 2, 179, 6, 8);
      b.slope(34, 8, 186, 196, 2, 7);
      b.shards(3, 34, 12, 200, 0, 0.3, 4);
      b.ground(34, 14, 7, 213, 238);
      b.goal(34, 7, 231);
      b.block(20, 24, -18, 24, 98, 106, 3);
      b.block(44, 49, -18, 12, 150, 158, 3);
      b.block(18, 22, -18, 9, 168, 176, 3);
    }),

    plan("chimney", "Chimney", "dusk", "Climb round and round the great pillar.", [38, 50, 75], (b) => {
      b.spawn(11, 0, -4);
      b.ground(11, 10, 0, -8, 12);
      b.sign(14.6, 0, 1, "Jump alongside a wall and hold forward to run along it. Jump again to push off.");
      b.block(-6, 6, -18, 44, 6, 30, 1); // the great pillar
      b.shards(4, 6.9, 4.4, 14, 0, 0.1, 3.6);
      b.ground(11, 10, 0, 29, 42);
      b.check(11, 0, 33);
      b.sign(14.6, 0, 35, "Press Shift in the air to slam down. Jump as you land to go twice as high.");
      b.ground(-1, 14, 5.6, 31, 42, { c: 2 });
      b.check(0, 5.6, 36, 2);
      b.crumble(-12, 6.4, 36);
      b.crumble(-17, 7.2, 34);
      b.crumble(-17, 8, 28.5);
      b.crumble(-17, 8.8, 23);
      b.shards(3, -17, 8.8, 34, 0, 0.8, -5.5);
      b.ground(-17, 11, 9.4, 5, 18);
      b.check(-17, 9.4, 15.6, 1);
      b.block(-22.5, -19.6, 9.4, 26, 5, 13, 3);
      b.block(-14.4, -11.5, 9.4, 26, 5, 13, 3);
      b.shards(4, -17, 12, 9, 0, 3, 0);
      b.ground(-17, 11, 22, -7, 5, { c: 2 });
      b.check(-17, 22, 0, 0);
      b.sign(-14, 22, 3, "Dashing uses your scarf. When it turns pale, touch the ground or a crystal to dash again.", 0);
      b.crystal(-2, 24, -1);
      b.crystal(5.5, 24, -1);
      b.shards(2, -5.5, 24.6, -1, 7.5, 0, 0);
      b.ground(17, 10, 21, -6, 4, { h: 3 });
      b.check(16, 21, -2, 3);
      b.mover(17, 21, 9, 5, 5, 0, 11, 0, 7);
      b.shards(3, 17, 24, 9, 0, 3.5, 0);
      b.ground(17, 10, 32, 13, 26, { h: 4, c: 2 });
      b.check(17, 32, 17);
      b.block(21, 23.5, 29, 40, 26, 48, 1);
      b.block(10.5, 13, 29, 42, 42, 66, 1);
      b.shards(3, 20.2, 37, 30, 0, 0.7, 4.5);
      b.shards(3, 13.8, 39, 49.5, 0, -0.2, 5);
      b.ground(17, 13, 32, 66, 84, { h: 5, c: 2 });
      b.goal(17, 32, 77);
      b.shard(0, 45, 22);
      b.block(-34, -28, -18, 14, 30, 38, 1);
      b.block(34, 40, -18, 20, 20, 30, 3);
    }),

    plan("long-night", "Long Night", "night", "Everything you know, with very little ground.", [42, 56, 90], (b) => {
      b.spawn(0, 10, -5);
      b.ground(0, 9, 10, -9, 10);
      b.shards(3, 0, 13, 15, 0, 0, 3);
      b.crystal(0, 12.5, 21);
      b.ground(0, 8, 10, 26.5, 36);
      b.check(0, 10, 31);
      b.block(4, 6.5, 6, 19, 36, 58, 1);
      b.block(-6.5, -4, 6, 21, 52, 76, 1);
      b.shards(3, 3.2, 12.8, 41, 0, 0.1, 5);
      b.shards(3, -3.2, 13.2, 60, 0, 0.1, 5);
      b.ground(0, 9, 10, 78, 120);
      b.check(0, 10, 81);
      b.block(-4.5, 4.5, 11.1, 15.5, 90, 94, 3);
      b.spikes(-4.5, 4.5, 10, 10.8, 98, 100.5);
      b.block(-4.5, 4.5, 11.1, 15.5, 107, 111, 3);
      b.shards(2, 0, 12.6, 98.2, 0, 0, 2);
      b.check(0, 10, 113.5);
      b.crystal(0, 12.5, 131);
      b.crystal(0, 13, 140);
      b.crumble(0, 10, 147, 4);
      b.ground(0, 9, 10, 152.5, 164);
      b.check(0, 10, 154.5);
      b.block(-5.5, -3, 10, 27, 157, 164, 1);
      b.block(3, 5.5, 10, 27, 157, 164, 1);
      b.spikes(-3, -2.7, 14, 16.4, 160.8, 164);
      b.spikes(2.7, 3, 20.5, 23, 157, 160);
      b.shards(3, 0, 13, 160.5, 0, 3.4, 0);
      b.ground(0, 11, 25, 164, 176);
      b.check(0, 25, 168);
      b.slope(0, 11, 176, 206, 25, 10);
      b.spikes(-5.5, 0.5, 20.4, 22.4, 183.4, 184.6);
      b.spikes(-0.5, 5.5, 12.9, 15, 198.4, 199.6);
      b.ground(0, 11, 10, 206, 220);
      b.boost(0, 10, 214, 6, 10);
      b.shards(3, 0, 13.4, 225, 0, 0, 4);
      b.ground(0, 9, 9, 240, 249);
      b.check(0, 9, 242);
      b.bounce(0, 9, 246, 25, 3.5);
      b.mover(0, 17.5, 254, 4, 4, 0, 0, 10, 4.5);
      b.ground(0, 13, 18, 271, 288, { c: 2 });
      b.goal(0, 18, 281);
      b.block(14, 19, -18, 22, 60, 68, 3);
      b.block(-22, -16, -18, 30, 150, 158, 3);
      b.block(16, 22, -18, 26, 205, 214, 3);
    }),
  ];
})();
