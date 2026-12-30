// How the goat moves. Runs at a fixed 120 steps a second and knows nothing
// about drawing, so the same code can be driven by a player or a test.
// Distances are metres, speeds metres per second.

const MOVE = {
  halfWidth: 0.4, tall: 1.7, low: 0.8,

  run: 11, accel: 95, brake: 80, turn: 11, overDrag: 13,
  airAccel: 50, airBrake: 13, airTurn: 4.5, airDrag: 2.2, maxSpeed: 36,

  jump: 13.2, riseGravity: 33, cutGravity: 80, fallGravity: 47, hang: 0.5, maxFall: 34,
  coyote: 0.11, buffer: 0.14,

  slideBoost: 6.5, slideTop: 18, slideDrag: 5.5, slideTurn: 3.2, slideStop: 5, slideJump: 12.2, slope: 36, slideRest: 0.2,

  wallJumpOut: 10.5, wallJumpUp: 12.8, wallLock: 0.2, wallSlide: 3.8, wallCoyote: 0.13,
  wallRunMin: 6, wallRunSpeed: 12.5, wallRunTime: 1.3, wallRunLift: 4.2, wallRunGravity: 8,

  dash: 27, dashTime: 0.15, dashExit: 15, dashRest: 0.32,
  slam: 36, slamJump: 19.6, slamWindow: 0.28,
  mantle: 1.25, mantleTime: 0.15, step: 0.5,
};

class Player {
  constructor(world) {
    this.world = world;
    this.events = [];
    this.near = [];
    this.respawn(world.spawn);
  }
  respawn(at) {
    this.x = at.x; this.y = at.y1 + 0.02; this.z = at.z;
    this.vx = this.vy = this.vz = 0;
    this.yaw = yawOf(at.r);
    this.height = MOVE.tall;
    this.grounded = false; this.ground = null; this.slopeVy = 0;
    this.canDash = true; this.dead = false;
    this.coyote = this.jumpBuffer = this.slideBuffer = this.dashBuffer = 0;
    this.dashing = this.dashRest = 0;
    this.sliding = false; this.slideTime = 0; this.slideRest = 0;
    this.slamming = false; this.slamWindow = 0;
    this.wall = null; this.wallCoyote = 0; this.lastWall = null; this.sameWall = 0;
    this.wallRunning = false; this.wallRunTime = 0; this.wallRunWall = null; this.wallSliding = false;
    this.lock = 0; this.fullJump = false; this.jumping = false;
    this.climb = null; this.airTime = 0; this.carryX = this.carryZ = 0;
    this.stepOffset = 0;
  }
  emit(k, data) { this.events.push({ k, ...data }); }
  get speed() { return Math.hypot(this.vx, this.vz); }

  // ---- Collision ----
  overlaps(o, x, y, z, h) {
    const w = MOVE.halfWidth - 0.001;
    return x + w > o.x0 && x - w < o.x1 && z + w > o.z0 && z - w < o.z1 && y + h > o.y0 + 0.001 && y < topAt(o, x, z) - 0.001;
  }
  fits(x, y, z, h) {
    for (const o of this.near) if (!o.off && this.overlaps(o, x, y, z, h)) return false;
    return true;
  }
  gather(dt) {
    const r = 2.6 + (this.speed + Math.abs(this.vy)) * dt * 2;
    this.near.length = 0;
    for (const o of this.world.solids) {
      if (!o.off && o.x0 < this.x + r && o.x1 > this.x - r && o.z0 < this.z + r && o.z1 > this.z - r && o.y0 < this.y + r + 2 && o.y1 > this.y - r) this.near.push(o);
    }
  }
  moveAcross(axis, dist) {
    if (!dist) return;
    this[axis] += dist;
    for (const o of this.near) {
      if (o.off || !this.overlaps(o, this.x, this.y, this.z, this.height)) continue;
      const top = topAt(o, this.x, this.z), rise = top - this.y;
      const reach = o.t === "ramp" ? 0.75 : this.grounded ? MOVE.step : 0.2;
      if (rise <= reach && this.fits(this.x, top + 0.002, this.z, this.height)) {
        this.stepOffset += rise;
        this.y = top;
        continue;
      }
      const w = MOVE.halfWidth;
      this[axis] = dist > 0 ? o[axis + "0"] - w : o[axis + "1"] + w;
      const v = axis === "x" ? "vx" : "vz";
      if (this[v] * dist > 0) {
        this["hit" + v] = this[v];
        this[v] = 0;
      }
    }
  }
  moveUp(dist) {
    const before = this.y;
    this.y += dist;
    for (const o of this.near) {
      if (o.off || !this.overlaps(o, this.x, this.y, this.z, this.height)) continue;
      const top = topAt(o, this.x, this.z);
      if (dist <= 0) {
        if (top - before < 0.75) { this.y = top; this.landed = o; }
      } else if (before + this.height <= o.y0 + 0.05) {
        this.y = o.y0 - this.height;
        this.vy = Math.min(this.vy, 0);
      }
    }
  }
  // Stay stuck to steps and downhill slopes instead of hopping off them
  settle() {
    const w = MOVE.halfWidth;
    let best = null, high = this.y - 0.55;
    for (const o of this.near) {
      if (o.off || this.x + w <= o.x0 || this.x - w >= o.x1 || this.z + w <= o.z0 || this.z - w >= o.z1) continue;
      const top = topAt(o, this.x, this.z);
      if (top <= this.y + 0.02 && top > high) { high = top; best = o; }
    }
    if (best) {
      this.stepOffset += high - this.y;
      this.y = high;
      this.landed = best;
    }
  }

  // The wall you are pressed against, if there is one: { nx, nz, o }
  findWall(mx, mz) {
    const w = MOVE.halfWidth, low = this.y + 0.35, high = this.y + Math.min(this.height, 1.5);
    let best = null, bestScore = -9;
    for (const o of this.near) {
      if (o.off || o.y0 > low || o.y1 < this.y + 0.7 || o.y0 >= high) continue;
      for (const [nx, nz] of DIRS) {
        const x = this.x - nx * 0.1, z = this.z - nz * 0.1;
        if (!(x + w > o.x0 && x - w < o.x1 && z + w > o.z0 && z - w < o.z1)) continue;
        if (this.x + w - 0.02 > o.x0 && this.x - w + 0.02 < o.x1 && nx) continue;
        if (this.z + w - 0.02 > o.z0 && this.z - w + 0.02 < o.z1 && nz) continue;
        if (topAt(o, x, z) < this.y + 0.7) continue;
        const score = -(mx * nx + mz * nz) * 2 - (this.vx * nx + this.vz * nz) * 0.05;
        if (score > bestScore) { bestScore = score; best = { nx, nz, o }; }
      }
    }
    return best;
  }
  // Pull up onto a ledge at chest height or lower
  tryClimb(mx, mz) {
    if (this.vy > 7 || this.slamming) return false;
    for (const o of this.near) {
      const top = o.y1, rise = top - this.y;
      if (o.off || o.t === "ramp" || rise <= 0.02 || rise > MOVE.mantle) continue;
      for (const [nx, nz] of DIRS) {
        if (mx * nx + mz * nz > -0.35) continue;
        const w = MOVE.halfWidth, x = this.x - nx * 0.12, z = this.z - nz * 0.12;
        if (!(x + w > o.x0 && x - w < o.x1 && z + w > o.z0 && z - w < o.z1)) continue;
        if (nx ? this.x + w - 0.02 > o.x0 && this.x - w + 0.02 < o.x1 : this.z + w - 0.02 > o.z0 && this.z - w + 0.02 < o.z1) continue;
        const tx = this.x - nx * 0.6, tz = this.z - nz * 0.6;
        const h = this.fits(tx, top + 0.02, tz, MOVE.tall) ? MOVE.tall : MOVE.low;
        if (!this.fits(tx, top + 0.02, tz, h)) continue;
        const into = Math.max(-(this.vx * nx + this.vz * nz), nx ? Math.abs(this.hitvx || 0) : Math.abs(this.hitvz || 0), 7);
        this.climb = {
          t: 0, x: this.x, y: this.y, z: this.z, tx, ty: top + 0.01, tz, o, ox: o.x, oy: o.y, oz: o.z,
          vx: nx ? -nx * into : this.vx, vz: nz ? -nz * into : this.vz,
        };
        this.height = h;
        this.yaw = Math.atan2(-nx, -nz);
        this.wallRunning = this.wallSliding = false;
        this.dashing = 0;
        this.emit("climb");
        return true;
      }
    }
    return false;
  }

  // Steer towards a wanted direction. Extra speed is kept and bled off slowly.
  steer(dt, mx, mz, top, accel, brake, turn, drag) {
    const want = Math.min(1, Math.hypot(mx, mz)), speed = this.speed;
    if (want < 0.05) {
      const k = Math.max(0, speed - brake * dt) / (speed || 1);
      this.vx *= k; this.vz *= k;
      return;
    }
    const dx = mx / want, dz = mz / want, goal = top * want;
    if (speed > goal + 0.01 && this.vx * dx + this.vz * dz > -0.2 * speed) {
      const from = Math.atan2(this.vx, this.vz), off = angleDiff(from, Math.atan2(dx, dz));
      const to = from + clamp(off, -turn * dt, turn * dt);
      const next = Math.max(goal, speed - drag * dt * (1 + Math.abs(off)));
      this.vx = Math.sin(to) * next; this.vz = Math.cos(to) * next;
    } else {
      const ax = dx * goal - this.vx, az = dz * goal - this.vz, l = Math.hypot(ax, az);
      const k = l ? Math.min(1, (accel * dt) / l) : 0;
      this.vx += ax * k; this.vz += az * k;
    }
  }

  // input: { x, z } wanted direction in the world (length 0 to 1), jump and slide
  // held, and jumpPressed, slidePressed, dashPressed for this step only.
  step(dt, input) {
    if (this.dead) return;
    let { x: mx, z: mz } = input;
    const M = MOVE;
    for (const k of ["coyote", "jumpBuffer", "slideBuffer", "dashBuffer", "dashRest", "slideRest", "slamWindow", "wallCoyote", "lock"]) this[k] = Math.max(0, this[k] - dt);
    if (input.jumpPressed) this.jumpBuffer = M.buffer;
    if (input.dashPressed) this.dashBuffer = M.buffer;
    this.stepOffset *= Math.exp(-16 * dt);

    // Ride moving platforms, or be pushed by them
    this.carryX = this.carryZ = 0;
    if (this.grounded && this.ground?.t === "mover") {
      const o = this.ground;
      this.x += o.mx; this.y += o.my; this.z += o.mz;
      this.carryX = o.mx / dt; this.carryZ = o.mz / dt; this.carryY = o.my / dt;
    } else this.carryY = 0;
    this.gather(dt);
    for (const o of this.near) {
      if (o.t !== "mover" || !this.overlaps(o, this.x, this.y, this.z, this.height)) continue;
      const w = M.halfWidth;
      const ways = [["x", o.x0 - w - this.x], ["x", o.x1 + w - this.x], ["z", o.z0 - w - this.z], ["z", o.z1 + w - this.z], ["y", o.y1 - this.y]];
      const [axis, by] = ways.sort((a, b) => Math.abs(a[1]) - Math.abs(b[1]))[0];
      this[axis] += by;
    }

    if (this.climb) {
      const c = this.climb;
      c.t += dt / M.mantleTime;
      const k = Math.min(1, c.t), up = 1 - (1 - k) * (1 - k), along = k * k;
      const mvx = c.o.x - c.ox, mvy = c.o.y - c.oy, mvz = c.o.z - c.oz;
      this.x = lerp(c.x, c.tx, along) + mvx; this.y = lerp(c.y, c.ty, up) + mvy; this.z = lerp(c.z, c.tz, along) + mvz;
      if (k >= 1) {
        this.climb = null;
        this.vx = c.vx; this.vz = c.vz; this.vy = 0;
        this.touchDown(c.o, 0, input);
      }
      return;
    }

    const wasGrounded = this.grounded;
    if (wasGrounded) this.coyote = M.coyote;
    else this.airTime += dt;
    const push = Math.hypot(mx, mz);

    // ---- Walls ----
    this.wall = wasGrounded ? null : this.findWall(mx, mz);
    if (this.wall) {
      this.wallCoyote = M.wallCoyote;
      this.touched = this.wall;
    }

    // ---- Dash ----
    if (this.dashBuffer > 0 && this.canDash && this.dashRest <= 0 && !this.dashing) {
      const dx = push > 0.1 ? mx / push : Math.sin(this.yaw), dz = push > 0.1 ? mz / push : Math.cos(this.yaw);
      const wall = this.wall;
      if (!wall || dx * wall.nx + dz * wall.nz > -0.4) {
        this.dashKeep = Math.max(M.dashExit, Math.min(this.speed, 24));
        this.dashing = M.dashTime; this.dashRest = M.dashRest; this.dashBuffer = 0;
        this.canDash = wasGrounded;
        this.dashX = dx; this.dashZ = dz;
        this.yaw = Math.atan2(dx, dz);
        this.slamming = this.wallRunning = this.jumping = false;
        if (this.sliding) this.endSlide();
        this.emit("dash");
      }
    }

    // ---- Slide on the ground, slam in the air ----
    if (input.slidePressed) {
      if (wasGrounded) this.slideBuffer = M.buffer;
      else if (this.dropBelow() < 1.3 && this.vy < 4) this.slideBuffer = 0.3;
      else if (!this.slamming) {
        this.slamming = true;
        this.dashing = 0; this.wallRunning = false; this.jumping = false;
        this.vy = -M.slam;
        this.vx *= 0.75; this.vz *= 0.75;
        this.emit("slam");
      }
    }
    if (wasGrounded && !this.sliding && this.slideBuffer > 0 && (this.speed > 3 || push > 0.1)) this.startSlide(mx, mz, 0);

    // ---- Jump ----
    let jumped = false;
    if (this.jumpBuffer > 0) {
      if (wasGrounded || this.coyote > 0) jumped = this.jumpOff(mx, mz);
      else if (this.wall || this.wallCoyote > 0) jumped = this.kickOff(this.wall || this.touched, mx, mz);
    }

    // ---- Speed along the ground ----
    this.wallSliding = false;
    if (this.dashing > 0) {
      this.dashing -= dt;
      this.vx = this.dashX * M.dash; this.vz = this.dashZ * M.dash;
      if (!jumped) this.vy = wasGrounded ? -1 : 0;
      if (this.dashing <= 0) {
        this.dashing = 0;
        this.vx = this.dashX * this.dashKeep; this.vz = this.dashZ * this.dashKeep;
      }
    } else if (this.grounded && this.sliding) this.slideStep(dt, input, mx, mz);
    else if (this.grounded) this.steer(dt, mx, mz, M.run, M.accel, M.brake, M.turn, M.overDrag);
    else {
      const w = this.wall;
      if (this.lock > 0 && this.kicked) {
        // Just kicked off a wall: ignore steering back into it for a moment
        const into = mx * this.kicked.nx + mz * this.kicked.nz;
        if (into < 0) { mx -= this.kicked.nx * into; mz -= this.kicked.nz * into; }
      }
      const canRun = w && !this.slamming && this.vy < 9 && w.o !== this.kickedFrom;
      const tx = w ? w.nz : 0, tz = w ? -w.nx : 0, along = this.vx * tx + this.vz * tz, dir = Math.sign(along) || 1;
      const inputAlong = (mx * tx + mz * tz) * dir, inputOut = w ? mx * w.nx + mz * w.nz : 0;
      const sameFace = w && this.wallRunWall === w.o;
      if (canRun && Math.abs(along) > M.wallRunMin && inputAlong > 0.35 && inputOut < 0.4 && (!sameFace || this.wallRunTime < M.wallRunTime)) {
        if (!sameFace) this.wallRunTime = 0;
        if (!this.wallRunning) {
          if (!sameFace) this.vy = Math.max(this.vy, M.wallRunLift);
          this.emit("wallrun");
        }
        this.wallRunning = true; this.wallRunWall = w.o; this.wallRunTime += dt;
        const speed = Math.max(Math.abs(along), Math.min(M.wallRunSpeed, Math.abs(along) + 30 * dt));
        this.vx = tx * dir * speed - w.nx * 0.5; this.vz = tz * dir * speed - w.nz * 0.5;
        this.yaw = Math.atan2(tx * dir, tz * dir);
      } else {
        this.wallRunning = false;
        this.steer(dt, mx, mz, M.run, M.airAccel, M.airBrake, M.airTurn, M.airDrag);
        this.wallSliding = !!w && this.vy < 0 && !this.slamming && -inputOut > 0.3;
      }
    }
    const speed = this.speed;
    if (speed > M.maxSpeed) { this.vx *= M.maxSpeed / speed; this.vz *= M.maxSpeed / speed; }

    // ---- Gravity ----
    if (this.grounded) this.vy = -1;
    else if (this.dashing <= 0) {
      let g = this.vy > 0 ? M.riseGravity : M.fallGravity;
      if (this.wallRunning) g = M.wallRunGravity;
      else if (this.vy > 0 && this.jumping && !input.jump && !this.fullJump) g = M.cutGravity;
      else if (Math.abs(this.vy) < 2.2 && input.jump) g *= M.hang;
      if (this.vy <= 0) this.jumping = this.fullJump = false;
      if (this.slamming) this.vy = -M.slam;
      else if (this.wallSliding) this.vy = this.vy < -M.wallSlide ? Math.min(-M.wallSlide, this.vy + 90 * dt) : Math.max(-M.wallSlide, this.vy - 22 * dt);
      else this.vy = Math.max(-M.maxFall, this.vy - g * dt);
    }

    // ---- Move ----
    this.landed = null;
    this.hitvx = this.hitvz = 0;
    const falling = this.vy;
    const dx = this.vx * dt, dy = this.vy * dt, dz = this.vz * dt;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.25));
    for (let i = 0; i < n; i++) {
      this.moveAcross("x", dx / n);
      this.moveAcross("z", dz / n);
      this.moveUp(dy / n);
      if (this.landed) this.vy = Math.max(this.vy, -1);
    }
    if (!this.landed && wasGrounded && this.grounded && this.vy <= 0 && this.slopeVy < 6) this.settle();

    // ---- Work out where that left us ----
    if (this.landed) this.touchDown(this.landed, wasGrounded ? 0 : -falling, input);
    else {
      if (wasGrounded && this.grounded) {
        // Ran off an edge: keep the lift from running up a slope
        this.vy = Math.max(this.slopeVy, -8);
        this.vx += this.carryX; this.vz += this.carryZ;
        this.airTime = 0;
      }
      this.grounded = false; this.ground = null;
      if (this.sliding) this.endSlide();
      if (this.height < M.tall && this.fits(this.x, this.y, this.z, M.tall)) this.height = M.tall;
      if (!this.wallRunning || this.vy < 1) this.tryClimb(mx, mz);
    }
    if (!this.wallRunning && !this.wallSliding && this.dashing <= 0 && !this.climb) {
      if (this.speed > 1.5 && (push > 0.1 || this.sliding)) this.yaw += angleDiff(this.yaw, Math.atan2(this.vx, this.vz)) * (1 - Math.exp(-18 * dt));
    } else if (this.wallSliding) this.yaw = Math.atan2(-this.wall.nx, -this.wall.nz);
    if (this.y < KILL_Y) this.die();
  }

  dropBelow() {
    const hit = this.world.cast([this.x, this.y + 0.1, this.z], [0, -1, 0], 30);
    return hit ? hit.t - 0.1 : 30;
  }

  touchDown(o, impact, input) {
    const first = !this.grounded, slammed = this.slamming;
    this.grounded = true; this.ground = o;
    this.slopeVy = o.normal ? -(o.normal[0] * this.vx + o.normal[2] * this.vz) / o.normal[1] : 0;
    this.canDash = true;
    if (first) {
      this.airTime = 0;
      this.wallRunning = this.wallSliding = this.slamming = this.jumping = this.fullJump = false;
      this.lastWall = this.wallRunWall = this.kicked = this.kickedFrom = null;
      this.sameWall = 0;
      this.wallCoyote = 0;
    }
    if (o.t === "bounce") {
      if (this.sliding) this.endSlide();
      this.vy = (o.def.power || 22) * (slammed ? 1.12 : 1);
      this.leaveGround();
      this.fullJump = true;
      o.hit = this.world.time;
      this.emit("bounce");
      return;
    }
    if (first) {
      if (impact > 3) this.emit(slammed ? "slamland" : "land", { impact });
      if (slammed) this.slamWindow = MOVE.slamWindow;
      if (o.normal && impact > 0) {
        // Falling onto a slope turns some of the fall into speed downhill
        const k = impact * 0.35;
        if (slammed || input.slide) { this.vx += o.normal[0] * k; this.vz += o.normal[2] * k; }
      }
      const push = Math.hypot(input.x, input.z);
      if ((slammed || input.slide || this.slideBuffer > 0) && (push > 0.1 || this.speed > 6) && this.jumpBuffer <= 0) this.startSlide(input.x, input.z, slammed ? 3 : 0);
    }
    if (o.t === "crumble" && !o.timer) { o.timer = 0.001; this.emit("crack"); }
    if (o.t === "boost") {
      const [dx, dz] = DIRS[o.r], along = this.vx * dx + this.vz * dz;
      if (along < 25) {
        if (this.boosted !== o || this.world.time - this.boostAt > 0.5) this.emit("boost");
        this.vx += dx * (25 - along) * 0.35; this.vz += dz * (25 - along) * 0.35;
      }
      this.boosted = o; this.boostAt = this.world.time;
    }
  }

  startSlide(mx, mz, bonus) {
    const speed = this.speed, push = Math.hypot(mx, mz);
    let dx = Math.sin(this.yaw), dz = Math.cos(this.yaw);
    // At low speed go where you are pointing; at high speed keep your line
    if (push > 0.1 && speed < 8) { dx = mx / push; dz = mz / push; }
    else if (speed > 3) { dx = this.vx / speed; dz = this.vz / speed; }
    const boosted = this.slideRest > 0 ? speed : Math.max(speed, Math.min(speed + MOVE.slideBoost, MOVE.slideTop));
    const next = Math.max(boosted + bonus, 7);
    this.vx = dx * next; this.vz = dz * next;
    this.sliding = true; this.slideTime = 0; this.slideBuffer = 0;
    this.height = MOVE.low;
    this.emit("slide");
  }
  endSlide() {
    this.sliding = false;
    this.slideRest = MOVE.slideRest;
  }
  slideStep(dt, input, mx, mz) {
    const M = MOVE, n = this.ground?.normal;
    this.slideTime += dt;
    let speed = this.speed || 0.001;
    if (n) {
      this.vx += n[0] * n[1] * M.slope * dt; this.vz += n[2] * n[1] * M.slope * dt;
    }
    const downhill = n && n[0] * this.vx + n[2] * this.vz > 0;
    speed = this.speed || 0.001;
    const drag = downhill ? 1.5 : M.slideDrag;
    const from = Math.atan2(this.vx, this.vz);
    const off = Math.hypot(mx, mz) > 0.1 ? angleDiff(from, Math.atan2(mx, mz)) : 0;
    const to = Math.abs(off) < 2.4 ? from + clamp(off, -M.slideTurn * dt, M.slideTurn * dt) : from;
    let next = Math.max(0, speed - drag * dt * (Math.abs(off) > 2.4 ? 4 : 1));
    const stuck = !this.fits(this.x, this.y + 0.01, this.z, M.tall);
    if (stuck) next = Math.max(next, 5.5);
    this.vx = Math.sin(to) * next; this.vz = Math.cos(to) * next;
    if (!stuck && this.slideTime > 0.16 && (!input.slide || next < M.slideStop)) {
      this.endSlide();
      this.height = M.tall;
    }
  }

  jumpOff(mx, mz) {
    if (this.height < MOVE.tall && !this.fits(this.x, this.y + 0.02, this.z, MOVE.tall)) return false;
    let up = MOVE.jump, kind = "jump";
    if (this.slamWindow > 0) { up = MOVE.slamJump; kind = "slamjump"; this.fullJump = true; }
    else if (this.sliding || this.slideRest > MOVE.slideRest - 0.1) {
      up = MOVE.slideJump; kind = "slidejump";
      const s = this.speed || 1, k = Math.max(s, Math.min(s + 1.2, MOVE.slideTop)) / s;
      this.vx *= k; this.vz *= k;
    } else if (this.dashing > 0) {
      kind = "dashjump";
      this.vx = this.dashX * 19; this.vz = this.dashZ * 19;
    }
    if (this.sliding) this.endSlide();
    this.dashing = 0;
    this.height = MOVE.tall;
    this.vy = up + Math.max(0, this.slopeVy) * 0.5 + Math.max(0, this.carryY);
    this.vx += this.carryX; this.vz += this.carryZ;
    this.leaveGround();
    this.emit(kind);
    return true;
  }
  leaveGround() {
    this.grounded = false; this.ground = null; this.slopeVy = 0;
    this.coyote = this.jumpBuffer = this.slamWindow = 0;
    this.jumping = true; this.airTime = 0;
    this.slamming = false;
  }
  kickOff(wall, mx, mz) {
    const M = MOVE, { nx, nz, o } = wall;
    // Climbing one wall by kicking it again and again gets weaker each time
    this.sameWall = this.lastWall === o ? this.sameWall + 1 : 0;
    this.lastWall = o;
    const up = M.wallJumpUp * Math.max(0.35, 1 - this.sameWall * 0.28);
    const tx = nz, tz = -nx, running = this.wallRunning;
    let along = this.vx * tx + this.vz * tz;
    along += clamp((mx * tx + mz * tz) * 9 - along, -4, 4) * (running ? 0 : 1);
    if (running) along = Math.sign(along) * Math.min(Math.abs(along) + 1.5, Math.max(Math.abs(along), 15));
    const out = running ? 9 : M.wallJumpOut;
    this.vx = nx * out + tx * along; this.vz = nz * out + tz * along;
    this.vy = up;
    this.yaw = Math.atan2(this.vx, this.vz);
    this.lock = M.wallLock; this.kicked = wall;
    this.kickedFrom = running ? o : null;
    if (this.kickedFrom !== o) this.wallRunWall = null;
    this.wallCoyote = this.dashing = 0;
    this.wall = null; this.wallRunning = false;
    this.leaveGround();
    this.emit("walljump", { nx, nz });
    return true;
  }
  die() {
    if (this.dead) return;
    this.dead = true;
    this.emit("die");
  }
}

// One run at a level: the world, the player, and what has been collected
class Run {
  constructor(level) {
    this.world = new World(level);
    this.player = new Player(this.world);
    this.restart();
  }
  restart() {
    this.world.reset(true);
    this.at = this.world.spawn;
    this.time = 0; this.deaths = 0; this.shards = 0; this.moving = false; this.done = false;
    this.player.events.length = 0;
    this.player.respawn(this.at);
  }
  retry() {
    this.deaths++;
    this.world.reset(false);
    this.player.respawn(this.at);
  }
  step(dt, input) {
    const { world, player: p } = this;
    if (this.done) { input = { x: 0, z: 0 }; }
    world.step(dt);
    if (!this.moving && (input.x || input.z || input.jumpPressed || input.slidePressed || input.dashPressed)) this.moving = true;
    if (this.moving && !this.done) this.time += dt;
    p.step(dt, input);
    if (p.dead || this.done) return;
    const cy = p.y + p.height / 2;
    const near = (o, r) => { const x = o.x - p.x, y = o.y - cy, z = o.z - p.z; return x * x + y * y + z * z < r * r; };
    for (const o of world.shards) if (!o.off && near(o, 1.5)) { o.off = true; this.shards++; p.emit("shard", { o }); }
    for (const o of world.crystals) if (!o.off && !p.canDash && near(o, 1.7)) { o.off = true; o.timer = 2.5; p.canDash = true; p.dashRest = 0; p.emit("crystal", { o }); }
    for (const o of world.checks) if (!o.off && Math.hypot(o.x - p.x, o.z - p.z) < 2.6 && p.y > o.y0 - 0.5 && p.y < o.y0 + 3.5) {
      o.off = true; this.at = o; p.emit("check", { o });
    }
    for (const o of world.goals) if (Math.hypot(o.x - p.x, o.z - p.z) < 2.4 && p.y > o.y0 - 0.5 && p.y < o.y0 + 5) {
      this.done = true; p.emit("goal", { o });
      return;
    }
    const w = MOVE.halfWidth - 0.12;
    for (const o of world.spikes) {
      if (p.x + w > o.x0 && p.x - w < o.x1 && p.z + w > o.z0 && p.z - w < o.z1 && p.y < o.y1 - 0.12 && p.y + p.height > o.y0 + 0.08) return p.die();
    }
  }
}
