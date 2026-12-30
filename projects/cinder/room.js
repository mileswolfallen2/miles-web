// Turns a room drawn in text (see levels.js) into something the player can
// bump into. Nothing here knows about drawing.

const TILE = 8;

class Room {
  constructor(def) {
    this.def = def;
    this.exit = def.exit || null; // "right", "up" or null (ends at a campfire)
    this.w = def.map[0].length;
    this.h = def.map.length;
    this.solid = new Uint8Array(this.w * this.h);
    this.plank = new Uint8Array(this.w * this.h);
    this.spikes = [];
    this.springs = [];
    this.crystals = [];
    this.berries = [];
    this.crumbles = [];
    this.flames = []; // blocks of ember stone and ice: { ice, tiles }
    this.flameAt = new Int16Array(this.w * this.h).fill(-1); // which block each tile belongs to
    this.goal = null;
    this.spawn = { x: 16, y: 16 };

    def.map.forEach((row, ty) => {
      for (let tx = 0; tx < this.w; tx++) {
        const c = row[tx], x = tx * TILE, y = ty * TILE, i = ty * this.w + tx;
        if (c === "#") this.solid[i] = 1;
        else if (c === "=") this.plank[i] = 1;
        // Spikes only hurt in the 3 pixels nearest to what they grow from
        else if (c === "^") this.spikes.push({ x, y: y + 5, w: 8, h: 3, tx, ty, dir: c });
        else if (c === "v") this.spikes.push({ x, y, w: 8, h: 3, tx, ty, dir: c });
        else if (c === "<") this.spikes.push({ x: x + 5, y, w: 3, h: 8, tx, ty, dir: c });
        else if (c === ">") this.spikes.push({ x, y, w: 3, h: 8, tx, ty, dir: c });
        else if (c === "S") this.springs.push({ x, y: y + 3, w: 8, h: 5 });
        else if (c === "C") this.crystals.push({ x: x - 1, y: y - 1, w: 10, h: 10 });
        else if (c === "B") this.berries.push({ x: x - 2, y: y - 2, w: 12, h: 12 });
        else if (c === "F") this.goal = { x: x - 2, y: y - 6, w: 12, h: 14 };
        else if (c === "P") this.spawn = { x, y: y + TILE - PLAYER_H };
        else if (c === "X") {
          const last = this.crumbles[this.crumbles.length - 1];
          if (last && last.y === y && last.x + last.w === x) last.w += TILE;
          else this.crumbles.push({ x, y, w: TILE, h: TILE });
        }
      }
    });

    this.findFlames(def.map);

    this.movers = (def.movers || []).map((m) => ({
      x: m.x * TILE, y: m.y * TILE, w: m.w * TILE, h: (m.h || 1) * TILE,
      dx: (m.dx || 0) * TILE, dy: (m.dy || 0) * TILE, period: Math.round(m.period * 60),
    }));
  }

  // Touching tiles of the same kind (E or I) act as one block
  findFlames(map) {
    for (let i = 0; i < this.flameAt.length; i++) {
      const kind = map[(i / this.w) | 0][i % this.w];
      if ((kind !== "E" && kind !== "I") || this.flameAt[i] >= 0) continue;
      const id = this.flames.length, tiles = [], queue = [i];
      this.flameAt[i] = id;
      while (queue.length) {
        const at = queue.pop(), tx = at % this.w, ty = (at / this.w) | 0;
        tiles.push({ x: tx * TILE, y: ty * TILE, w: TILE, h: TILE });
        for (const [nx, ny] of [[tx + 1, ty], [tx - 1, ty], [tx, ty + 1], [tx, ty - 1]]) {
          const n = ny * this.w + nx;
          if (nx < 0 || ny < 0 || nx >= this.w || ny >= this.h || map[ny][nx] !== kind || this.flameAt[n] >= 0) continue;
          this.flameAt[n] = id;
          queue.push(n);
        }
      }
      this.flames.push({ ice: kind === "I", tiles });
    }
  }

  // Outside the room, the edge tiles carry on forever. The way back is shut.
  tileSolid(tx, ty) {
    if (tx < 0) return true;
    if (tx >= this.w) {
      if (this.exit !== "right") return true;
      tx = this.w - 1;
    }
    ty = ty < 0 ? 0 : ty >= this.h ? this.h - 1 : ty;
    return this.solid[ty * this.w + tx] === 1;
  }

  tilesHit(x, y, w, h) {
    const x0 = Math.floor(x / TILE), x1 = Math.floor((x + w - 1) / TILE);
    const y0 = Math.floor(y / TILE), y1 = Math.floor((y + h - 1) / TILE);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (this.tileSolid(tx, ty)) return true;
    return false;
  }

  // Where a moving platform is at a given step
  moverAt(m, t) {
    const k = 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / m.period);
    return { x: Math.round(m.x + m.dx * k), y: Math.round(m.y + m.dy * k) };
  }
}

const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
