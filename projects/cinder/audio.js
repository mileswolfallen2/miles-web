// Music and sound effects, all made with the Web Audio API (no sound files).

const Sound = (() => {
  let ac = null, out, musicBus, fxBus, echo, noiseBuf;
  let musicOn = true, fxOn = true, song = null, step = 0, nextAt = 0, timer = 0;

  const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

  function start() { // browsers only allow sound after a key press or click
    if (ac) { if (ac.state !== "running") ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    out = ac.createDynamicsCompressor(); out.connect(ac.destination);
    musicBus = ac.createGain(); musicBus.gain.value = musicOn ? 0.5 : 0; musicBus.connect(out);
    fxBus = ac.createGain(); fxBus.gain.value = fxOn ? 0.5 : 0; fxBus.connect(out);
    echo = ac.createDelay(1); echo.delayTime.value = 0.33;
    const back = ac.createGain(), soft = ac.createBiquadFilter(); back.gain.value = 0.38; soft.type = "lowpass"; soft.frequency.value = 1800;
    echo.connect(soft); soft.connect(back); back.connect(echo); soft.connect(musicBus);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    timer = setInterval(schedule, 60);
  }

  function tone(bus, type, from, to, at, len, vol, attack = 0.005) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    if (to !== from) o.frequency.exponentialRampToValueAtTime(to, at + len);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(vol, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(g); g.connect(bus);
    o.start(at); o.stop(at + len + 0.02);
    return g;
  }
  function hiss(bus, from, to, at, len, vol, type = "bandpass", q = 1) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noiseBuf; s.loop = true;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, at + len);
    g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    s.connect(f); f.connect(g); g.connect(bus);
    s.start(at, Math.random()); s.stop(at + len + 0.02);
  }

  const FX = {
    jump: (t) => { tone(fxBus, "square", 210, 430, t, 0.11, 0.13); hiss(fxBus, 900, 500, t, 0.05, 0.15); },
    walljump: (t) => { tone(fxBus, "square", 260, 560, t, 0.11, 0.13); hiss(fxBus, 1500, 600, t, 0.07, 0.3); },
    superjump: (t) => { tone(fxBus, "square", 240, 760, t, 0.18, 0.15); hiss(fxBus, 700, 3000, t, 0.2, 0.25); },
    land: (t) => { hiss(fxBus, 500, 160, t, 0.08, 0.4, "lowpass"); },
    step: (t) => { hiss(fxBus, 1700 + Math.random() * 600, 900, t, 0.03, 0.09); },
    grab: (t) => { hiss(fxBus, 1200, 700, t, 0.05, 0.25); },
    dash: (t) => { hiss(fxBus, 600, 4200, t, 0.2, 0.55, "bandpass", 0.8); tone(fxBus, "sawtooth", 520, 130, t, 0.17, 0.12); },
    refill: (t) => { tone(fxBus, "triangle", 880, 1320, t, 0.07, 0.07); },
    crystal: (t) => { [76, 83, 88].forEach((n, i) => tone(fxBus, "triangle", hz(n), hz(n), t + i * 0.035, 0.28, 0.2)); hiss(fxBus, 5000, 8000, t, 0.12, 0.15); },
    crystalback: (t) => { tone(fxBus, "triangle", hz(83), hz(88), t, 0.15, 0.07); },
    spring: (t) => { tone(fxBus, "square", 180, 900, t, 0.2, 0.15); tone(fxBus, "triangle", 360, 1500, t, 0.24, 0.2); },
    shake: (t) => { for (let i = 0; i < 4; i++) hiss(fxBus, 700, 400, t + i * 0.09, 0.05, 0.25); },
    crumble: (t) => { hiss(fxBus, 900, 150, t, 0.3, 0.5, "lowpass"); },
    rebuild: (t) => { hiss(fxBus, 900, 1800, t, 0.08, 0.12); },
    swap: (t) => { tone(fxBus, "sine", 300, 190, t, 0.09, 0.16); hiss(fxBus, 2600, 1500, t, 0.05, 0.1); },
    berry: (t) => { [79, 84].forEach((n, i) => tone(fxBus, "square", hz(n), hz(n), t + i * 0.07, 0.14, 0.09)); },
    keep: (t) => { [72, 76, 79, 84, 88].forEach((n, i) => { tone(fxBus, "square", hz(n), hz(n), t + i * 0.06, 0.22, 0.09); tone(fxBus, "triangle", hz(n + 12), hz(n + 12), t + i * 0.06, 0.3, 0.09); }); },
    die: (t) => { tone(fxBus, "sawtooth", 420, 60, t, 0.32, 0.2); hiss(fxBus, 3000, 200, t, 0.3, 0.45); },
    respawn: (t) => { tone(fxBus, "triangle", 260, 780, t, 0.18, 0.12); },
    exit: (t) => { hiss(fxBus, 400, 1600, t, 0.3, 0.18); },
    goal: (t) => { [60, 64, 67, 72, 76, 79, 84].forEach((n, i) => tone(fxBus, "triangle", hz(n), hz(n), t + i * 0.09, 0.9, 0.16)); hiss(fxBus, 300, 2400, t, 0.8, 0.3); },
    move: (t) => { tone(fxBus, "square", 440, 440, t, 0.04, 0.07); },
    pick: (t) => { tone(fxBus, "square", 523, 784, t, 0.12, 0.1); },
    no: (t) => { tone(fxBus, "square", 160, 120, t, 0.12, 0.1); },
  };

  // Chords as [bass, then four notes to pick through]. Melody is one note per
  // two steps, 0 is a rest. Each chord lasts 16 steps.
  const SONGS = {
    title: { step: 0.17, lead: "triangle", chords: [[45, 57, 60, 64, 71], [41, 57, 60, 65, 67], [48, 55, 60, 64, 71], [43, 55, 59, 62, 69]],
      melody: [76, 0, 0, 72, 71, 0, 69, 0, 72, 0, 0, 0, 0, 0, 0, 0, 79, 0, 0, 76, 74, 0, 71, 0, 74, 0, 0, 0, 0, 0, 0, 0] },
    dusk: { step: 0.135, lead: "square", chords: [[48, 60, 64, 67, 74], [43, 59, 62, 67, 74], [45, 60, 64, 69, 76], [41, 57, 60, 65, 72]],
      melody: [79, 0, 76, 0, 74, 72, 0, 74, 71, 0, 0, 67, 0, 0, 0, 0, 72, 0, 76, 0, 79, 0, 81, 79, 76, 0, 74, 72, 0, 0, 0, 0] },
    cave: { step: 0.16, lead: "triangle", chords: [[38, 57, 62, 65, 76], [34, 58, 62, 65, 74], [41, 57, 60, 65, 72], [36, 55, 60, 64, 74]],
      melody: [81, 0, 0, 0, 77, 0, 76, 0, 74, 0, 0, 0, 0, 0, 0, 0, 72, 0, 0, 74, 77, 0, 0, 0, 76, 0, 0, 72, 0, 0, 0, 0] },
    aurora: { step: 0.115, lead: "square", chords: [[45, 57, 64, 69, 72], [41, 57, 65, 69, 72], [48, 60, 64, 67, 76], [43, 59, 62, 67, 74], [45, 57, 64, 69, 76], [41, 57, 65, 69, 77], [43, 59, 62, 67, 79], [40, 56, 59, 64, 76]],
      melody: [76, 0, 81, 0, 80, 81, 0, 76, 77, 0, 76, 0, 72, 0, 0, 0, 79, 0, 76, 0, 79, 84, 0, 83, 79, 0, 74, 0, 0, 0, 0, 0,
        76, 0, 81, 0, 83, 84, 0, 81, 81, 0, 79, 77, 0, 0, 77, 0, 79, 0, 0, 83, 86, 0, 83, 0, 80, 0, 0, 83, 0, 0, 0, 0] },
    crater: { step: 0.105, lead: "square", chords: [[40, 59, 64, 67, 71], [40, 57, 64, 67, 72], [36, 55, 60, 64, 71], [35, 54, 59, 63, 69], [40, 59, 64, 67, 71], [43, 59, 62, 67, 74], [45, 57, 60, 64, 72], [47, 59, 63, 66, 69]],
      melody: [76, 0, 79, 0, 78, 79, 0, 71, 72, 0, 71, 0, 67, 0, 0, 0, 76, 0, 79, 0, 83, 0, 81, 79, 78, 0, 75, 0, 71, 0, 0, 0,
        83, 0, 0, 79, 76, 0, 79, 0, 86, 0, 83, 0, 79, 0, 0, 0, 84, 0, 83, 81, 79, 0, 76, 0, 78, 0, 75, 0, 78, 81, 0, 0] },
  };
  const PICK = [1, 2, 3, 4, 3, 2, 3, 4];

  function schedule() {
    if (!song || !musicOn || ac.state !== "running") return;
    if (nextAt < ac.currentTime) nextAt = ac.currentTime + 0.05;
    while (nextAt < ac.currentTime + 0.25) {
      const s = SONGS[song], chord = s.chords[Math.floor(step / 16) % s.chords.length], beat = step % 16, t = nextAt;
      if (beat === 0) for (const n of chord.slice(1, 4)) tone(musicBus, "triangle", hz(n), hz(n), t, s.step * 17, 0.07, 0.4);
      if (beat % 8 === 0 || beat === 6) tone(musicBus, "triangle", hz(chord[0]), hz(chord[0]), t, s.step * 5, 0.3);
      const pluck = tone(musicBus, "square", hz(chord[PICK[step % 8]] + 12), hz(chord[PICK[step % 8]] + 12), t, 0.16, 0.022);
      pluck.connect(echo);
      if (song !== "title" && song !== "cave") {
        if (beat % 8 === 4) hiss(musicBus, 1800, 900, t, 0.1, 0.09);
        if (beat % 2 === 0) hiss(musicBus, 8000, 7000, t, 0.03, 0.05, "highpass");
      }
      // The tune sits out every other time round
      const line = s.melody, at = step % (line.length * 2), note = at % 2 === 0 ? line[at / 2] : 0;
      if (note && Math.floor(step / (line.length * 2)) % 3 !== 0) tone(musicBus, s.lead, hz(note), hz(note), t, s.step * 3.5, s.lead === "square" ? 0.05 : 0.13, 0.015).connect(echo);
      nextAt += s.step; step++;
    }
  }

  return {
    start,
    play(name) { if (ac && fxOn && ac.state === "running") FX[name]?.(ac.currentTime); },
    music(name) { if (name !== song) { song = name; step = 0; } },
    set(m, f) { musicOn = m; fxOn = f; if (ac) { musicBus.gain.value = m ? 0.5 : 0; fxBus.gain.value = f ? 0.5 : 0; } },
    pause(yes) { if (ac) yes ? ac.suspend() : ac.resume(); },
  };
})();
