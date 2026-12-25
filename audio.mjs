// WebAudio procedural sound synthesis — zero external assets, zero copyrighted music.
// AudioContext is created ONLY after the first user interaction (no autoplay).

export const SOUND_LIST = Object.freeze([
  {
    id: 'ambient_wind',
    category: 'ambient',
    desc: 'Continuous low-passed/band-passed nocturnal breeze + intermittent high-Q night insect chirps',
  },
  {
    id: 'fireplace_crackle',
    category: 'ambient',
    desc: 'Proximity-modulated warm hearth low rumble + random short high-passed ember pops',
  },
  {
    id: 'bell',
    category: 'event',
    desc: 'Somber bronze tower bell FM/additive partials (loop timeout reset)',
  },
  {
    id: 'victory',
    category: 'event',
    desc: 'Harmonic resonant bell triad + shimmer overtones (cellar completion)',
  },
  {
    id: 'bookcase',
    category: 'mechanism',
    desc: 'Heavy timber/stone sliding rumble with band-passed friction envelope (SecretDoor)',
  },
  {
    id: 'gate_open',
    category: 'mechanism',
    desc: 'Metallic hinge FM creak sweep + resonant iron clank (IronGate unlocked)',
  },
  {
    id: 'gate_locked',
    category: 'mechanism',
    desc: 'Double metallic latch rattle when interacting with IronGate without Key',
  },
  {
    id: 'key',
    category: 'item',
    desc: 'Crystalline brass key pickup chime triad with metallic overtone decay',
  },
  {
    id: 'footstep',
    category: 'player',
    desc: 'Rhythmic short stone/wood impact thud + filtered surface noise burst',
  },
]);

export function createAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let windGain = null;
  let fireGain = null;
  let noiseBuf = null;
  let unlocked = false;
  let volume = 0.75;
  let muted = false;
  let fireProximity = 0;
  let chirpTimer = 0;
  let crackleTimer = 0;

  function applyGain() {
    if (!masterGain || !ctx) return;
    const target = muted ? 0 : Math.max(0, Math.min(1, volume));
    masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.03);
  }

  function buildNoiseBuffer(context, seconds = 2.0) {
    const len = Math.floor(context.sampleRate * seconds);
    const buf = context.createBuffer(1, len, context.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      data[i] = white * 0.55 + last * 1.8;
    }
    return buf;
  }

  function startAmbience() {
    if (!ctx || !noiseBuf) return;

    // Night wind loop
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 240;
    windFilter.Q.value = 1.4;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.13;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 110;
    lfo.connect(lfoGain);
    lfoGain.connect(windFilter.frequency);

    windGain = ctx.createGain();
    windGain.gain.value = 0.075;

    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(masterGain);

    windSrc.start();
    lfo.start();

    // Hearth base warm bed (modulated by proximity to fireplaces)
    const fireSrc = ctx.createBufferSource();
    fireSrc.buffer = noiseBuf;
    fireSrc.loop = true;

    const fireFilter = ctx.createBiquadFilter();
    fireFilter.type = 'lowpass';
    fireFilter.frequency.value = 190;

    fireGain = ctx.createGain();
    fireGain.gain.value = 0;

    fireSrc.connect(fireFilter);
    fireFilter.connect(fireGain);
    fireGain.connect(masterGain);
    fireSrc.start();
  }

  function unlock() {
    if (typeof window === 'undefined') return false;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    if (!ctx) {
      ctx = new AC();
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : volume;
      masterGain.connect(ctx.destination);
      noiseBuf = buildNoiseBuffer(ctx, 2.5);
      startAmbience();
    }
    if (ctx.state === 'suspended') {
      ctx.resume();
    }
    unlocked = true;
    applyGain();
    return true;
  }

  function spawnCricketChirp() {
    if (!ctx || muted) return;
    const now = ctx.currentTime;
    for (let p = 0; p < 3; p++) {
      const t0 = now + p * 0.055;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(4150 + (p % 2) * 120, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.012, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.042);
      osc.connect(g);
      g.connect(masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.048);
    }
  }

  function spawnCracklePop(strength) {
    if (!ctx || !noiseBuf || muted || strength <= 0.02) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 1400 + Math.random() * 2200;
    hp.Q.value = 2.2;
    const g = ctx.createGain();
    const amp = 0.05 * strength * (0.5 + Math.random() * 0.7);
    g.gain.setValueAtTime(amp, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);
    src.connect(hp);
    hp.connect(g);
    g.connect(masterGain);
    src.start(now, Math.random() * 1.5, 0.035);
  }

  function playBell(isVictory = false) {
    if (!ctx) return;
    const now = ctx.currentTime;
    const roots = isVictory ? [261.63, 329.63, 392.0] : [196.0];
    roots.forEach((root, idx) => {
      const start = now + idx * (isVictory ? 0.22 : 0);
      const partials = [
        [1.0, 0.22, 2.8],
        [2.0, 0.12, 2.1],
        [2.4, 0.08, 1.6],
        [3.0, 0.06, 1.3],
        [4.2, 0.03, 0.9],
      ];
      for (const [mult, amp, dur] of partials) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(root * mult, start);
        g.gain.setValueAtTime(0.0001, start);
        g.gain.linearRampToValueAtTime(amp, start + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        osc.connect(g);
        g.connect(masterGain);
        osc.start(start);
        osc.stop(start + dur + 0.05);
      }
    });
  }

  function playBookcase() {
    if (!ctx || !noiseBuf) return;
    const now = ctx.currentTime;
    const dur = 1.15;

    // Deep resonant wood/stone rumble
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(62, now);
    osc.frequency.linearRampToValueAtTime(44, now + dur);
    og.gain.setValueAtTime(0.001, now);
    og.gain.linearRampToValueAtTime(0.16, now + 0.14);
    og.gain.linearRampToValueAtTime(0.12, now + dur - 0.2);
    og.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(og);
    og.connect(masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.04);

    // Sliding friction noise
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(320, now);
    bp.frequency.linearRampToValueAtTime(210, now + dur);
    bp.Q.value = 1.8;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.14, now + 0.12);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(bp);
    bp.connect(ng);
    ng.connect(masterGain);
    src.start(now, 0, dur);
  }

  function playGateOpen() {
    if (!ctx) return;
    const now = ctx.currentTime;
    // Metallic hinge FM squeak/creak
    const carrier = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const bp = ctx.createBiquadFilter();
    const g = ctx.createGain();

    carrier.type = 'sawtooth';
    carrier.frequency.setValueAtTime(290, now);
    carrier.frequency.exponentialRampToValueAtTime(470, now + 0.42);
    carrier.frequency.exponentialRampToValueAtTime(235, now + 0.95);

    mod.type = 'sine';
    mod.frequency.setValueAtTime(34, now);
    modGain.gain.value = 55;
    mod.connect(modGain);
    modGain.connect(carrier.frequency);

    bp.type = 'bandpass';
    bp.frequency.value = 950;
    bp.Q.value = 4.2;

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.13, now + 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);

    carrier.connect(bp);
    bp.connect(g);
    g.connect(masterGain);
    carrier.start(now);
    mod.start(now);
    carrier.stop(now + 1.05);
    mod.stop(now + 1.05);

    // Unlock bolt clank at start
    playMetalClink(now, 620, 0.14);
  }

  function playMetalClink(t0, freq, amp) {
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc2.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    osc2.frequency.setValueAtTime(freq * 1.47, t0);
    g.gain.setValueAtTime(amp, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.11);
    osc.connect(g);
    osc2.connect(g);
    g.connect(masterGain);
    osc.start(t0);
    osc2.start(t0);
    osc.stop(t0 + 0.12);
    osc2.stop(t0 + 0.12);
  }

  function playGateLocked() {
    if (!ctx) return;
    const now = ctx.currentTime;
    playMetalClink(now, 760, 0.11);
    playMetalClink(now + 0.11, 690, 0.09);
  }

  function playKeyPickup() {
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [1318.5, 1760.0, 2637.0];
    notes.forEach((f, i) => {
      const t0 = now + i * 0.055;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.13, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.55);
      osc.connect(g);
      g.connect(masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.58);
    });
  }

  function playFootstep(isWood = false) {
    if (!ctx || !noiseBuf) return;
    const now = ctx.currentTime;
    // Low impact thud
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'sine';
    const baseF = isWood ? 105 : 85;
    osc.frequency.setValueAtTime(baseF + Math.random() * 16, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.065);
    og.gain.setValueAtTime(0.09, now);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    osc.connect(og);
    og.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.075);

    // Scuff noise
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = (isWood ? 620 : 950) + Math.random() * 180;
    bp.Q.value = 1.5;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.055, now);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    src.connect(bp);
    bp.connect(ng);
    ng.connect(masterGain);
    src.start(now, Math.random() * 1.2, 0.06);
  }

  function play(soundId, opts = {}) {
    if (!unlocked || !ctx) return;
    switch (soundId) {
      case 'bell':
        playBell(false);
        break;
      case 'victory':
        playBell(true);
        break;
      case 'bookcase':
        playBookcase();
        break;
      case 'gate_open':
        playGateOpen();
        break;
      case 'gate_locked':
        playGateLocked();
        break;
      case 'key':
        playKeyPickup();
        break;
      case 'footstep':
        playFootstep(Boolean(opts.isWood));
        break;
      default:
        break;
    }
  }

  // Update spatial ambient modulation (wind outdoors, hearth crackle near fireplaces, night insects)
  function updateSpatial(dt, modelPos) {
    if (!unlocked || !ctx || !modelPos) return;
    const [x, y, z] = modelPos;

    // Hall fireplace (-10.2, -14.0, 0.0) & Study fireplace (9.2, 10.0, 4.7)
    const dHallFire = Math.hypot(x - (-10.2), y - (-14.0), z - 0.0);
    const dStudyFire = Math.hypot(x - 9.2, y - 10.0, z - 4.7);
    const dFire = Math.min(dHallFire, dStudyFire);
    fireProximity = Math.max(0, 1 - dFire / 11.0);

    if (fireGain) {
      fireGain.gain.setTargetAtTime(fireProximity * 0.14, ctx.currentTime, 0.08);
    }

    // Stronger breeze in forecourt (y < -22), subtle draft indoors
    if (windGain) {
      const outdoor = y < -22.2 ? 0.11 : (z < -1.0 ? 0.03 : 0.055);
      windGain.gain.setTargetAtTime(outdoor, ctx.currentTime, 0.2);
    }

    crackleTimer -= dt;
    if (crackleTimer <= 0) {
      crackleTimer = 0.09 + Math.random() * 0.28;
      if (fireProximity > 0.08) spawnCracklePop(fireProximity);
    }

    chirpTimer -= dt;
    if (chirpTimer <= 0) {
      chirpTimer = 2.4 + Math.random() * 4.2;
      if (y < -18) spawnCricketChirp();
    }
  }

  function setVolume(v) {
    volume = Math.max(0, Math.min(1, Number(v) || 0));
    applyGain();
  }

  function setMuted(m) {
    muted = Boolean(m);
    applyGain();
  }

  return {
    unlock,
    play,
    updateSpatial,
    setVolume,
    setMuted,
    isUnlocked: () => unlocked,
    getSoundList: () => SOUND_LIST,
  };
}
