// Engine, wind, tyres and chimes, made with the Web Audio API (no sound files).

const Sound = {
  ac: null,
  on: true,

  // Call from a click or key press: browsers block sound until then.
  wake() {
    if (!this.ac) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      const ac = (this.ac = new AudioContextClass());
      this.out = ac.createGain();
      this.out.gain.value = this.on ? 0.7 : 0;
      const squash = ac.createDynamicsCompressor();
      this.out.connect(squash);
      squash.connect(ac.destination);

      this.noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

      // Engine: two buzzy notes through a filter that opens as you go faster
      this.engine = ac.createGain();
      this.engine.gain.value = 0;
      this.engineFilter = ac.createBiquadFilter();
      this.engineFilter.type = "lowpass";
      this.engineFilter.connect(this.engine);
      this.engine.connect(this.out);
      this.notes = [["sawtooth", 1], ["square", 0.5]].map(([type, times]) => {
        const note = ac.createOscillator();
        note.type = type;
        note.connect(this.engineFilter);
        note.start();
        return { note, times };
      });
      this.wind = this.hiss("bandpass", 700, 0.6);
      this.tyres = this.hiss("bandpass", 1900, 3);
    }
    if (this.ac.state !== "running") this.ac.resume();
  },

  hiss(type, pitch, sharp) {
    const source = this.ac.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = this.ac.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = pitch;
    filter.Q.value = sharp;
    const gain = this.ac.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.out);
    source.start();
    return gain;
  },

  setOn(on) {
    this.on = on;
    if (this.ac) this.out.gain.setTargetAtTime(on ? 0.7 : 0, this.ac.currentTime, 0.03);
  },

  // Call every frame while driving.
  drive({ speed, gas, sliding, grounded, boosting }) {
    if (!this.ac) return;
    const now = this.ac.currentTime;
    // Pretend gears: the note climbs, drops, and climbs again.
    const gears = [0, 11, 21, 32, 44, 90];
    const gear = gears.findIndex((top, i) => i > 0 && speed < top);
    const into = (speed - gears[gear - 1]) / (gears[gear] - gears[gear - 1]);
    const pitch = 62 + gear * 9 + into * 62 + (grounded ? 0 : 25) + (boosting ? 30 : 0);
    for (const { note, times } of this.notes) note.frequency.setTargetAtTime(pitch * times, now, 0.04);
    this.engineFilter.frequency.setTargetAtTime(gas ? 700 + into * 900 : 380, now, 0.06);
    this.engine.gain.setTargetAtTime(gas ? 0.13 : 0.07, now, 0.05);
    this.wind.gain.setTargetAtTime(clamp((speed - 15) / 50, 0, 1) * 0.16, now, 0.1);
    this.tyres.gain.setTargetAtTime(clamp((sliding - 2) / 9, 0, 1) * 0.16, now, 0.04);
  },

  quiet() {
    if (!this.ac) return;
    for (const part of [this.engine, this.wind, this.tyres]) part.gain.setTargetAtTime(0, this.ac.currentTime, 0.08);
  },

  tone(type, pitch, after, length, volume) {
    if (!this.ac) return;
    const start = this.ac.currentTime + after;
    const note = this.ac.createOscillator();
    const gain = this.ac.createGain();
    note.type = type;
    note.frequency.value = pitch;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, start + length);
    note.connect(gain).connect(this.out);
    note.start(start);
    note.stop(start + length);
  },

  checkpoint() {
    this.tone("triangle", 784, 0, 0.25, 0.3);
    this.tone("triangle", 1175, 0.08, 0.35, 0.3);
  },
  finish(great) {
    const notes = great ? [523, 659, 784, 1047, 1319] : [523, 659, 784];
    notes.forEach((pitch, i) => this.tone("triangle", pitch, i * 0.1, 0.6, 0.3));
  },
  click() {
    this.tone("triangle", 420, 0, 0.08, 0.18);
  },
  nope() {
    this.tone("square", 150, 0, 0.14, 0.12);
  },
  crash(force) {
    if (!this.ac) return;
    const now = this.ac.currentTime;
    const source = this.ac.createBufferSource();
    source.buffer = this.noise;
    const filter = this.ac.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 500 + force * 40;
    const gain = this.ac.createGain();
    gain.gain.setValueAtTime(clamp(force / 25, 0.08, 0.7), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    source.connect(filter).connect(gain).connect(this.out);
    source.start(now, Math.random());
    source.stop(now + 0.3);
  },
};
