// The car: four springy wheels, tyres that slide when pushed too hard, and a
// body that bumps into walls. It always moves in tiny equal steps, so the same
// driving gives the same time on every computer.

// ---- Settings (tweak these to change how the car feels) ----
const STEP = 1 / 240;
const GRAVITY = 20;
const ENGINE = 19;           // push at low speed
const ENGINE_POWER = 640;    // limits the push at high speed
const AIR_DRAG = 0.0042;     // sets the top speed
const BRAKES = 34;
const REVERSE_SPEED = 12;
const BOOST = 42;
const GRIP = 1.75;
const GRASS_GRIP = 0.8;
const DOWNFORCE = 0.004;     // sticks the car down at speed, handy in loops
const SPRING = 150;
const DAMPING = 9;

const WHEELS = [
  { x: -0.82, z: -1.32, front: true },
  { x: 0.82, z: -1.32, front: true },
  { x: -0.82, z: 1.32, front: false },
  { x: 0.82, z: 1.32, front: false },
];
const WHEEL_RADIUS = 0.36;
const MOUNT_HEIGHT = 0.1;
const REACH = WHEEL_RADIUS + 0.3;
const BUMPERS = [
  [-0.6, 0.14, -1.6], [0.6, 0.14, -1.6],
  [-0.6, 0.14, 0], [0.6, 0.14, 0],
  [-0.6, 0.14, 1.6], [0.6, 0.14, 1.6],
  [0, 0.55, 0.4],
];
const BUMPER_RADIUS = 0.36;
const TURN_WEIGHT = [1.7, 2, 1.1]; // how hard the car is to pitch, turn, roll

// ---- Rotations are quaternions: [x, y, z, w] ----
function quatMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
function quatNorm(q) {
  const size = Math.hypot(...q) || 1;
  return q.map((n) => n / size);
}
function quatMix(a, b, t) {
  const sign = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  return quatNorm(a.map((n, i) => mix(n, b[i] * sign, t)));
}
// The car's own right, up and back directions
function quatAxes([x, y, z, w]) {
  return {
    right: [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)],
    up: [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)],
    back: [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)],
  };
}
function quatFromAxes(right, up, back) {
  const [a, d, g] = right;
  const [b, e, h] = up;
  const [c, f, i] = back;
  const trace = a + e + i;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    return quatNorm([(h - f) / s, (c - g) / s, (d - b) / s, s / 4]);
  }
  if (a > e && a > i) {
    const s = Math.sqrt(1 + a - e - i) * 2;
    return quatNorm([s / 4, (b + d) / s, (c + g) / s, (h - f) / s]);
  }
  if (e > i) {
    const s = Math.sqrt(1 + e - a - i) * 2;
    return quatNorm([(b + d) / s, s / 4, (f + h) / s, (c - g) / s]);
  }
  const s = Math.sqrt(1 + i - a - e) * 2;
  return quatNorm([(c + g) / s, (f + h) / s, s / 4, (d - b) / s]);
}

class Car {
  constructor(collider) {
    this.collider = collider;
    this.p = [0, 0, 0];
    this.q = [0, 0, 0, 1];
    this.v = [0, 0, 0];
    this.spin = [0, 0, 0];
    this.clear();
  }

  clear() {
    this.steer = 0;          // -1 is full left, 1 is full right
    this.wheelAngle = 0;
    this.wheels = WHEELS.map(() => ({ drop: 0.26, touching: false, sliding: 0, point: null }));
    this.roll = 0;
    this.airTime = 0;
    this.grounded = 4;
    this.onGrass = false;
    this.boosting = false;
    this.bump = 0;           // how hard the last hit was, for sound and sparks
    this.axes = quatAxes(this.q);
  }

  // Put the car on the road at a sample, already moving at `speed`.
  place(sample, speed = 0) {
    this.p = addScaled(sample.p, sample.up, 0.53);
    this.q = quatFromAxes(sample.right, sample.up, mul(sample.forward, -1));
    this.v = mul(sample.forward, speed);
    this.spin = [0, 0, 0];
    this.clear();
  }

  get speed() {
    return len(this.v);
  }

  // input: { gas, brake, steer, slide } where steer goes from -1 to 1
  step(input) {
    const dt = STEP;
    const { right, up, back } = this.axes;
    const forward = mul(back, -1);
    const speed = len(this.v);
    const ahead = dot(this.v, forward);

    // Turn the wheels smoothly, and less at high speed.
    const change = input.steer - this.steer;
    const rate = (Math.sign(input.steer) === Math.sign(change) && input.steer ? 5.5 : 9) * dt;
    this.steer += clamp(change, -rate, rate);
    const most = clamp((2.64 * 1.3 * GRIP * GRAVITY) / Math.max(speed * speed, 1), 0.035, 0.5);
    this.wheelAngle = this.steer * most;

    let force = [0, -GRAVITY, 0];
    let torque = [0, 0, 0];
    let grounded = 0;
    this.onGrass = false;
    this.boosting = false;

    WHEELS.forEach((spec, i) => {
      const wheel = this.wheels[i];
      const arm = add(add(mul(right, spec.x), mul(up, MOUNT_HEIGHT)), mul(back, spec.z));
      const hit = this.collider.ray(add(this.p, arm), mul(up, -1), REACH);
      wheel.touching = !!hit;
      wheel.sliding = 0;
      if (!hit) {
        wheel.drop = mix(wheel.drop, REACH - WHEEL_RADIUS, 0.05);
        return;
      }
      grounded++;
      wheel.drop = Math.max(0, hit.distance - WHEEL_RADIUS);
      const n = hit.normal;
      const contact = addScaled(arm, up, -hit.distance);
      const v = add(this.v, cross(this.spin, contact));

      // Spring
      const squash = REACH - hit.distance;
      const stop = Math.max(0, squash - 0.26) * 900;
      const load = clamp(SPRING * squash + stop - DAMPING * dot(v, n), 0, 160);
      force = add(force, mul(n, load));
      torque = add(torque, cross(contact, mul(n, load)));

      // Tyre
      const angle = spec.front ? this.wheelAngle : 0;
      const aim = add(mul(forward, Math.cos(angle)), mul(right, Math.sin(angle)));
      const roll = norm(addScaled(aim, n, -dot(aim, n)));
      const side = cross(roll, n);
      let grip = (hit.grass ? GRASS_GRIP : GRIP) * load;
      if (input.slide && !spec.front) grip *= 0.42;
      const slip = dot(v, side);
      const wanted = -slip * 0.09 / dt;
      const sideways = clamp(wanted, -grip, grip);
      if (Math.abs(slip) > 2.2 && grip > 0) wheel.sliding = Math.abs(slip);

      let push = 0;
      const rolling = dot(v, roll);
      if (input.gas) push += Math.min(ENGINE, ENGINE_POWER / Math.max(speed, 1)) / 4;
      if (input.brake) {
        if (rolling > 0.5) push -= BRAKES / 4;
        else if (rolling > -REVERSE_SPEED) push -= ENGINE / 6;
      }
      if (input.slide) push -= clamp(rolling, -1, 1) * 1.5;
      if (!input.gas && !input.brake) push -= clamp(rolling, -1, 1) * 0.5;
      if (hit.grass) {
        this.onGrass = true;
        push -= rolling * 0.16;
      }
      if (hit.boost) {
        this.boosting = true;
        push += BOOST / 4;
      }
      const tyre = add(mul(side, sideways), mul(roll, push));
      force = add(force, tyre);
      // Push nearer the middle of the car than the road, so it doesn't tip.
      const lever = addScaled(contact, n, -dot(contact, n) * 0.8);
      torque = add(torque, cross(lever, tyre));
      wheel.point = add(this.p, contact);
      wheel.normal = n;
    });

    this.grounded = grounded;
    this.airTime = grounded ? 0 : this.airTime + dt;
    force = addScaled(force, this.v, -AIR_DRAG * speed);
    if (grounded) force = addScaled(force, up, -DOWNFORCE * speed * speed);

    if (this.airTime > 0.08) {
      // In the air: ease back towards wheels-down, with a little steering.
      torque = addScaled(torque, cross(up, [0, 1, 0]), 9);
      torque = addScaled(torque, up, -this.steer * 2);
      torque = addScaled(torque, right, ((input.brake ? 1 : 0) - (input.gas ? 0.15 : 0)) * 1.2);
      this.spin = mul(this.spin, 1 - 2.2 * dt);
    } else {
      this.spin = mul(this.spin, 1 - 0.8 * dt);
    }

    this.v = addScaled(this.v, force, dt);
    this.spin = addScaled(this.spin, this.turnBy(torque), dt);
    this.p = addScaled(this.p, this.v, dt);
    this.rotate(dt);
    this.roll += (ahead * dt) / WHEEL_RADIUS;
    this.bump *= 0.96;
    this.collide();
  }

  // How a twist changes the spin, given the car's weight
  turnBy(torque) {
    const { right, up, back } = this.axes;
    return add(
      add(
        mul(right, dot(torque, right) / TURN_WEIGHT[0]),
        mul(up, dot(torque, up) / TURN_WEIGHT[1]),
      ),
      mul(back, dot(torque, back) / TURN_WEIGHT[2]),
    );
  }

  rotate(dt) {
    const [x, y, z] = this.spin;
    const change = quatMul([x, y, z, 0], this.q);
    this.q = quatNorm(this.q.map((n, i) => n + change[i] * 0.5 * dt));
    this.axes = quatAxes(this.q);
  }

  collide() {
    for (const [x, y, z] of BUMPERS) {
      const { right, up, back } = this.axes;
      const arm = add(add(mul(right, x), mul(up, y)), mul(back, z));
      for (const hit of this.collider.touch(add(this.p, arm), BUMPER_RADIUS)) {
        const n = hit.normal;
        this.p = addScaled(this.p, n, hit.depth * 0.5);
        const reach = addScaled(arm, n, -BUMPER_RADIUS);
        const v = add(this.v, cross(this.spin, reach));
        const into = dot(v, n);
        if (into >= 0) continue;
        const twist = cross(reach, n);
        const kick = (-into * 1.15) / (1 + dot(this.turnBy(twist), twist));
        this.v = addScaled(this.v, n, kick);
        this.spin = addScaled(this.spin, this.turnBy(twist), kick);
        // Scrape along the surface
        const along = addScaled(v, n, -into);
        const slide = len(along);
        const rub = Math.min(slide * 0.3, kick * (hit.grass ? 0.5 : 0.12));
        if (slide > 0.01) this.v = addScaled(this.v, along, -rub / slide);
        if (-into > 1.5) {
          this.bump = Math.max(this.bump, -into);
          this.bumpPoint = add(this.p, reach);
        }
      }
    }
  }
}

// ---- One go at a track: the car, the clock and the checkpoints ----
class Run {
  constructor(layout, collider = new Collider(layout)) {
    this.layout = layout;
    this.gates = layout.gates.filter((gate) => gate.type !== "start");
    this.car = new Car(collider);
    this.time = 0;
    this.started = false;
    this.finished = false;
    this.next = 0;           // which gate comes next
    this.splits = [];
    this.back = { sample: layout.samples[4], speed: 0 };
    this.car.place(this.back.sample);
  }

  step(input) {
    if (!this.started && (input.gas || input.brake)) this.started = true;
    const before = this.car.p;
    this.car.step(input);
    if (!this.started || this.finished) return null;
    this.time += STEP;

    const gate = this.gates[this.next];
    const sample = this.layout.samples[gate.sample];
    const was = dot(sub(before, sample.p), sample.forward);
    const now = dot(sub(this.car.p, sample.p), sample.forward);
    if (was >= 0 || now < 0) return null;
    const off = sub(this.car.p, sample.p);
    const height = dot(off, sample.up);
    if (Math.abs(dot(off, sample.right)) > HALF_ROAD + 1 || height < -1 || height > 14) return null;

    // Work out exactly when we crossed, in between two steps.
    const exact = this.time - STEP * (now / (now - was));
    this.splits.push(exact);
    this.next++;
    this.back = { sample, speed: clamp(dot(this.car.v, sample.forward), 30, 45) };
    if (gate.type === "finish") {
      this.finished = true;
      this.time = exact;
    }
    return gate.type;
  }

  // Jump back to the last checkpoint. The clock keeps going.
  retry() {
    this.car.place(this.back.sample, this.back.speed);
  }
}

// ---- The computer driver, used behind the menu and to test tracks ----
class Bot {
  constructor(run, skill = 0.85) {
    this.run = run;
    this.skill = skill;
    this.at = 4;
  }

  input() {
    const { samples } = this.run.layout;
    const car = this.run.car;
    const distance = (i) => len(sub(samples[i].p, car.p));
    if (this.at > samples.length - 1) this.at = 4;
    for (let i = this.at; i < Math.min(samples.length, this.at + 30); i++) {
      if (distance(i) <= distance(this.at)) this.at = i;
    }

    const here = samples[this.at].s;
    const speed = car.speed;
    let limit = 999;
    let target = null;
    const look = 5 + speed * 0.28;
    for (let i = this.at; i < samples.length - 1; i++) {
      const sample = samples[i];
      const away = sample.s - here;
      if (!target && away >= look) target = sample;
      if (away > 90) break;
      const next = samples[i + 1];
      const bend = Math.abs(dot(sub(next.forward, sample.forward), sample.right)) / Math.max(0.1, next.s - sample.s);
      let safe = Math.min(sample.cap, 999);
      if (bend > 0.004 && !sample.bank && sample.up[1] > 0.8) {
        safe = Math.min(safe, Math.sqrt((GRIP * GRAVITY * this.skill) / bend));
      }
      limit = Math.min(limit, Math.sqrt(safe * safe + 2 * 24 * away));
    }
    target ||= samples.at(-1);
    const to = sub(addScaled(target.p, target.right, target.line), car.p);
    const angle = Math.atan2(dot(to, car.axes.right), -dot(to, car.axes.back));
    const reach = Math.max(4, len(to));
    const needed = Math.atan((2 * 2.64 * Math.sin(angle)) / reach);
    const most = clamp((2.64 * 1.3 * GRIP * GRAVITY) / Math.max(speed * speed, 1), 0.035, 0.5);
    return {
      gas: speed < limit,
      brake: speed > limit + 1.5,
      steer: clamp((needed / most) * 1.15, -1, 1),
      slide: false,
    };
  }
}
