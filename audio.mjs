// WebAudio procedural sound synthesis — zero external assets, zero copyrighted music.
// AudioContext is created ONLY after the first user interaction (no autoplay).

export const SOUND_LIST = Object.freeze([
  {
    id: 'ambient_wind',
    category: 'ambient',
    desc: 'Continuous nocturnal estate breeze + deep dungeon draft + intermittent night crickets',
  },
  {
    id: 'fireplace_crackle',
    category: 'ambient',
    desc: 'Proximity-modulated warm hearth low rumble + ember crackle pops',
  },
  {
    id: 'bell',
    category: 'event',
    desc: 'Somber bronze cathedral tower bell partials (loop timeout reset)',
  },
  {
    id: 'victory',
    category: 'event',
    desc: 'Resonant arcane escape chord triad + shimmer overtones (EscapePoint_B2 victory)',
  },
  {
    id: 'bookcase',
    category: 'mechanism',
    desc: 'Heavy stone/timber sliding rumble with band-passed friction (SecretDoor_01..08)',
  },
  {
    id: 'gate_open',
    category: 'mechanism',
    desc: 'Metallic hinge FM creak sweep + resonant iron clank (IronGate_B1 / EscapeGate_B2)',
  },
  {
    id: 'gate_locked',
    category: 'mechanism',
    desc: 'Double metallic latch rattle when interacting with EscapeGate_B2 without all 3 keys',
  },
  {
    id: 'key',
    category: 'item',
    desc: 'Crystalline brass key pickup chime triad with metallic overtone decay',
  },
  {
    id: 'footstep',
    category: 'player',
    desc: 'Rhythmic stone/wood/dungeon impact thud + filtered surface noise burst',
  },
  { id: 'heartbeat', category: 'ghost', desc: 'Procedural double-thump heartbeat (index schedules by ghost distance rate)' },
  { id: 'ghost_wail', category: 'ghost', desc: 'Detuned descending sine wail when a ghost starts chasing / catches you' },
  { id: 'spell_orb', category: 'magic', desc: 'Rising airy chime for the light orb' },
  { id: 'spell_freeze', category: 'magic', desc: 'Crystalline ice crack + high shimmer' },
  { id: 'spell_unlock', category: 'magic', desc: 'Arcane purple unlock sweep + chord' },
  { id: 'spell_fail', category: 'magic', desc: 'Dull low fizzle when mana is insufficient' },
  { id: 'crystal', category: 'item', desc: 'Mana crystal pickup shimmer' },
  { id: 'puzzle_step', category: 'expansion', desc: 'Soft stone/chime step as a puzzle element is activated' },
  { id: 'puzzle_ok', category: 'expansion', desc: 'Rising triad when a puzzle is solved' },
  { id: 'puzzle_bad', category: 'expansion', desc: 'Dissonant buzz on wrong puzzle order' },
  { id: 'relic', category: 'expansion', desc: 'Radiant relic pickup fanfare' },
  { id: 'diary', category: 'expansion', desc: 'Paper rustle + soft chime for diary page' },
  { id: 'trap', category: 'expansion', desc: 'Floor trap crack + falling sweep' },
  { id: 'rockfall', category: 'expansion', desc: 'Rock impact thud / warning rumble' },
  { id: 'event_warn', category: 'expansion', desc: 'Low ominous pulse for per-loop random event' },
  { id: 'whisper', category: 'expansion', desc: 'Filtered noise whisper at low sanity' },
  { id: 'ending_true', category: 'expansion', desc: 'Bright resolving chord for true ending' },
  { id: 'ending_bad', category: 'expansion', desc: 'Descending minor dirge for bad ending' },
]);

export function createAudioEngine() {
  let ctx = null;
  let masterGain = null;
  let windGain = null;
  let dungeonGain = null;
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

  function buildNoiseBuffer(context, seconds = 2.5) {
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
    windFilter.frequency.value = 230;
    windFilter.Q.value = 1.5;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.11;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 105;
    lfo.connect(lfoGain);
    lfoGain.connect(windFilter.frequency);

    windGain = ctx.createGain();
    windGain.gain.value = 0.09;

    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(masterGain);

    windSrc.start();
    lfo.start();

    // Eerie subterranean drone (fades in below ground z < -1.5)
    const droneOsc = ctx.createOscillator();
    droneOsc.type = 'sine';
    droneOsc.frequency.value = 46.25;
    const droneOsc2 = ctx.createOscillator();
    droneOsc2.type = 'triangle';
    droneOsc2.frequency.value = 69.3;
    const droneLp = ctx.createBiquadFilter();
    droneLp.type = 'lowpass';
    droneLp.frequency.value = 140;
    dungeonGain = ctx.createGain();
    dungeonGain.gain.value = 0;
    droneOsc.connect(droneLp);
    droneOsc2.connect(droneLp);
    droneLp.connect(dungeonGain);
    dungeonGain.connect(masterGain);
    droneOsc.start();
    droneOsc2.start();

    // Hearth warm crackle base bed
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
      osc.frequency.setValueAtTime(4100 + (p % 2) * 140, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.011, t0 + 0.01);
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
    const amp = 0.048 * strength * (0.5 + Math.random() * 0.7);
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
    const roots = isVictory ? [261.63, 329.63, 392.0, 523.25] : [164.81];
    roots.forEach((root, idx) => {
      const start = now + idx * (isVictory ? 0.2 : 0);
      const partials = [
        [1.0, 0.24, 3.2],
        [2.0, 0.13, 2.3],
        [2.4, 0.08, 1.8],
        [3.0, 0.06, 1.4],
        [4.2, 0.03, 1.0],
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

    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(58, now);
    osc.frequency.linearRampToValueAtTime(42, now + dur);
    og.gain.setValueAtTime(0.001, now);
    og.gain.linearRampToValueAtTime(0.16, now + 0.14);
    og.gain.linearRampToValueAtTime(0.12, now + dur - 0.2);
    og.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(og);
    og.connect(masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.04);

    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(300, now);
    bp.frequency.linearRampToValueAtTime(190, now + dur);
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

  function playGateOpen() {
    if (!ctx) return;
    const now = ctx.currentTime;
    const carrier = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const bp = ctx.createBiquadFilter();
    const g = ctx.createGain();

    carrier.type = 'sawtooth';
    carrier.frequency.setValueAtTime(280, now);
    carrier.frequency.exponentialRampToValueAtTime(450, now + 0.42);
    carrier.frequency.exponentialRampToValueAtTime(220, now + 0.95);

    mod.type = 'sine';
    mod.frequency.setValueAtTime(32, now);
    modGain.gain.value = 55;
    mod.connect(modGain);
    modGain.connect(carrier.frequency);

    bp.type = 'bandpass';
    bp.frequency.value = 920;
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

    playMetalClink(now, 610, 0.14);
  }

  function playGateLocked() {
    if (!ctx) return;
    const now = ctx.currentTime;
    playMetalClink(now, 740, 0.11);
    playMetalClink(now + 0.11, 660, 0.09);
  }

  function playKeyPickup() {
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [1174.66, 1567.98, 2349.32];
    notes.forEach((f, i) => {
      const t0 = now + i * 0.06;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.13, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.58);
      osc.connect(g);
      g.connect(masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.6);
    });
  }

  function tone(f0, f1, dur, type = 'sine', gain = 0.12, delay = 0) {
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + Math.min(0.02, dur / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function playHeartbeat() {
    tone(62, 38, 0.16, 'sine', 0.3, 0);
    tone(54, 34, 0.18, 'sine', 0.22, 0.17);
  }
  function playGhostWail() {
    tone(520, 180, 1.1, 'sine', 0.09, 0);
    tone(534, 190, 1.1, 'sine', 0.07, 0.02);
  }
  function playSpellOrb() { [660, 990, 1320].forEach((f, i) => tone(f, f * 1.25, 0.5, 'sine', 0.1, i * 0.07)); }
  function playSpellFreeze() { tone(2400, 900, 0.25, 'triangle', 0.1, 0); tone(1800, 2600, 0.6, 'sine', 0.07, 0.08); }
  function playSpellUnlock() { tone(220, 880, 0.55, 'sawtooth', 0.06, 0); [440, 554, 659].forEach((f, i) => tone(f, f, 0.7, 'sine', 0.09, 0.3 + i * 0.04)); }
  function playSpellFail() { tone(150, 70, 0.28, 'square', 0.07, 0); tone(120, 60, 0.28, 'square', 0.05, 0.12); }
  function playPuzzleStep() { tone(520, 620, 0.18, 'triangle', 0.08, 0); }
  function playPuzzleOk() { [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.6, 'sine', 0.09, i * 0.09)); }
  function playPuzzleBad() { tone(180, 90, 0.4, 'sawtooth', 0.07, 0); tone(190, 95, 0.4, 'square', 0.04, 0.02); }
  function playRelic() { [392, 523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, f * 1.01, 0.9, 'sine', 0.08, i * 0.1)); }
  function playDiary() { tone(1200, 800, 0.12, 'triangle', 0.05, 0); tone(1760, 1760, 0.3, 'sine', 0.06, 0.1); }
  function playTrap() { tone(300, 60, 0.7, 'sawtooth', 0.08, 0); tone(90, 40, 0.5, 'square', 0.06, 0.1); }
  function playRockfall() { tone(70, 35, 0.6, 'square', 0.1, 0); tone(55, 30, 0.8, 'sine', 0.12, 0.05); }
  function playEventWarn() { tone(110, 110, 0.5, 'sine', 0.1, 0); tone(110, 110, 0.5, 'sine', 0.1, 0.7); tone(82, 82, 0.8, 'sine', 0.1, 1.4); }
  function playWhisper() { tone(900 + Math.random() * 400, 500, 0.5, 'sine', 0.02, 0); tone(1300 + Math.random() * 300, 700, 0.45, 'triangle', 0.015, 0.15); }
  function playEndingTrue() { [262, 330, 392, 523, 659, 784].forEach((f, i) => tone(f, f, 1.6, 'sine', 0.08, i * 0.18)); }
  function playEndingBad() { [440, 392, 349, 294, 233, 175].forEach((f, i) => tone(f, f * 0.98, 1.2, 'sawtooth', 0.05, i * 0.3)); }
  function playCrystal() { [1568, 2093, 2637].forEach((f, i) => tone(f, f, 0.45, 'sine', 0.09, i * 0.05)); }

  function playFootstep(isWood = false) {
    if (!ctx || !noiseBuf) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'sine';
    const baseF = isWood ? 105 : 82;
    osc.frequency.setValueAtTime(baseF + Math.random() * 16, now);
    osc.frequency.exponentialRampToValueAtTime(40, now + 0.065);
    og.gain.setValueAtTime(0.09, now);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    osc.connect(og);
    og.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.075);

    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = (isWood ? 620 : 940) + Math.random() * 180;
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
      case 'bell': playBell(false); break;
      case 'victory': playBell(true); break;
      case 'bookcase': playBookcase(); break;
      case 'gate_open': playGateOpen(); break;
      case 'gate_locked': playGateLocked(); break;
      case 'key': playKeyPickup(); break;
      case 'footstep': playFootstep(Boolean(opts.isWood)); break;
      case 'heartbeat': playHeartbeat(); break;
      case 'ghost_wail': playGhostWail(); break;
      case 'spell_orb': playSpellOrb(); break;
      case 'spell_freeze': playSpellFreeze(); break;
      case 'spell_unlock': playSpellUnlock(); break;
      case 'spell_fail': case 'spell_fail_soft': playSpellFail(); break;
      case 'crystal': playCrystal(); break;
      case 'puzzle_step': playPuzzleStep(); break;
      case 'puzzle_ok': playPuzzleOk(); break;
      case 'puzzle_bad': playPuzzleBad(); break;
      case 'relic': playRelic(); break;
      case 'diary': playDiary(); break;
      case 'trap': playTrap(); break;
      case 'rockfall': playRockfall(); break;
      case 'event_warn': playEventWarn(); break;
      case 'whisper': playWhisper(); break;
      case 'ending_true': playEndingTrue(); break;
      case 'ending_bad': playEndingBad(); break;
      default: break;
    }
  }

  function updateSpatial(dt, modelPos) {
    if (!unlocked || !ctx || !modelPos) return;
    const [x, y, z] = modelPos;

    // Approximate fireplace crackle near main keep halls and secret fireplaces
    const dKeepHall = Math.hypot(x - 0, y - 4, z - 0);
    const dF1Fire = Math.hypot(x - 16.9, y - 3.1, z - 0);
    const dF2Fire = Math.hypot(x - (-45.3), y - 26.9, z - 4.85);
    const dFire = Math.min(dKeepHall, dF1Fire, dF2Fire);
    fireProximity = Math.max(0, 1 - dFire / 12.0);

    if (fireGain) {
      fireGain.gain.setTargetAtTime(fireProximity * 0.11, ctx.currentTime, 0.1);
    }

    const outdoors = y < -10 || y > 48 || z >= 21.5;
    const underground = z < -1.5;

    if (windGain) {
      const targetWind = underground ? 0.025 : (outdoors ? 0.12 : 0.05);
      windGain.gain.setTargetAtTime(targetWind, ctx.currentTime, 0.25);
    }

    if (dungeonGain) {
      const targetDrone = underground ? (z < -7 ? 0.08 : 0.05) : 0;
      dungeonGain.gain.setTargetAtTime(targetDrone, ctx.currentTime, 0.35);
    }

    crackleTimer -= dt;
    if (crackleTimer <= 0) {
      crackleTimer = 0.1 + Math.random() * 0.3;
      if (fireProximity > 0.08) spawnCracklePop(fireProximity);
    }

    chirpTimer -= dt;
    if (chirpTimer <= 0) {
      chirpTimer = 2.6 + Math.random() * 4.5;
      if (outdoors && !underground) spawnCricketChirp();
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
