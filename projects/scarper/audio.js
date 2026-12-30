// Every sound is made on the fly; there are no audio files.
const Sound = {
  on: true, volume: 0.7, ctx: null,
  start() {
    if (this.ctx) { if (this.ctx.state !== "running") this.ctx.resume(); return; }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const c = (this.ctx = new Ctx());
    this.out = c.createGain();
    const squash = c.createDynamicsCompressor();
    this.out.connect(squash).connect(c.destination);
    const n = c.sampleRate * 2, buffer = c.createBuffer(1, n, c.sampleRate), d = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buffer;
    this.wind = this.loop(500, 0.6);
    this.scrape = this.loop(1500, 1.4);
    this.level();
  },
  level() { if (this.ctx) this.out.gain.value = this.on ? this.volume * 0.7 : 0; },
  loop(freq, q) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; s.loop = true;
    f.type = "bandpass"; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0;
    s.connect(f).connect(g).connect(this.out);
    s.start();
    return { f, g };
  },
  // Called every frame with how fast you're going and whether you're scraping
  air(speed, scraping) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, k = clamp((speed - 9) / 22, 0, 1);
    this.wind.g.gain.setTargetAtTime(k * 0.3, t, 0.12);
    this.wind.f.frequency.setTargetAtTime(350 + k * 900, t, 0.12);
    this.scrape.g.gain.setTargetAtTime(scraping ? 0.1 + clamp(speed / 30, 0, 1) * 0.16 : 0, t, 0.04);
    this.scrape.f.frequency.setTargetAtTime(700 + speed * 60, t, 0.05);
  },
  tone(from, to, time, vol, type = "sine", delay = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + time);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + time);
    o.connect(g).connect(this.out);
    o.start(t); o.stop(t + time + 0.02);
  },
  puff(freq, to, time, vol, q = 0.8) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise;
    f.type = "bandpass"; f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(to, t + time);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + time);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random()); s.stop(t + time);
  },
  chain: 0, chainAt: 0,
  play(k, e = {}) {
    if (!this.ctx || !this.on) return;
    const now = this.ctx.currentTime;
    switch (k) {
      case "step": this.puff(260 + Math.random() * 120, 120, 0.06, 0.16); break;
      case "jump": this.tone(260, 520, 0.14, 0.16, "triangle"); break;
      case "slidejump": this.tone(240, 660, 0.2, 0.18, "triangle"); this.puff(900, 2200, 0.2, 0.14); break;
      case "dashjump": this.tone(300, 800, 0.2, 0.18, "triangle"); break;
      case "slamjump": this.tone(180, 760, 0.32, 0.24, "triangle"); this.puff(300, 2400, 0.3, 0.2); break;
      case "walljump": this.tone(330, 620, 0.13, 0.17, "triangle"); this.puff(500, 200, 0.09, 0.4); break;
      case "land": this.puff(220, 80, 0.12, clamp((e.impact || 8) / 34, 0.15, 0.9)); break;
      case "slam": this.puff(1800, 300, 0.22, 0.22); break;
      case "slamland": this.puff(200, 50, 0.34, 1.3); this.tone(120, 40, 0.3, 0.45); break;
      case "dash": this.puff(700, 3400, 0.2, 0.42, 1.2); this.tone(520, 210, 0.16, 0.08, "sawtooth"); break;
      case "climb": this.puff(420, 700, 0.1, 0.22); break;
      case "bounce": this.tone(170, 680, 0.3, 0.32, "triangle"); this.tone(340, 1360, 0.22, 0.09); break;
      case "boost": this.puff(400, 3000, 0.4, 0.3); this.tone(150, 500, 0.35, 0.12, "sawtooth"); break;
      case "crack": this.puff(900, 300, 0.16, 0.3, 3); break;
      case "crystal": this.tone(660, 1320, 0.22, 0.16); this.tone(990, 1980, 0.3, 0.08, "sine", 0.05); break;
      case "shard": {
        this.chain = now - this.chainAt < 1.6 ? Math.min(this.chain + 1, 9) : 0;
        this.chainAt = now;
        const f = 660 * 2 ** ([0, 2, 4, 7, 9, 12, 14, 16, 19, 21][this.chain] / 12);
        this.tone(f, f, 0.22, 0.14); this.tone(f * 2, f * 2, 0.3, 0.05, "sine", 0.03);
        break;
      }
      case "check": [523, 659, 784].forEach((f, i) => this.tone(f, f, 0.3, 0.13, "triangle", i * 0.08)); break;
      case "goal": [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, f, 0.7, 0.15, "triangle", i * 0.09)); break;
      case "die": this.tone(420, 90, 0.32, 0.2, "triangle"); this.puff(600, 120, 0.25, 0.3); break;
    }
  },
};
