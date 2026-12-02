/**
 * Web Audio API Sound Synthesizer, Upbeat Fun Game BGM Sequencer & Pastel Confetti Engine
 * Zero external audio files needed — works 100% offline!
 */
(function (global) {
  "use strict";

  let ctx = null;
  let muted = false;
  let bgmEnabled = true;

  // BGM Sequencer State
  let bgmTimer = null;
  let currentTrack = null; // null | "lobby" | "question"
  let stepIndex = 0;
  let pendingTrack = null;

  function ensureCtx() {
    if (muted) return null;
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  // Unlock AudioContext on first user interaction (browser autoplay compliance)
  function unlockAudio() {
    if (!ctx && !muted) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) ctx = new AudioCtx();
    }
    if (ctx && ctx.state === "suspended") {
      ctx.resume().then(() => {
        if (pendingTrack && bgmEnabled && !muted) {
          const t = pendingTrack;
          pendingTrack = null;
          SoundFX.startBGM(t);
        }
      }).catch(() => {});
    }
  }
  if (typeof window !== "undefined") {
    window.addEventListener("pointerdown", unlockAudio, { passive: true });
    window.addEventListener("keydown", unlockAudio, { passive: true });
  }

  function playTone(freq, startOffset, duration, type = "triangle", gainPeak = 0.16) {
    const ac = ensureCtx();
    if (!ac || !freq) return;
    const now = ac.currentTime + startOffset;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  // Soft percussive hi-hat / shaker using short noise burst
  let noiseBuffer = null;
  function playPerc(startOffset, duration = 0.04, gainPeak = 0.035, highpassFreq = 5500) {
    const ac = ensureCtx();
    if (!ac) return;
    if (!noiseBuffer) {
      const len = Math.floor(ac.sampleRate * 0.1);
      noiseBuffer = ac.createBuffer(1, len, ac.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    const now = ac.currentTime + startOffset;
    const src = ac.createBufferSource();
    src.buffer = noiseBuffer;

    const filter = ac.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = highpassFreq;

    const gain = ac.createGain();
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ac.destination);
    src.start(now);
    src.stop(now + duration + 0.01);
  }

  function playKick(startOffset, gainPeak = 0.14) {
    const ac = ensureCtx();
    if (!ac) return;
    const now = ac.currentTime + startOffset;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.11);

    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  // Note frequencies (Hz)
  const N = {
    C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.00, A3: 220.00, B3: 246.94,
    C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.00, A4: 440.00, B4: 493.88,
    C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.00, B5: 987.77,
    C6: 1046.50,
  };

  // Track 1: Cheerful Bouncy Lobby Pop (C - Am - F - G, 32 eighth-note steps @ ~120 BPM)
  const LOBBY_MELODY = [
    N.E5, 0, N.G5, N.E5, N.C5, 0, N.D5, N.E5,
    N.A5, 0, N.G5, N.E5, N.D5, 0, N.C5, 0,
    N.F5, 0, N.A5, N.G5, N.F5, N.E5, N.D5, N.C5,
    N.D5, 0, N.G5, 0, N.E5, N.D5, N.C5, 0,
  ];
  const LOBBY_BASS = [
    N.C3, 0, N.G3, 0, N.C3, 0, N.G3, 0,
    N.A3, 0, N.E3, 0, N.A3, 0, N.E3, 0,
    N.F3, 0, N.C3, 0, N.F3, 0, N.C3, 0,
    N.G3, 0, N.D3, 0, N.G3, 0, N.G3, 0,
  ];

  // Track 2: Energetic Kahoot-style Fun Quiz Groove (136 BPM, bouncy synth + kick + hihat)
  const QUIZ_MELODY = [
    N.C5, N.E5, N.G5, 0, N.A5, 0, N.G5, N.E5,
    N.D5, N.F5, N.A5, 0, N.G5, 0, N.F5, N.D5,
    N.E5, N.G5, N.C6, 0, N.B5, N.A5, N.G5, N.E5,
    N.F5, N.A5, N.G5, N.E5, N.D5, N.E5, N.G5, 0,
  ];
  const QUIZ_BASS = [
    N.C3, 0, N.C4, 0, N.G3, 0, N.C3, 0,
    N.D3, 0, N.A3, 0, N.G3, 0, N.D3, 0,
    N.E3, 0, N.B3, 0, N.A3, 0, N.E3, 0,
    N.F3, 0, N.G3, 0, N.G3, N.A3, N.B3, 0,
  ];

  function playBgmStep() {
    if (muted || !bgmEnabled || !currentTrack) return;
    const ac = ensureCtx();
    if (!ac || ac.state !== "running") return;

    const idx = stepIndex % 32;
    stepIndex++;

    if (currentTrack === "lobby") {
      const m = LOBBY_MELODY[idx];
      const b = LOBBY_BASS[idx];
      if (m) playTone(m, 0, 0.22, "triangle", 0.085);
      if (b) playTone(b, 0, 0.24, "sine", 0.09);
      if (idx % 4 === 0) playKick(0, 0.08);
      if (idx % 2 === 1) playPerc(0, 0.03, 0.025, 6500);
    } else if (currentTrack === "question") {
      const m = QUIZ_MELODY[idx];
      const b = QUIZ_BASS[idx];
      if (m) {
        playTone(m, 0, 0.17, "triangle", 0.095);
        playTone(m * 0.5, 0, 0.14, "sine", 0.04);
      }
      if (b) playTone(b, 0, 0.19, "triangle", 0.085);
      if (idx % 4 === 0) playKick(0, 0.12);
      if (idx % 4 === 2) playPerc(0, 0.055, 0.045, 3200);
      if (idx % 2 === 1) playPerc(0, 0.025, 0.024, 7000);
    }
  }

  const SoundFX = {
    isMuted: () => muted,
    isBgmEnabled: () => bgmEnabled && !muted,

    toggleMute() {
      muted = !muted;
      if (muted) this.stopBGM();
      else if (currentTrack && bgmEnabled) this.startBGM(currentTrack);
      return muted;
    },

    toggleBGM() {
      bgmEnabled = !bgmEnabled;
      if (!bgmEnabled) {
        if (bgmTimer) {
          clearInterval(bgmTimer);
          bgmTimer = null;
        }
      } else if (currentTrack && !muted) {
        this.startBGM(currentTrack);
      }
      return bgmEnabled;
    },

    startBGM(trackName = "lobby") {
      currentTrack = trackName;
      if (bgmTimer) {
        clearInterval(bgmTimer);
        bgmTimer = null;
      }
      if (muted || !bgmEnabled) return;
      const ac = ensureCtx();
      if (!ac || ac.state !== "running") {
        pendingTrack = trackName;
      }
      stepIndex = 0;
      const stepMs = trackName === "question" ? 220 : 250; // 136 BPM vs 120 BPM
      playBgmStep();
      bgmTimer = setInterval(playBgmStep, stepMs);
    },

    stopBGM() {
      if (bgmTimer) {
        clearInterval(bgmTimer);
        bgmTimer = null;
      }
      currentTrack = null;
      pendingTrack = null;
    },

    join() {
      playTone(523.25, 0, 0.11, "sine", 0.14);
      playTone(659.25, 0.07, 0.15, "sine", 0.15);
      playTone(783.99, 0.14, 0.16, "triangle", 0.13);
    },
    tick() {
      playTone(987.77, 0, 0.06, "triangle", 0.08);
    },
    timeUp() {
      playTone(440, 0, 0.12, "triangle", 0.14);
      playTone(349.23, 0.12, 0.24, "triangle", 0.14);
    },
    correct() {
      playTone(523.25, 0, 0.12, "triangle", 0.18);
      playTone(659.25, 0.09, 0.12, "triangle", 0.18);
      playTone(783.99, 0.18, 0.16, "triangle", 0.2);
      playTone(1046.5, 0.28, 0.28, "triangle", 0.22);
    },
    wrong() {
      playTone(261.63, 0, 0.16, "triangle", 0.14);
      playTone(220.0, 0.14, 0.26, "triangle", 0.14);
    },
    reveal() {
      playTone(523.25, 0, 0.1, "triangle", 0.14);
      playTone(659.25, 0.08, 0.12, "triangle", 0.15);
      playTone(783.99, 0.16, 0.2, "triangle", 0.16);
    },
    warning() {
      playTone(340, 0, 0.1, "square", 0.08);
      playTone(280, 0.11, 0.14, "square", 0.08);
    },
    fanfare() {
      this.stopBGM();
      const notes = [
        [523.25, 0.0, 0.16, "triangle", 0.16],
        [523.25, 0.17, 0.14, "triangle", 0.16],
        [523.25, 0.32, 0.14, "triangle", 0.16],
        [659.25, 0.48, 0.28, "triangle", 0.18],
        [587.33, 0.78, 0.18, "triangle", 0.17],
        [659.25, 0.98, 0.18, "triangle", 0.18],
        [783.99, 1.18, 0.35, "triangle", 0.20],
        [1046.5, 1.56, 0.80, "triangle", 0.24],
        [523.25, 1.56, 0.80, "sine", 0.15],
        [659.25, 1.56, 0.80, "sine", 0.15],
        [783.99, 1.56, 0.80, "sine", 0.15],
      ];
      notes.forEach(([f, s, d, t, g]) => playTone(f, s, d, t, g));
    },
  };

  // -------------------------------------------------------------------------
  // Pastel Canvas Confetti Engine
  // -------------------------------------------------------------------------
  let confettiAnimId = null;
  let confettiCanvas = null;

  const CONFETTI_COLORS = [
    "#ff8fa3", "#ffd166", "#74c0fc", "#63e6be",
    "#b197fc", "#ffa94d", "#f783ac", "#a9e34b",
  ];

  function startConfetti(durationMs = 7000) {
    stopConfetti();
    const canvas = document.createElement("canvas");
    canvas.id = "confetti-overlay-canvas";
    canvas.style.cssText =
      "position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:9999;";
    document.body.appendChild(canvas);
    confettiCanvas = canvas;

    const c = canvas.getContext("2d");
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener("resize", resize);

    const particles = [];
    const spawnBurst = (count, fromTop = false) => {
      for (let i = 0; i < count; i++) {
        const angle = fromTop
          ? Math.PI / 2 + (Math.random() - 0.5) * 1.1
          : -Math.PI / 2 + (Math.random() - 0.5) * 1.3;
        const speed = fromTop ? 2 + Math.random() * 5 : 9 + Math.random() * 11;
        particles.push({
          x: fromTop ? Math.random() * canvas.width : canvas.width * (0.15 + Math.random() * 0.7),
          y: fromTop ? -10 - Math.random() * 80 : canvas.height * 0.72,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          w: 8 + Math.random() * 7,
          h: 5 + Math.random() * 6,
          color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 0.24,
          gravity: 0.2 + Math.random() * 0.08,
          drag: 0.988,
          alpha: 1,
        });
      }
    };

    spawnBurst(140, false);
    spawnBurst(90, true);
    const startTime = performance.now();
    let secondBurstDone = false;

    const frame = (now) => {
      const elapsed = now - startTime;
      if (!secondBurstDone && elapsed > 1200) {
        secondBurstDone = true;
        spawnBurst(110, false);
        spawnBurst(70, true);
      }

      c.clearRect(0, 0, canvas.width, canvas.height);
      let alive = 0;
      for (const p of particles) {
        p.vx *= p.drag;
        p.vy = p.vy * p.drag + p.gravity;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        if (elapsed > durationMs - 1500) {
          p.alpha = Math.max(0, p.alpha - 0.018);
        }
        if (p.y < canvas.height + 40 && p.alpha > 0.01) {
          alive++;
          c.save();
          c.globalAlpha = p.alpha;
          c.translate(p.x, p.y);
          c.rotate(p.rot);
          c.fillStyle = p.color;
          c.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          c.restore();
        }
      }

      if (alive > 0 && elapsed < durationMs + 1500) {
        confettiAnimId = requestAnimationFrame(frame);
      } else {
        window.removeEventListener("resize", resize);
        stopConfetti();
      }
    };
    confettiAnimId = requestAnimationFrame(frame);
  }

  function stopConfetti() {
    if (confettiAnimId) {
      cancelAnimationFrame(confettiAnimId);
      confettiAnimId = null;
    }
    if (confettiCanvas && confettiCanvas.parentNode) {
      confettiCanvas.parentNode.removeChild(confettiCanvas);
    }
    confettiCanvas = null;
  }

  global.QuizAudio = SoundFX;
  global.QuizConfetti = { start: startConfetti, stop: stopConfetti };
})(window);
