// How Cinder moves. Runs at a fixed 60 steps a second and knows nothing about
// drawing or keys, so the same code can be driven by a person or by a test.
// Distances are pixels, speeds are pixels per second, times are seconds.

const STEP = 1 / 60;
const PLAYER_W = 8, PLAYER_H = 11;

const MOVE = {
  run: 90, accel: 1000, overDrag: 400, airControl: 0.65,
  gravity: 900, hang: 40, maxFall: 160, fastFall: 240,
  jump: 105, jumpPush: 40, jumpHold: 0.2, coyote: 0.1, buffer: 0.1, cornerNudge: 4,
  wallReach: 3, wallJump: 130, wallLock: 0.16, wallSlide: 20, wallSlideTime: 1.2,
  dash: 240, dashExit: 160, dashTime: 0.15, dashRest: 0.2, dashFreeze: 3,
  superJump: 260, superWallX: 170, superWallY: 160,
  climbUp: 45, climbDown: 80, stamina: 110, tired: 20, climbUpCost: 45.45, climbHoldCost: 10, climbJumpCost: 27.5,
  spring: 185, crystalBack: 2.5, crumbleShake: 0.55, crumbleBack: 2,
};

const approach = (v, to, by) => (v < to ? Math.min(v + by, to) : Math.max(v - by, to));

class Run {
  constructor(room, taken = false) {
    this.room = room;
    this.events = []; // things for the sound and particles to react to
    this.clock = 0;
    this.freeze = 0;
    this.exited = false;
    this.won = false;
    this.crystals = room.crystals.map(() => 0); // seconds until it is back
    this.crumbles = room.crumbles.map(() => ({ phase: 0, t: 0 })); // 0 whole, 1 shaking, 2 gone
    this.flames = room.flames.map((f) => !f.ice); // which are solid: you start with your flame lit
    this.berry = taken ? 2 : 0; // 0 waiting, 1 following, 2 kept
    this.berryT = 0;
    this.movers = room.movers.map((m) => ({ ...room.moverAt(m, 0), w: m.w, h: m.h, vx: 0, vy: 0 }));
    this.p = {
      x: room.spawn.x, y: room.spawn.y, w: PLAYER_W, h: PLAYER_H, rx: 0, ry: 0, vx: 0, vy: 0,
      facing: 1, grounded: true, dead: false, state: "move",
      coyote: 0, jumpBuf: 0, dashBuf: 0, holdT: 0, holdV: 0, autoHold: false,
      lockT: 0, lockDir: 0, slideT: MOVE.wallSlideTime, sliding: 0, hopT: 0, hopDir: 0,
      dashes: 1, dashT: 0, dashRest: 0, dashAim: false, dashX: 0, dashY: 0, oldVx: 0,
      stamina: MOVE.stamina, climbWait: 0, liftX: 0, liftY: 0, liftT: 0,
    };
  }

  // A cheap copy, so a test can try many futures from one moment
  clone() {
    const c = Object.create(Run.prototype);
    Object.assign(c, this);
    c.events = [];
    c.crystals = this.crystals.slice();
    c.flames = this.flames.slice();
    c.crumbles = this.crumbles.map((b) => ({ phase: b.phase, t: b.t }));
    c.movers = this.movers.map((m) => ({ ...m }));
    c.p = { ...this.p };
    return c;
  }

  emit(k, x = this.p.x + 4, y = this.p.y + 6, extra) { this.events.push({ k, x, y, ...extra }); }

  // ---- What is where ----

  solidAt(x, y, skip) {
    const { w, h } = this.p;
    if (this.room.tilesHit(x, y, w, h)) return true;
    const me = { x, y, w, h };
    for (let i = 0; i < this.crumbles.length; i++) if (this.crumbles[i].phase < 2 && overlap(me, this.room.crumbles[i])) return true;
    for (const m of this.movers) if (m !== skip && overlap(me, m)) return true;
    return this.flames.length > 0 && this.flameHit(x, y, skip === "ice");
  }

  flameHit(x, y, skipIce) {
    const room = this.room;
    for (let ty = Math.floor(y / TILE); ty <= Math.floor((y + PLAYER_H - 1) / TILE); ty++) {
      if (ty < 0 || ty >= room.h) continue;
      for (let tx = Math.max(0, Math.floor(x / TILE)); tx <= Math.min(room.w - 1, Math.floor((x + PLAYER_W - 1) / TILE)); tx++) {
        const id = room.flameAt[ty * room.w + tx];
        if (id >= 0 && this.flames[id] && !(skipIce && room.flames[id].ice)) return true;
      }
    }
    return false;
  }

  plankAt(x, y) { // is there a plank exactly under these feet?
    const feet = y + PLAYER_H;
    if (feet % TILE !== 0) return false;
    const ty = feet / TILE;
    if (ty < 0 || ty >= this.room.h) return false;
    for (let tx = Math.floor(x / TILE); tx <= Math.floor((x + PLAYER_W - 1) / TILE); tx++) {
      if (tx >= 0 && tx < this.room.w && this.room.plank[ty * this.room.w + tx]) return true;
    }
    return false;
  }

  floorAt(x, y) { return this.solidAt(x, y + 1) || this.plankAt(x, y); }

  wallAt(dir, reach) { // a wall you can hold, not the edge of the room
    const { x, y } = this.p, nx = x + dir * reach;
    if (nx < 0 || nx + PLAYER_W > this.room.w * TILE) return false;
    const me = { x: nx, y, w: PLAYER_W, h: PLAYER_H };
    if (this.room.spikes.some((s) => s.dir === (dir > 0 ? "<" : ">") && overlap(me, s))) return false; // spiked
    return this.solidAt(nx, y);
  }

  // ---- Moving, one pixel at a time ----

  moveX(amount) {
    const p = this.p;
    p.rx += amount;
    let n = Math.round(p.rx);
    p.rx -= n;
    const s = Math.sign(n);
    for (; n !== 0; n -= s) {
      if (!this.solidAt(p.x + s, p.y)) { p.x += s; continue; }
      if (p.state === "dash" && p.dashY === 0 && this.slipPast(s)) continue;
      p.vx = 0; p.rx = 0;
      return;
    }
  }

  slipPast(s) { // a sideways dash forgives clipping a corner
    const p = this.p;
    for (let i = 1; i <= MOVE.cornerNudge; i++) for (const d of [-i, i]) {
      if (d > 0 && p.grounded) continue;
      if (!this.solidAt(p.x, p.y + d) && !this.solidAt(p.x + s, p.y + d)) { p.y += d; p.x += s; return true; }
    }
    return false;
  }

  moveY(amount) {
    const p = this.p;
    p.ry += amount;
    let n = Math.round(p.ry);
    p.ry -= n;
    const s = Math.sign(n);
    for (; n !== 0; n -= s) {
      if (s > 0 ? !this.floorAt(p.x, p.y) : !this.solidAt(p.x, p.y - 1)) { p.y += s; continue; }
      if (s < 0) {
        if (this.nudgeCorner()) continue;
        p.holdT = 0;
      } else if (p.vy > 60) this.emit("land", p.x + 4, p.y + 11, { speed: p.vy });
      if (s > 0 && p.state === "dash" && p.dashX !== 0 && p.dashY > 0) { // a low dash skids along the floor
        p.dashX = Math.sign(p.dashX); p.dashY = 0; p.vx *= 1.2;
      }
      p.vy = 0; p.ry = 0;
      return;
    }
  }

  nudgeCorner() { // bumping your head on a corner slides you around it
    const p = this.p;
    for (let i = 1; i <= MOVE.cornerNudge; i++) for (const d of [-i, i]) {
      if (d * p.vx < 0) continue;
      if (!this.solidAt(p.x + d, p.y - 1)) { p.x += d; p.y -= 1; return true; }
    }
    return false;
  }

  moveMovers() {
    const p = this.p;
    this.room.movers.forEach((def, i) => {
      const m = this.movers[i], to = this.room.moverAt(def, this.clock);
      const dx = to.x - m.x, dy = to.y - m.y;
      const on = p.y + p.h === m.y && p.x < m.x + m.w && p.x + p.w > m.x && p.vy >= 0;
      const held = p.state === "climb" && p.y < m.y + m.h && p.y + p.h > m.y && (p.facing > 0 ? p.x + p.w === m.x : p.x === m.x + m.w);
      const ahead = this.room.moverAt(def, this.clock + 2);
      m.vx = (ahead.x - m.x) * 20; m.vy = (ahead.y - m.y) * 20;
      if (on || held) { p.liftX = m.vx; p.liftY = m.vy; p.liftT = 0.1; }
      if (!dx && !dy) return;
      m.x = to.x; m.y = to.y;
      if (on || held) {
        if (!this.solidAt(p.x + dx, p.y, m)) p.x += dx;
        if (!this.solidAt(p.x, p.y + dy, m)) p.y += dy;
      }
      if (overlap(p, m)) {
        if (dy < 0 && p.y + p.h - m.y <= 6) p.y = m.y - p.h;
        else if (dy > 0 && m.y + m.h - p.y <= 6) p.y = m.y + m.h;
        else if (dx > 0) p.x = m.x + m.w;
        else if (dx < 0) p.x = m.x - p.w;
        if (this.solidAt(p.x, p.y)) this.die();
      }
    });
  }

  // ---- One step ----

  // input: { x, y, jump, jumpHeld, dash, grab } where jump and dash are true
  // only on the step they were pressed.
  step(input) {
    const p = this.p;
    if (p.dead || this.exited || this.won) return;
    if (input.jump) p.jumpBuf = MOVE.buffer;
    if (input.dash) p.dashBuf = MOVE.buffer;
    if (this.freeze > 0) { this.freeze--; return; }
    this.clock++;

    this.moveMovers();
    if (p.dead) return;
    this.stepBlocks();

    for (const k of ["coyote", "jumpBuf", "dashBuf", "lockT", "hopT", "dashRest", "climbWait", "liftT"]) if (p[k] > 0) p[k] -= STEP;
    p.grounded = p.vy >= 0 && this.floorAt(p.x, p.y);
    if (p.grounded) {
      p.coyote = MOVE.coyote;
      p.stamina = MOVE.stamina;
      p.slideT = MOVE.wallSlideTime;
      const warm = !this.flames.length || this.solidAt(p.x, p.y + 1, "ice") || this.plankAt(p.x, p.y); // ice can't relight you
      if (warm && p.dashRest <= 0.1 && p.state !== "dash" && p.dashes < 1) { p.dashes = 1; this.emit("refill"); }
    }
    p.sliding = 0;

    if (p.state !== "dash" && p.dashBuf > 0 && p.dashes > 0 && p.dashRest <= 0) {
      p.state = "dash";
      p.dashT = MOVE.dashTime; p.dashRest = MOVE.dashRest; p.dashBuf = 0;
      p.dashes--;
      p.dashAim = true;
      p.oldVx = p.vx; p.vx = p.vy = 0; p.holdT = 0; p.hopT = 0; p.lockT = 0;
      this.freeze = MOVE.dashFreeze; // a beat to finish pressing a diagonal
      return;
    }
    if (p.state === "dash") this.stepDash(input);
    else if (p.state === "climb") this.stepClimb(input);
    else this.stepMove(input);

    this.moveX(p.vx * STEP);
    this.moveY(p.vy * STEP);
    this.touch();
  }

  stepMove(input) {
    const p = this.p;
    const dir = p.lockT > 0 ? p.lockDir : input.x;
    if (dir) p.facing = dir;

    if (input.grab && p.stamina > MOVE.tired && p.vy >= 0 && p.vx * p.facing >= 0 && this.wallAt(p.facing, 2)) {
      while (!this.solidAt(p.x + p.facing, p.y)) p.x += p.facing;
      p.state = "climb"; p.vx = 0; p.vy *= 0.2; p.climbWait = 0.1; p.rx = 0;
      p.slideT = MOVE.wallSlideTime;
      this.emit("grab");
      this.stepClimb(input);
      return;
    }

    const grip = p.grounded ? 1 : MOVE.airControl;
    const over = Math.abs(p.vx) > MOVE.run && Math.sign(p.vx) === dir;
    p.vx = approach(p.vx, MOVE.run * dir, (over ? MOVE.overDrag : MOVE.accel) * grip * STEP);
    if (p.hopT > 0 && !this.solidAt(p.x + p.hopDir, p.y)) p.vx = 80 * p.hopDir; // step over the top of a climb

    if (!p.grounded) {
      let fall = input.y > 0 ? MOVE.fastFall : MOVE.maxFall;
      if (p.vy >= 0 && dir && input.y <= 0 && p.slideT > 0 && this.wallAt(dir, 1)) {
        fall = MOVE.maxFall + (MOVE.wallSlide - MOVE.maxFall) * (p.slideT / MOVE.wallSlideTime);
        p.slideT -= STEP;
        p.sliding = dir;
      }
      const g = Math.abs(p.vy) < MOVE.hang && (input.jumpHeld || p.autoHold) ? 0.5 : 1;
      p.vy = approach(p.vy, fall, MOVE.gravity * g * STEP);
    }
    if (p.holdT > 0) {
      p.holdT -= STEP;
      if (input.jumpHeld || p.autoHold) p.vy = Math.min(p.vy, p.holdV);
      else p.holdT = 0;
    } else p.autoHold = false;

    if (p.jumpBuf > 0) {
      if (p.coyote > 0) this.jump(dir);
      else for (const side of [p.facing, -p.facing]) {
        if (!this.wallAt(side, MOVE.wallReach)) continue;
        if (input.grab && side === p.facing && p.stamina > 0) this.climbJump(dir);
        else this.wallJump(-side, input.x);
        break;
      }
    }
  }

  launch(vx, vy) {
    const p = this.p;
    p.jumpBuf = 0; p.coyote = 0; p.holdT = MOVE.jumpHold; p.autoHold = false;
    p.state = "move"; p.grounded = false; p.slideT = MOVE.wallSlideTime; p.hopT = 0;
    p.vx = vx; p.vy = vy;
    if (p.liftT > 0) { p.vx += p.liftX; p.vy += Math.min(0, p.liftY); p.liftT = 0; }
    p.holdV = p.vy;
  }

  jump(dir) {
    this.launch(this.p.vx + MOVE.jumpPush * dir, -MOVE.jump);
    this.emit("jump", this.p.x + 4, this.p.y + 11);
  }

  climbJump(dir) {
    this.p.stamina -= MOVE.climbJumpCost;
    this.jump(dir);
  }

  wallJump(dir, held) {
    const p = this.p;
    if (held) { p.lockT = MOVE.wallLock; p.lockDir = dir; }
    p.facing = dir;
    this.launch(MOVE.wallJump * dir, -MOVE.jump);
    this.emit("walljump", p.x + (dir > 0 ? 0 : 8), p.y + 6, { dir });
  }

  stepClimb(input) {
    const p = this.p;
    if (p.jumpBuf > 0) {
      if (input.x === -p.facing) this.wallJump(-p.facing, input.x);
      else this.climbJump(input.x);
      return;
    }
    if (!input.grab || p.stamina <= 0) { p.state = "move"; return; }
    if (!this.wallAt(p.facing, 1)) {
      p.state = "move";
      if (p.vy < 0) { p.vy = -90; p.hopT = 0.2; p.hopDir = p.facing; p.vx = 80 * p.facing; }
      return;
    }
    let to = 0;
    if (p.climbWait <= 0) {
      if (input.y < 0) { to = -MOVE.climbUp; p.stamina -= MOVE.climbUpCost * STEP; }
      else if (input.y > 0) to = p.grounded ? 0 : MOVE.climbDown;
      else if (!p.grounded) p.stamina -= MOVE.climbHoldCost * STEP;
    }
    p.vy = approach(p.vy, to, MOVE.gravity * STEP);
  }

  stepDash(input) {
    const p = this.p;
    if (p.dashAim) {
      p.dashAim = false;
      let { x, y } = input;
      if (!x && !y) x = p.facing;
      const l = Math.hypot(x, y);
      p.dashX = x / l; p.dashY = y / l;
      if (x) p.facing = x;
      p.vx = p.dashX * MOVE.dash; p.vy = p.dashY * MOVE.dash;
      if (Math.sign(p.oldVx) === Math.sign(p.vx) && Math.abs(p.oldVx) > Math.abs(p.vx)) p.vx = p.oldVx;
      if (p.grounded && x && y > 0) { p.dashX = x; p.dashY = 0; p.vy = 0; p.vx *= 1.2; }
      this.emit("dash", p.x + 4, p.y + 6, { dx: p.dashX, dy: p.dashY });
    }
    if (p.jumpBuf > 0) {
      if (p.dashY === 0 && p.coyote > 0) { // jumping out of a floor dash keeps the speed
        this.launch(MOVE.superJump * p.facing, -MOVE.jump);
        this.emit("superjump", p.x + 4, p.y + 11);
        return;
      }
      for (const side of [p.facing, -p.facing]) {
        if (!this.wallAt(side, MOVE.wallReach)) continue;
        this.wallJump(-side, input.x);
        if (p.dashX === 0 && p.dashY < 0) { p.vx = -side * MOVE.superWallX; p.vy = p.holdV = -MOVE.superWallY; }
        return;
      }
    }
    p.dashT -= STEP;
    if (p.dashT > 0) return;
    p.state = "move";
    if (p.dashY <= 0) {
      p.vx = p.dashX * MOVE.dashExit;
      p.vy = p.dashY * MOVE.dashExit * 0.75;
    }
  }

  // Ember stone is solid while your flame is lit, and ice while it is spent.
  // A block never closes on you: it waits until you are out of it.
  stepFlames() {
    const lit = this.p.dashes > 0;
    let changed = false;
    this.flames.forEach((solid, i) => {
      const f = this.room.flames[i], want = f.ice !== lit;
      if (solid === want || (want && f.tiles.some((b) => overlap(this.p, b)))) return;
      this.flames[i] = want;
      changed = true;
    });
    if (changed) this.emit("swap", undefined, undefined, { lit });
  }

  stepBlocks() {
    const p = this.p;
    this.stepFlames();
    this.crystals.forEach((t, i) => {
      if (t <= 0) return;
      this.crystals[i] = t - STEP;
      if (this.crystals[i] <= 0) this.emit("crystalback", this.room.crystals[i].x + 5, this.room.crystals[i].y + 5);
    });
    this.crumbles.forEach((c, i) => {
      const b = this.room.crumbles[i];
      if (c.phase === 0) {
        const on = p.y + p.h === b.y && p.x < b.x + b.w && p.x + p.w > b.x && p.vy >= 0;
        const held = p.state === "climb" && p.y < b.y + b.h && p.y + p.h > b.y && (p.facing > 0 ? p.x + p.w === b.x : p.x === b.x + b.w);
        if (on || held) { c.phase = 1; c.t = MOVE.crumbleShake; this.emit("shake", b.x + b.w / 2, b.y + 8, { w: b.w }); }
        return;
      }
      c.t -= STEP;
      if (c.t > 0) return;
      if (c.phase === 1) { c.phase = 2; c.t = MOVE.crumbleBack; this.emit("crumble", b.x + b.w / 2, b.y + 4, { w: b.w }); }
      else if (!overlap(p, b)) { c.phase = 0; this.emit("rebuild", b.x + b.w / 2, b.y + 4, { w: b.w }); }
    });
  }

  touch() {
    const p = this.p, room = this.room;
    const soft = { x: p.x + 1, y: p.y + 1, w: p.w - 2, h: p.h - 2 };

    if (room.exit === "right" && p.x + 4 >= room.w * TILE) return this.leave();
    if (room.exit === "up" && p.y < -4) return this.leave();
    if (p.y > room.h * TILE + 4) return this.die();

    for (const s of room.spikes) {
      if (!overlap(soft, s)) continue;
      // Only when moving into the points, so you can brush past from behind
      if (s.dir === "^" ? p.vy >= 0 : s.dir === "v" ? p.vy <= 0 : s.dir === "<" ? p.vx >= 0 : p.vx <= 0) return this.die();
    }

    room.springs.forEach((s, i) => {
      if (p.vy < 0 || !overlap(p, s)) return;
      p.y = s.y - p.h; p.ry = 0;
      this.launch(p.vx * 0.2, -MOVE.spring);
      p.autoHold = true;
      p.dashes = 1; p.stamina = MOVE.stamina;
      this.emit("spring", s.x + 4, s.y, { i });
    });

    room.crystals.forEach((c, i) => {
      if (this.crystals[i] > 0 || (p.dashes > 0 && p.stamina > MOVE.tired) || !overlap(p, c)) return;
      this.crystals[i] = MOVE.crystalBack;
      p.dashes = 1; p.stamina = MOVE.stamina;
      this.freeze = 3;
      this.emit("crystal", c.x + 5, c.y + 5);
    });

    if (this.berry === 0 && room.berries[0] && overlap(p, room.berries[0])) { this.berry = 1; this.berryT = 0; this.emit("berry"); }
    if (this.berry === 1) { // it is yours once you are safely on the ground
      this.berryT = p.grounded && p.state === "move" ? this.berryT + STEP : 0;
      if (this.berryT > 0.15) this.keepBerry();
    }

    if (room.goal && p.grounded && overlap(p, room.goal)) { if (this.berry === 1) this.keepBerry(); this.won = true; this.emit("goal"); }
  }

  keepBerry() { this.berry = 2; this.emit("keep"); }
  leave() { if (this.berry === 1) this.keepBerry(); this.exited = true; this.emit("exit"); }
  die() { if (this.p.dead) return; this.p.dead = true; this.emit("die"); }
}
