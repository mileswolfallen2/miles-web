// Music and sound effects, all made with the Web Audio API (no sound files).

const MUSIC_VOLUME = 0.75;
const EFFECTS_VOLUME = 0.6;

// ---- The tune ----
// 16 bars. Melody has 8 eighth-notes per bar, as MIDI note numbers (0 = rest).
const MELODY = [
  // Part A
  [74, 0, 69, 74, 0, 77, 76, 74],
  [71, 0, 74, 71, 0, 67, 69, 71],
  [74, 0, 69, 74, 0, 77, 79, 81],
  [79, 0, 77, 76, 0, 74, 0, 0],
  [77, 0, 74, 70, 0, 74, 77, 74],
  [76, 0, 72, 67, 0, 72, 76, 79],
  [77, 76, 74, 0, 69, 0, 74, 0],
  [73, 0, 76, 0, 69, 0, 0, 0],
  // Part B
  [81, 0, 0, 79, 77, 0, 76, 77],
  [79, 0, 0, 76, 72, 0, 74, 76],
  [74, 0, 0, 76, 74, 0, 71, 67],
  [69, 0, 74, 0, 77, 0, 76, 74],
  [74, 0, 0, 77, 82, 0, 81, 77],
  [79, 0, 0, 76, 79, 0, 84, 79],
  [81, 0, 79, 0, 76, 0, 73, 0],
  [76, 73, 69, 0, 0, 0, 0, 0],
];
// One chord per bar: [bass note, third, fifth]
const MINOR = [3, 7];
const MAJOR = [4, 7];
const CHORDS = [
  [50, MINOR], [43, MAJOR], [50, MINOR], [43, MAJOR],
  [46, MAJOR], [48, MAJOR], [50, MINOR], [45, MAJOR],
  [41, MAJOR], [48, MAJOR], [43, MAJOR], [50, MINOR],
  [46, MAJOR], [48, MAJOR], [45, MAJOR], [45, MAJOR],
];
const SONG_STEPS = MELODY.length * 16; // counted in sixteenth-notes

const toHz = (midi) => 440 * 2 ** ((midi - 69) / 12);

// Builds the instruments on any audio context.
function createSynth(ac) {
  const master = ac.createDynamicsCompressor();
  master.threshold.value = -14;
  master.connect(ac.destination);

  const filter = ac.createBiquadFilter(); // muffles the music on game over
  filter.type = "lowpass";
  filter.frequency.value = 9000;
  const music = ac.createGain();
  music.gain.value = MUSIC_VOLUME;
  music.connect(filter).connect(master);
  const effects = ac.createGain();
  effects.gain.value = EFFECTS_VOLUME;
  effects.connect(master);

  const noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

  function tone(out, type, from, to, at, length, volume) {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, at + length);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + length + 0.02);
  }

  function hiss(out, highpass, at, length, volume) {
    const source = ac.createBufferSource();
    const cut = ac.createBiquadFilter();
    const gain = ac.createGain();
    source.buffer = noise;
    cut.type = "highpass";
    cut.frequency.value = highpass;
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    source.connect(cut).connect(gain).connect(out);
    source.start(at, Math.random() * 0.5);
    source.stop(at + length + 0.02);
  }

  // mode: "menu" is bass and plucks, "play" adds drums and melody, "over" is plucks only
  function playStep(step, at, stepLength, mode) {
    const bar = Math.floor(step / 16) % MELODY.length;
    const beat = step % 16;
    const [root, [third, fifth]] = CHORDS[bar];

    // Plucked chord notes
    if (beat % 2 === 0) {
      const notes = [root + 12, root + 12 + third, root + 12 + fifth, root + 24];
      const note = notes[[0, 2, 1, 3, 2, 1, 3, 2][beat / 2]];
      tone(music, "triangle", toHz(note), toHz(note), at, stepLength * 2.4, 0.16);
    }
    if (mode === "over") return;

    // Bouncy bass
    const bass = { 0: 0, 3: 0, 6: 12, 8: 0, 11: fifth, 14: 12 }[beat];
    if (bass !== undefined) {
      tone(music, "sawtooth", toHz(root - 12 + bass), toHz(root - 12 + bass), at, stepLength * 2.2, 0.2);
      tone(music, "sine", toHz(root - 12 + bass), toHz(root - 12 + bass), at, stepLength * 2.4, 0.3);
    }
    if (beat % 4 === 2) hiss(music, 7500, at, 0.05, 0.16);
    if (mode === "menu") return;

    // Drums, with a small fill at the end of each half
    if (beat === 0 || beat === 8 || beat === 10) tone(music, "sine", 150, 42, at, 0.16, 0.75);
    const fill = bar % 8 === 7 && beat >= 12;
    if (beat === 4 || beat === 12 || fill) {
      hiss(music, 1500, at, 0.13, 0.34);
      tone(music, "triangle", 210, 120, at, 0.09, 0.25);
    }
    if (beat % 2 === 0) hiss(music, 9000, at, 0.03, 0.09);

    // Melody, with a quiet echo
    const note = beat % 2 === 0 && MELODY[bar][beat / 2];
    if (note) {
      tone(music, "square", toHz(note), toHz(note), at, stepLength * 2.6, 0.13);
      tone(music, "square", toHz(note), toHz(note), at + stepLength * 3, stepLength * 2, 0.035);
    }
  }

  const now = () => ac.currentTime;
  const sounds = {
    jump: () => tone(effects, "square", 260, 620, now(), 0.13, 0.16),
    coin: () => {
      tone(effects, "square", 988, 988, now(), 0.07, 0.14);
      tone(effects, "square", 1319, 1319, now() + 0.06, 0.18, 0.14);
    },
    power: () => [62, 69, 74, 78, 81].forEach((n, i) => tone(effects, "triangle", toHz(n), toHz(n), now() + i * 0.05, 0.2, 0.35)),
    block: () => {
      hiss(effects, 2500, now(), 0.25, 0.4);
      tone(effects, "triangle", 900, 200, now(), 0.25, 0.4);
    },
    milestone: () => [81, 86].forEach((n, i) => tone(effects, "square", toHz(n), toHz(n), now() + i * 0.1, 0.18, 0.12)),
    crash: () => {
      hiss(effects, 400, now(), 0.3, 0.6);
      tone(effects, "sawtooth", 320, 45, now(), 0.5, 0.4);
    },
    unlock: () => [74, 78, 81, 86, 90].forEach((n, i) => tone(effects, "square", toHz(n), toHz(n), now() + 0.5 + i * 0.09, 0.3, 0.13)),
  };

  return { music, effects, filter, playStep, sounds };
}

// ---- Player: keeps the music running and the mute switches in one place ----
const Sound = {
  ac: null,
  synth: null,
  mode: "menu",
  bpm: 126,
  step: 0,
  nextTime: 0,
  musicOn: true,
  effectsOn: true,

  // Browsers only allow sound after a click or key press, so call this from one.
  wake() {
    if (!this.ac) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      this.ac = new AudioContextClass();
      this.synth = createSynth(this.ac);
      this.applySwitches();
      this.nextTime = this.ac.currentTime + 0.06;
      setInterval(() => this.schedule(), 25);
    }
    if (this.ac.state !== "running") this.ac.resume();
  },

  sleep() {
    if (this.ac) this.ac.suspend();
  },

  // Queue notes slightly ahead of time so the rhythm stays steady.
  schedule() {
    if (this.ac.state !== "running") return;
    const now = this.ac.currentTime;
    if (this.nextTime < now - 0.2) this.nextTime = now + 0.02;
    while (this.nextTime < now + 0.14) {
      const stepLength = 60 / this.bpm / 4;
      if (this.musicOn) this.synth.playStep(this.step, this.nextTime, stepLength, this.mode);
      this.step = (this.step + 1) % SONG_STEPS;
      this.nextTime += stepLength;
    }
  },

  setMode(mode) {
    if (mode === "play" && this.mode !== "play") this.step = 0;
    this.mode = mode;
    if (mode === "over") this.bpm = 96;
    if (mode === "menu") this.bpm = 126;
    this.muffle(mode === "over" ? 900 : 9000);
  },

  muffle(frequency) {
    if (this.synth) this.synth.filter.frequency.setTargetAtTime(frequency, this.ac.currentTime, 0.12);
  },

  play(name) {
    if (this.synth && this.effectsOn) this.synth.sounds[name]();
  },

  applySwitches() {
    if (!this.synth) return;
    this.synth.music.gain.setTargetAtTime(this.musicOn ? MUSIC_VOLUME : 0, this.ac.currentTime, 0.03);
    this.synth.effects.gain.setTargetAtTime(this.effectsOn ? EFFECTS_VOLUME : 0, this.ac.currentTime, 0.03);
  },
};
