// Pure game logic & physics in modelling coordinates (X east, Y north, Z up).
// Full-scale palace (220x160m estate, 5 floors + Roof + B1/B2, 86 rooms, 12 openable secret doors (8 GLB + 4 procedural), 3 keys).
// Shared between browser (full/index.html) and Node.js (full/tests.mjs) — no DOM or Three.js dependencies.

export const PLAYER_RADIUS = 0.35;
export const EYE_HEIGHT = 1.65;
export const BODY_LOW_OFFSET = 0.35;
export const BODY_HIGH_OFFSET = 1.65;

export const DIFFICULTY_DURATIONS = Object.freeze({
  normal: 180, // 3 minutes
  hard: 120,   // 2 minutes
});
export const LOOP_DURATION = DIFFICULTY_DURATIONS.normal;

export const WALK_SPEED = 4.6;
export const SPRINT_SPEED = 8.4;
export const MAX_SUBSTEP = 0.08; // <= 0.1m anti-tunneling substep
export const SPAWN_POS = Object.freeze([0.0, -72.0, 0.0]);
export const WORLD_BOUNDS = Object.freeze({
  minX: -108.2,
  maxX: 108.2,
  minY: -78.2,
  maxY: 78.2,
});
export const SAVE_KEY = 'mega_building_full_save_v1';

export const SECRET_DOOR_IDS = Object.freeze([
  'SecretDoor_01_Fireplace',
  'SecretDoor_02_Painting',
  'SecretDoor_03_Bookcase',
  'SecretDoor_04_Fireplace',
  'SecretDoor_05_Bookcase',
  'SecretDoor_06_Painting',
  'SecretDoor_07_RoofTurret',
  'SecretDoor_08_CryptWall',
  'SecretDoor_09_HelixMezzA',
  'SecretDoor_10_HelixMezzB',
  'SecretDoor_11_CellarCaskWall',
  'SecretDoor_12_AbyssRuneWall',
]);

export const KEY_IDS = Object.freeze([
  'Key_01_Secret',
  'Key_02_HighTower',
  'Key_03_Abyss',
]);

export const SECRET_DOOR_TAG_MAP = Object.freeze({
  secret_door_01: 'SecretDoor_01_Fireplace',
  secret_door_02: 'SecretDoor_02_Painting',
  secret_door_03: 'SecretDoor_03_Bookcase',
  secret_door_04: 'SecretDoor_04_Fireplace',
  secret_door_05: 'SecretDoor_05_Bookcase',
  secret_door_06: 'SecretDoor_06_Painting',
  secret_door_07: 'SecretDoor_07_RoofTurret',
  secret_door_08: 'SecretDoor_08_CryptWall',
  secret_door_09: 'SecretDoor_09_HelixMezzA',
  secret_door_10: 'SecretDoor_10_HelixMezzB',
  secret_door_11: 'SecretDoor_11_CellarCaskWall',
  secret_door_12: 'SecretDoor_12_AbyssRuneWall',
});

export const CLUE_IDS = Object.freeze([
  'secret_found',
  'keys_knowledge',
  'iron_gate_b1',
  'escape_gate_b2',
]);

// Coordinate transforms: modelling (X east, Y north, Z up) <-> Three/glTF (x=X, y=Z, z=-Y)
export function modelToThree(p) {
  return [p[0], p[2], -p[1]];
}

export function threeToModel(p) {
  return [p[0], -p[2], p[1]];
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

export function getLoopDuration(settingsOrDiff) {
  const diff = typeof settingsOrDiff === 'string'
    ? settingsOrDiff
    : settingsOrDiff?.difficulty;
  return diff === 'hard' ? DIFFICULTY_DURATIONS.hard : DIFFICULTY_DURATIONS.normal;
}

export function createDefaultSettings() {
  return {
    volume: 0.75,
    sensitivity: 1.0,
    muted: false,
    flashlightDefault: true,
    difficulty: 'normal', // 'normal' (180s) | 'hard' (120s)
  };
}

function dedupList(arr, allowed) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const item of arr) {
    if (allowed.includes(item) && !out.includes(item)) out.push(item);
  }
  return out;
}

export function createGameState(savedKnowledge = null) {
  const st = createGameStateBase(savedKnowledge);
  applyRelicEffects(st);
  return st;
}

function createGameStateBase(savedKnowledge = null) {
  const k = savedKnowledge && typeof savedKnowledge === 'object' ? savedKnowledge : {};
  const mk = k.mechanismKnowledge && typeof k.mechanismKnowledge === 'object'
    ? k.mechanismKnowledge
    : {};
  return {
    x: SPAWN_POS[0],
    y: SPAWN_POS[1],
    z: SPAWN_POS[2],
    yaw: 0, // 0 faces +Y (North, toward full palace facade)
    pitch: 0,
    loopTime: 0,
    loopCount: 0,
    // Per-loop transient state (CLEARED on resetLoop)
    keys: [],               // collected key IDs in current loop
    openDoors: [],          // opened secret door IDs in current loop
    ironGateB1Open: false,
    escapeGateB2Open: false,
    completed: false,
    gateShakeTimer: 0,
    ...createBatch1Transient(0),
    // Persistent across loops & localStorage saves (KEPT on resetLoop)
    discoveredSecrets: dedupList(k.discoveredSecrets, SECRET_DOOR_IDS),
    clueNotes: dedupList(k.clueNotes, CLUE_IDS),
    knownKeys: dedupList(k.knownKeys, KEY_IDS),
    caughtCount: Math.max(0, Math.floor(Number(k.caughtCount) || 0)),
    diaries: dedupList(k.diaries, DIARY_IDS),
    relics: dedupList(k.relics, RELIC_IDS),
    totalTime: Math.max(0, Number(k.totalTime) || 0),
    mechanismKnowledge: {
      secretDoors: Boolean(mk.secretDoors),
      ironGateB1: Boolean(mk.ironGateB1),
      escapeGateB2: Boolean(mk.escapeGateB2),
    },
  };
}

export function hasAllKeys(state) {
  return KEY_IDS.every((id) => state.keys.includes(id));
}

export function resetLoop(state) {
  // KEEP: discoveredSecrets, clueNotes, knownKeys, mechanismKnowledge
  // CLEAR: keys, openDoors, ironGateB1Open, escapeGateB2Open, completed, position/yaw/pitch/loopTime
  state.x = SPAWN_POS[0];
  state.y = SPAWN_POS[1];
  state.z = SPAWN_POS[2];
  state.yaw = 0;
  state.pitch = 0;
  state.loopTime = 0;
  state.loopCount = (state.loopCount || 0) + 1;
  state.keys = [];
  state.openDoors = [];
  state.ironGateB1Open = false;
  state.escapeGateB2Open = false;
  state.completed = false;
  state.gateShakeTimer = 0;
  Object.assign(state, createBatch1Transient(state.loopCount));
  applyRelicEffects(state);
  return state;
}

export function serializeSave(state, settings) {
  const s = settings || createDefaultSettings();
  const payload = {
    version: 1,
    settings: {
      volume: clamp(Number.isFinite(s.volume) ? s.volume : 0.75, 0, 1),
      sensitivity: clamp(Number.isFinite(s.sensitivity) ? s.sensitivity : 1.0, 0.2, 3.0),
      muted: Boolean(s.muted),
      flashlightDefault: s.flashlightDefault !== undefined ? Boolean(s.flashlightDefault) : true,
      difficulty: s.difficulty === 'hard' ? 'hard' : 'normal',
    },
    knowledge: {
      discoveredSecrets: dedupList(state?.discoveredSecrets, SECRET_DOOR_IDS),
      clueNotes: dedupList(state?.clueNotes, CLUE_IDS),
      knownKeys: dedupList(state?.knownKeys, KEY_IDS),
      caughtCount: Math.max(0, Math.floor(Number(state?.caughtCount) || 0)),
      diaries: dedupList(state?.diaries, DIARY_IDS),
      relics: dedupList(state?.relics, RELIC_IDS),
      totalTime: Math.max(0, Math.round(Number(state?.totalTime) || 0)),
      mechanismKnowledge: {
        secretDoors: Boolean(state?.mechanismKnowledge?.secretDoors),
        ironGateB1: Boolean(state?.mechanismKnowledge?.ironGateB1),
        escapeGateB2: Boolean(state?.mechanismKnowledge?.escapeGateB2),
      },
    },
  };
  return JSON.stringify(payload);
}

export function deserializeSave(raw) {
  const defaults = {
    settings: createDefaultSettings(),
    knowledge: {
      discoveredSecrets: [],
      clueNotes: [],
      knownKeys: [],
      caughtCount: 0, diaries: [], relics: [], totalTime: 0,
      mechanismKnowledge: { secretDoors: false, ironGateB1: false, escapeGateB2: false },
    },
  };
  if (!raw || typeof raw !== 'string') return defaults;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return defaults;
    const s = data.settings || {};
    const k = data.knowledge || {};
    const mk = k.mechanismKnowledge || {};
    return {
      settings: {
        volume: clamp(typeof s.volume === 'number' && Number.isFinite(s.volume) ? s.volume : 0.75, 0, 1),
        sensitivity: clamp(typeof s.sensitivity === 'number' && Number.isFinite(s.sensitivity) ? s.sensitivity : 1.0, 0.2, 3.0),
        muted: Boolean(s.muted),
        flashlightDefault: typeof s.flashlightDefault === 'boolean' ? s.flashlightDefault : true,
        difficulty: s.difficulty === 'hard' ? 'hard' : 'normal',
      },
      knowledge: {
        discoveredSecrets: dedupList(k.discoveredSecrets, SECRET_DOOR_IDS),
        clueNotes: dedupList(k.clueNotes, CLUE_IDS),
        knownKeys: dedupList(k.knownKeys, KEY_IDS),
        caughtCount: Math.max(0, Math.floor(Number(k.caughtCount) || 0)),
        diaries: dedupList(k.diaries, DIARY_IDS),
        relics: dedupList(k.relics, RELIC_IDS),
        totalTime: Math.max(0, Number(k.totalTime) || 0),
        mechanismKnowledge: {
          secretDoors: Boolean(mk.secretDoors),
          ironGateB1: Boolean(mk.ironGateB1),
          escapeGateB2: Boolean(mk.escapeGateB2),
        },
      },
    };
  } catch {
    return defaults;
  }
}

export function saveToStorage(storage, state, settings) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  try {
    storage.setItem(SAVE_KEY, serializeSave(state, settings));
    return true;
  } catch {
    return false;
  }
}

export function loadFromStorage(storage) {
  if (!storage || typeof storage.getItem !== 'function') return deserializeSave(null);
  try {
    return deserializeSave(storage.getItem(SAVE_KEY));
  } catch {
    return deserializeSave(null);
  }
}

export function isBoxActive(box, state) {
  const tag = box[6];
  if (!tag) return true;
  if (tag === 'Boundary_South_IronGate') return false; // Open passage through south forecourt gate
  if (tag === 'iron_gate_b1' && state.ironGateB1Open) return false;
  if (tag === 'escape_gate_b2' && state.escapeGateB2Open) return false;
  if (MAGIC_DOOR_TAGS[tag] && (state.magicOpen || []).includes(MAGIC_DOOR_TAGS[tag])) return false;
  if (tag === 'b1_water_gate' && isWaterGateOpen(state)) return false;
  if (tag === 'freeze_gear_gate' && (state.frozen || []).includes('gear_gate')) return false;
  const doorId = SECRET_DOOR_TAG_MAP[tag];
  if (doorId && state.openDoors.includes(doorId)) return false;
  return true;
}

// Analytic & tabular surface height query at modelling (x, y) near current feetZ.
export const ICE_SLAB_HEIGHT = 0.14;

export function surfaceAt(x, y, feetZ, colliders, state = null) {
  let nearH = null;
  let hasLowerSurface = false;
  const minH = feetZ - 0.85;
  const maxH = feetZ + 0.72;

  const wt = FREEZE_TARGETS[0];
  const inWaterZone = wt && wt.ice && x >= wt.ice[0] && x <= wt.ice[2] && y >= wt.ice[1] && y <= wt.ice[3];
  const waterFrozen = Boolean(state && (state.frozen || []).includes('b1_water_platform'));
  const waterOpen = state ? isWaterGateOpen(state) : true;

  if (inWaterZone && waterFrozen) {
    const iceH = wt.ice[4] + ICE_SLAB_HEIGHT;
    if (iceH >= minH && iceH <= maxH) {
      nearH = iceH;
    } else if (iceH < minH) {
      hasLowerSurface = true;
    }
  }

  const grounds = colliders.grounds || [];
  for (let i = 0; i < grounds.length; i++) {
    const g = grounds[i];
    if (x >= g[0] && x <= g[2] && y >= g[1] && y <= g[3]) {
      const h = g[4];
      if (inWaterZone && !waterOpen && Math.abs(h - wt.ice[4]) < 0.35) {
        hasLowerSurface = true;
        continue;
      }
      if (h >= minH && h <= maxH) {
        if (nearH === null || h > nearH) nearH = h;
      } else if (h < minH) {
        hasLowerSurface = true;
      }
    }
  }

  const stairs = colliders.stairs || [];
  for (let i = 0; i < stairs.length; i++) {
    const s = stairs[i];
    const xmin = Math.min(s.x0, s.x1);
    const xmax = Math.max(s.x0, s.x1);
    if (x >= xmin && x <= xmax && y >= s.y0 && y <= s.y1) {
      const t = clamp((x - s.x0) / (s.x1 - s.x0), 0, 1);
      const h = s.z0 + (s.z1 - s.z0) * t;
      if (h >= minH && h <= maxH) {
        if (nearH === null || h > nearH) nearH = h;
      } else if (h < minH) {
        hasLowerSurface = true;
      }
    }
  }

  const helixes = colliders.helix || [];
  for (let i = 0; i < helixes.length; i++) {
    const hx = helixes[i];
    if (hx.walkable === false) continue;
    const dx = x - hx.center[0];
    const dy = y - hx.center[1];
    const r = Math.hypot(dx, dy);
    if (r >= hx.rmin && r <= hx.rmax) {
      const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      const rawRel = hx.dir === 'cw' ? (hx.phase_deg - deg) : (deg - hx.phase_deg);
      const span = 360 * (hx.turns || 1);
      const rel = ((rawRel % span) + span) % span;
      const t = rel / span;
      const steps = hx.steps || 28;
      const h = hx.z0 + (Math.ceil(t * steps) * hx.rise) / steps;
      if (h >= minH && h <= maxH) {
        if (nearH === null || h > nearH) nearH = h;
      } else if (h < minH) {
        hasLowerSurface = true;
      }
    }
  }

  return { nearH, hasLowerSurface };
}

// Resolve horizontal collisions against AABB boxes and circular cylinders with wall sliding.
export function resolveCollisions(pos, state, colliders, radius = PLAYER_RADIUS) {
  const boxes = colliders.boxes || [];
  const circles = colliders.circles || [];
  const r2 = radius * radius;
  const zLow = pos.z + BODY_LOW_OFFSET;
  const zHigh = pos.z + BODY_HIGH_OFFSET;

  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (!isBoxActive(b, state)) continue;
      const x0 = b[0], y0 = b[1], x1 = b[2], y1 = b[3], z0 = b[4], z1 = b[5];
      if (zLow >= z1 || zHigh <= z0) continue;

      const cx = pos.x < x0 ? x0 : (pos.x > x1 ? x1 : pos.x);
      const cy = pos.y < y0 ? y0 : (pos.y > y1 ? y1 : pos.y);
      const dx = pos.x - cx;
      const dy = pos.y - cy;
      const d2 = dx * dx + dy * dy;

      if (d2 < r2) {
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2);
          pos.x = cx + (dx / d) * radius;
          pos.y = cy + (dy / d) * radius;
        } else {
          const dl = pos.x - x0;
          const dr = x1 - pos.x;
          const ds = pos.y - y0;
          const dn = y1 - pos.y;
          const m = Math.min(dl, dr, ds, dn);
          if (m === dl) pos.x = x0 - radius;
          else if (m === dr) pos.x = x1 + radius;
          else if (m === ds) pos.y = y0 - radius;
          else pos.y = y1 + radius;
        }
      }
    }

    for (let i = 0; i < circles.length; i++) {
      const c = circles[i];
      const cx = c[0], cy = c[1], cr = c[2], z0 = c[3], z1 = c[4];
      if (zLow >= z1 || zHigh <= z0) continue;

      const rr = cr + radius;
      const dx = pos.x - cx;
      const dy = pos.y - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 < rr * rr) {
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2);
          pos.x = cx + (dx / d) * rr;
          pos.y = cy + (dy / d) * rr;
        } else {
          pos.y = cy + rr;
        }
      }
    }

    // Keep player inside spiral outer railing on closed steps
    const helixes = colliders.helix || [];
    for (let i = 0; i < helixes.length; i++) {
      const hx = helixes[i];
      const dx = pos.x - hx.center[0];
      const dy = pos.y - hx.center[1];
      const r = Math.hypot(dx, dy);
      if (r > hx.rmin && r < hx.rmax + radius) {
        const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
        const rel = (((deg - hx.phase_deg) % 360) + 360) % 360;
        const steps = hx.steps || 28;
        const stepIdx = Math.min(steps - 1, Math.floor((rel / 360) * steps));
        const openSteps = hx.outer_rail_open_steps || [];
        if (!openSteps.includes(stepIdx)) {
          const stepZ = hx.z0 + ((stepIdx + 1) * hx.rise) / steps;
          if (Math.abs(pos.z - stepZ) <= 0.45 && r > hx.rmax - radius) {
            const targetR = hx.rmax - radius;
            pos.x = hx.center[0] + (dx / r) * targetR;
            pos.y = hx.center[1] + (dy / r) * targetR;
          }
        }
      }
    }

    pos.x = clamp(pos.x, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX);
    pos.y = clamp(pos.y, WORLD_BOUNDS.minY, WORLD_BOUNDS.maxY);
  }
}

export function minWallDistance(state, colliders) {
  const boxes = colliders.boxes || [];
  const zLow = state.z + BODY_LOW_OFFSET;
  const zHigh = state.z + BODY_HIGH_OFFSET;
  let minDist = Infinity;

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (!isBoxActive(b, state)) continue;
    const x0 = b[0], y0 = b[1], x1 = b[2], y1 = b[3], z0 = b[4], z1 = b[5];
    if (zLow >= z1 || zHigh <= z0) continue;

    if (state.x >= x0 && state.x <= x1 && state.y >= y0 && state.y <= y1) {
      const inside = -Math.min(state.x - x0, x1 - state.x, state.y - y0, y1 - state.y);
      if (inside < minDist) minDist = inside;
    } else {
      const cx = clamp(state.x, x0, x1);
      const cy = clamp(state.y, y0, y1);
      const d = Math.hypot(state.x - cx, state.y - cy);
      if (d < minDist) minDist = d;
    }
  }
  return minDist;
}

function addUnique(arr, id) {
  if (!arr.includes(id)) {
    arr.push(id);
    return true;
  }
  return false;
}

export function updateClueDiscovery(state, colliders) {
  let changed = false;
  const inter = colliders.interact || {};

  // Proximity discovery for gates and keys
  if (inter.IronGate_B1) {
    const p = inter.IronGate_B1.p;
    if (Math.hypot(state.x - p[0], state.y - p[1]) <= 3.5 && Math.abs(state.z - p[2]) <= 1.8) {
      if (addUnique(state.clueNotes, 'iron_gate_b1')) changed = true;
      if (!state.mechanismKnowledge.ironGateB1) {
        state.mechanismKnowledge.ironGateB1 = true;
        changed = true;
      }
    }
  }

  if (inter.EscapeGate_B2) {
    const p = inter.EscapeGate_B2.p;
    if (Math.hypot(state.x - p[0], state.y - p[1]) <= 4.0 && Math.abs(state.z - p[2]) <= 1.8) {
      if (addUnique(state.clueNotes, 'escape_gate_b2')) changed = true;
      if (!state.mechanismKnowledge.escapeGateB2) {
        state.mechanismKnowledge.escapeGateB2 = true;
        changed = true;
      }
    }
  }

  for (const keyId of KEY_IDS) {
    const spec = inter[keyId];
    if (!spec) continue;
    const p = spec.p;
    if (Math.hypot(state.x - p[0], state.y - p[1]) <= 3.5 && Math.abs(state.z - (p[2] - 0.98)) <= 1.8) {
      if (addUnique(state.knownKeys, keyId)) changed = true;
      if (addUnique(state.clueNotes, 'keys_knowledge')) changed = true;
    }
  }

  return changed;
}

export function checkVictoryZone(state, colliders) {
  if (state.completed) return false;
  const ep = colliders.interact?.EscapePoint_B2;
  const p = ep?.p || [0, 33.5, -9.2];
  const r = ep?.radius || 2.2;
  if (
    state.escapeGateB2Open &&
    hasAllKeys(state) &&
    Math.hypot(state.x - p[0], state.y - p[1]) <= r &&
    Math.abs(state.z - p[2]) <= 1.8
  ) {
    state.completed = true;
    return true;
  }
  return false;
}

function trySingleSubstepAxis(prevX, prevY, prevZ, candX, candY, state, colliders) {
  const pos = {
    x: clamp(candX, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX),
    y: clamp(candY, WORLD_BOUNDS.minY, WORLD_BOUNDS.maxY),
    z: prevZ,
  };
  resolveCollisions(pos, state, colliders);
  const surf = surfaceAt(pos.x, pos.y, prevZ, colliders, state);
  if (surf.nearH !== null) {
    pos.z = surf.nearH;
    resolveCollisions(pos, state, colliders);
    return pos;
  }
  if (!surf.hasLowerSurface) {
    // Doorway seam / threshold without direct slab: preserve current Z (anti-fall)
    return pos;
  }
  return null; // Blocked by unguarded drop ledge
}

// Shared physics step with <= MAX_SUBSTEP (0.08m <= 0.1m) anti-tunneling sub-stepping.
export function stepPhysics(state, colliders, dt, dx, dy) {
  if (state.gateShakeTimer > 0) {
    state.gateShakeTimer = Math.max(0, state.gateShakeTimer - dt);
  }

  const dist = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(dist / MAX_SUBSTEP));
  const stepDx = dx / steps;
  const stepDy = dy / steps;

  for (let s = 0; s < steps; s++) {
    const prevX = state.x;
    const prevY = state.y;
    const prevZ = state.z;

    let accepted = trySingleSubstepAxis(prevX, prevY, prevZ, prevX + stepDx, prevY + stepDy, state, colliders);
    if (!accepted) {
      accepted =
        trySingleSubstepAxis(prevX, prevY, prevZ, prevX + stepDx, prevY, state, colliders) ||
        trySingleSubstepAxis(prevX, prevY, prevZ, prevX, prevY + stepDy, state, colliders);
    }
    if (accepted) {
      state.x = accepted.x;
      state.y = accepted.y;
      state.z = accepted.z;
    }
  }

  const clueAdded = updateClueDiscovery(state, colliders);
  const justCompleted = checkVictoryZone(state, colliders);
  return { clueAdded, justCompleted };
}

// Player input wrapper: advances loop clock (normal 180s / hard 120s) & converts WASD/joystick relative to yaw.
export function stepPlayerInput(state, colliders, dt, input = {}, loopDuration = LOOP_DURATION) {
  const safeDt = Math.min(Math.max(dt, 0), 0.1);
  if (state.completed) {
    return { loopExpired: false, clueAdded: false, justCompleted: false, movedDist: 0 };
  }

  state.loopTime += safeDt;
  if (state.loopTime >= loopDuration) {
    return { loopExpired: true, clueAdded: false, justCompleted: false, movedDist: 0 };
  }

  let fwd = Number(input.forward) || 0;
  let right = Number(input.right) || 0;
  const mag = Math.hypot(fwd, right);
  if (mag > 1) {
    fwd /= mag;
    right /= mag;
  }

  const canSprint = input.sprint && !(input.useStamina && state.exhausted);
  const speed = (canSprint ? SPRINT_SPEED : WALK_SPEED) * (state.speedMul || 1) * (state.rockStun > 0 ? 0.4 : 1);
  const fx = -Math.sin(state.yaw);
  const fy = Math.cos(state.yaw);
  const rx = Math.cos(state.yaw);
  const ry = Math.sin(state.yaw);

  const dx = (fx * fwd + rx * right) * speed * safeDt;
  const dy = (fy * fwd + ry * right) * speed * safeDt;
  const x0 = state.x;
  const y0 = state.y;

  const res = stepPhysics(state, colliders, safeDt, dx, dy);
  const movedDist = Math.hypot(state.x - x0, state.y - y0);
  return {
    loopExpired: false,
    clueAdded: res.clueAdded,
    justCompleted: res.justCompleted,
    movedDist,
  };
}

export function getNearbyInteractable(state, colliders) {
  const inter = colliders.interact || {};
  const candidates = [];

  for (const doorId of SECRET_DOOR_IDS) {
    if (state.openDoors.includes(doorId)) continue;
    const spec = inter[doorId];
    if (!spec) continue;
    const p = spec.p;
    const d = Math.hypot(state.x - p[0], state.y - p[1]);
    if (d <= 2.6 && Math.abs(state.z - p[2]) <= 1.9) {
      candidates.push({ id: doorId, type: 'secret_door', icon: 'hand', dist: d });
    }
  }

  for (const keyId of KEY_IDS) {
    if (state.keys.includes(keyId)) continue;
    const spec = inter[keyId];
    if (!spec) continue;
    const p = spec.p;
    const d = Math.hypot(state.x - p[0], state.y - p[1]);
    if (d <= 2.6 && Math.abs(state.z - (p[2] - 0.98)) <= 2.1) {
      candidates.push({ id: keyId, type: 'key', icon: 'key', dist: d });
    }
  }

  if (!state.ironGateB1Open && inter.IronGate_B1) {
    const p = inter.IronGate_B1.p;
    const d = Math.hypot(state.x - p[0], state.y - p[1]);
    if (d <= 2.8 && Math.abs(state.z - p[2]) <= 2.0) {
      candidates.push({ id: 'IronGate_B1', type: 'iron_gate', icon: 'unlock', dist: d });
    }
  }

  if (!state.escapeGateB2Open && inter.EscapeGate_B2) {
    const p = inter.EscapeGate_B2.p;
    const d = Math.hypot(state.x - p[0], state.y - p[1]);
    if (d <= 3.0 && Math.abs(state.z - p[2]) <= 2.0) {
      candidates.push({
        id: 'EscapeGate_B2',
        type: 'escape_gate',
        icon: hasAllKeys(state) ? 'unlock' : 'lock',
        dist: d,
      });
    }
  }

  if (!candidates.length) return null;
  candidates.sort((a, b) => a.dist - b.dist);
  return candidates[0];
}

export function interact(state, colliders) {
  const target = getNearbyInteractable(state, colliders);
  if (!target) return { ok: false, id: null, sound: null };

  if (target.type === 'secret_door') {
    addUnique(state.openDoors, target.id);
    addUnique(state.discoveredSecrets, target.id);
    addUnique(state.clueNotes, 'secret_found');
    state.mechanismKnowledge.secretDoors = true;
    return { ok: true, id: target.id, type: 'secret_door', sound: 'bookcase' };
  }

  if (target.type === 'key') {
    addUnique(state.keys, target.id);
    addUnique(state.knownKeys, target.id);
    addUnique(state.clueNotes, 'keys_knowledge');
    return { ok: true, id: target.id, type: 'key', sound: 'key' };
  }

  if (target.type === 'iron_gate') {
    state.ironGateB1Open = true;
    addUnique(state.clueNotes, 'iron_gate_b1');
    state.mechanismKnowledge.ironGateB1 = true;
    return { ok: true, id: 'IronGate_B1', type: 'iron_gate', sound: 'gate_open' };
  }

  if (target.type === 'escape_gate') {
    addUnique(state.clueNotes, 'escape_gate_b2');
    state.mechanismKnowledge.escapeGateB2 = true;
    if (hasAllKeys(state)) {
      state.escapeGateB2Open = true;
      return { ok: true, id: 'EscapeGate_B2', type: 'escape_gate', sound: 'gate_open' };
    }
    state.gateShakeTimer = 0.45;
    return { ok: false, id: 'EscapeGate_B2', type: 'escape_gate', reason: 'missing_keys', sound: 'gate_locked' };
  }

  return { ok: false, id: null, sound: null };
}

// Interact with all nearby interactables in range (useful for autowalk testing where key+door share a waypoint).
export function interactAllNearby(state, colliders) {
  const results = [];
  for (let i = 0; i < 4; i++) {
    const r = interact(state, colliders);
    if (!r.id) break;
    results.push(r);
    if (!r.ok) break;
  }
  return results;
}

// --- Autowalk / Spot-Route Walkers (same stepPhysics engine) ---

export function walkWaypoints(state, colliders, waypoints, options = {}) {
  const dt = options.dt || 1 / 60;
  const speed = options.speed || SPRINT_SPEED;
  const arriveRadius = options.arriveRadius || 0.55;
  const maxTicksPerWp = options.maxTicksPerWp || 1800;
  const onWaypoint = typeof options.onWaypoint === 'function' ? options.onWaypoint : null;

  const report = [];
  let stuckAt = null;

  if (waypoints.length > 0 && options.teleportStart !== false) {
    const p0 = waypoints[0].p;
    state.x = p0[0];
    state.y = p0[1];
    state.z = p0[2];
    const s0 = surfaceAt(state.x, state.y, state.z, colliders, state);
    if (s0.nearH !== null) state.z = s0.nearH;
    if (onWaypoint) onWaypoint(state, waypoints[0], 0);
    report.push({
      index: 0,
      name: waypoints[0].name,
      target: p0,
      reached: true,
      arrivedAt: [Number(state.x.toFixed(3)), Number(state.y.toFixed(3)), Number(state.z.toFixed(3))],
      ticks: 0,
    });
  }

  for (let i = options.teleportStart === false ? 0 : 1; i < waypoints.length; i++) {
    const wp = waypoints[i];
    const [tx, ty, tz] = wp.p;
    let ticks = 0;
    let stallCounter = 0;
    let lastX = state.x;
    let lastY = state.y;

    while (ticks < maxTicksPerWp) {
      const dxGoal = tx - state.x;
      const dyGoal = ty - state.y;
      const distXY = Math.hypot(dxGoal, dyGoal);
      const distZ = Math.abs(tz - state.z);
      if (distXY <= arriveRadius && distZ <= 0.95) break;

      state.yaw = Math.atan2(-dxGoal, dyGoal);
      const stepLen = Math.min(distXY, speed * dt);
      const mx = distXY > 1e-6 ? (dxGoal / distXY) * stepLen : 0;
      const my = distXY > 1e-6 ? (dyGoal / distXY) * stepLen : 0;

      stepPhysics(state, colliders, dt, mx, my);
      ticks++;

      if (Math.hypot(state.x - lastX, state.y - lastY) < 0.0015) {
        stallCounter++;
        if (stallCounter > 60) break;
      } else {
        stallCounter = 0;
        lastX = state.x;
        lastY = state.y;
      }
    }

    const finalDistXY = Math.hypot(tx - state.x, ty - state.y);
    const finalDistZ = Math.abs(tz - state.z);
    const reached = finalDistXY <= arriveRadius + 0.15 && finalDistZ <= 1.05;
    const posSnap = [Number(state.x.toFixed(3)), Number(state.y.toFixed(3)), Number(state.z.toFixed(3))];

    report.push({
      index: i,
      name: wp.name,
      target: wp.p,
      reached,
      arrivedAt: posSnap,
      ticks,
    });

    if (!reached) {
      stuckAt = { index: i, name: wp.name, target: wp.p, pos: posSnap };
      break;
    }

    if (onWaypoint) onWaypoint(state, wp, i);
  }

  const reachedCount = report.filter((r) => r.reached).length;
  return {
    allReached: reachedCount === waypoints.length && stuckAt === null,
    reachedCount,
    total: waypoints.length,
    stuckAt,
    waypoints: report,
  };
}

// =====================================================================
// BATCH 1: ghosts, hide spots, magic (3 spells, mana, crystals, magic doors, freeze targets)
// All pure functions on `state` — no DOM. Ghosts are spectral (ignore walls, follow floor Z).
// =====================================================================

export const MAX_MANA = 100;
export const SPELLS = Object.freeze({
  1: { id: 'orb', cost: 20 },
  2: { id: 'freeze', cost: 25 },
  3: { id: 'unlock', cost: 40 },
});
export const ORB_DURATION = 25;
export const ORB_RADIUS = 10;
export const ORB_STUN = 4.5;
export const CRYSTAL_MANA = 35;
export const MANA_REGEN = 0.5; // per second (slow passive trickle)
export const CRYSTAL_PICK_RADIUS = 1.3;

export const GHOST_PATROL_SPEED = 2.2;
export const GHOST_CHASE_SPEED = 6.4; // > WALK 4.6, < SPRINT 8.4
export const GHOST_CHASE_RADIUS = 12;
export const GHOST_LOSE_RADIUS = 17;
export const GHOST_CATCH_RADIUS = 0.9;
export const GHOST_FROST_RADIUS = 8;
export const GHOST_Z_TOL = 2.6;
export const HIDE_RADIUS = 1.1;

// Base patrol routes (model coords): corridor F2, grand hall F1, crypt spine B1.
export const GHOST_BASE_ROUTES = Object.freeze([
  { id: 'Ghost_Corridor_F2', floor: 'F2', route: [[22, 30.75, 4.85], [33, 30.75, 4.85], [44, 30.75, 4.85], [33, 30.75, 4.85]] },
  { id: 'Ghost_Hall_F1', floor: 'F1', route: [[-6, -1.5, 0], [6, -1.5, 0], [6, 8, 0], [-6, 8, 0]] },
  { id: 'Ghost_Crypt_B1', floor: 'B1', route: [[-12, 13.8, -4.6], [-6, 13.8, -4.6], [0, 13.8, -4.6], [-6, 13.8, -4.6]] },
]);

// >= 6 hide spots (wardrobes / alcoves). Standing within HIDE_RADIUS hides the player.
export const HIDE_SPOTS = Object.freeze([
  { id: 'hide_f1_hall_w', p: [-7.5, -1.5, 0] },
  { id: 'hide_f1_hall_e', p: [7.5, 8.0, 0] },
  { id: 'hide_f2_corridor', p: [26, 31.5, 4.85] },
  { id: 'hide_f3_corridor', p: [30, 29.9, 9.55] },
  { id: 'hide_b1_spine', p: [-9, 13.8, -4.6] },
  { id: 'hide_b2_sanctum', p: [4, 20, -9.2] },
  { id: 'hide_roof_terrace', p: [4, -1.2, 23.3] },
]);

export const MAGIC_DOORS = Object.freeze([
  { id: 'MagicDoor_01', tag: 'magic_door_01', p: [-27.7, 30.8, 0], hinge: [-28.6, 29.2, 0], len: 1.8, h: 3.0 },
  { id: 'MagicDoor_02', tag: 'magic_door_02', p: [27.7, 30.8, 0], hinge: [26.8, 29.2, 0], len: 1.8, h: 3.0 },
]);
export const MAGIC_DOOR_TAGS = Object.freeze({ magic_door_01: 'MagicDoor_01', magic_door_02: 'MagicDoor_02' });

export const FREEZE_TARGETS = Object.freeze([
  { id: 'b1_water_platform', kind: 'water', p: [-9.25, 13.4, -4.6], range: 5, ice: [-10, 11.5, -8.5, 12.75, -4.6] },
  { id: 'gear_gate', kind: 'gear', p: [-63.6, -5.5, 0], range: 8 },
]);

// >= 8 mana crystals across all levels (+2 inside the warded rooms).
export const CRYSTALS = Object.freeze([
  { id: 'cr_f1_hall', p: [-4, 5, 0] },
  { id: 'cr_f2_corridor', p: [36, 30.75, 4.85] },
  { id: 'cr_f3_corridor', p: [36, 30.75, 9.55] },
  { id: 'cr_f4_corridor', p: [35, 30.75, 14.2] },
  { id: 'cr_roof', p: [-6, -1.2, 23.3] },
  { id: 'cr_b1_spine', p: [-6, 13.8, -4.6] },
  { id: 'cr_b2_sanctum', p: [0, 28, -9.2] },
  { id: 'cr_b2_west', p: [-8, 12, -9.2] },
  { id: 'cr_courtyard_s', p: [30, -20, 0] },
  { id: 'cr_shrine_w', p: [-27.7, 26.5, 0] },
  { id: 'cr_shrine_e', p: [24.3, 26.7, 0] },
]);

export function createGhosts(loopCount = 0) {
  return GHOST_BASE_ROUTES.map((g, gi) => {
    const n = g.route.length;
    const reverse = ((loopCount + gi) % 2) === 1;
    const rot = (loopCount * (gi + 1) + gi) % n;
    let route = g.route.map((p) => p.slice());
    if (reverse) route.reverse();
    route = route.slice(rot).concat(route.slice(0, rot));
    return {
      id: g.id, floor: g.floor, route, wi: 1 % n,
      x: route[0][0], y: route[0][1], z: route[0][2],
      mode: 'patrol', stun: 0, reverse, rot,
    };
  });
}

export function createBatch1Transient(loopCount = 0) {
  return {
    ghosts: createGhosts(loopCount),
    frost: 0, heartbeatRate: 1, caught: false, hidden: false,
    mana: MAX_MANA, maxMana: MAX_MANA,
    selectedSpell: 1, orbTimer: 0, spellFlash: 0,
    frozen: [], magicOpen: [], crystalsTaken: [],
    ...createExpansionTransient(loopCount),
  };
}

export function isHidden(state) {
  for (const h of HIDE_SPOTS) {
    if (Math.hypot(state.x - h.p[0], state.y - h.p[1]) <= HIDE_RADIUS && Math.abs(state.z - h.p[2]) <= 1.8) return true;
  }
  return false;
}

export function stepGhosts(state, dt, playerPos, opts = {}) {
  const [px, py, pz] = playerPos;
  const hidden = Boolean(opts.hidden);
  const speedMul = opts.speedMul || 1;
  state.hidden = hidden;
  let nearest = Infinity;
  let caught = false;

  for (const g of state.ghosts) {
    if (g.stun > 0) {
      g.stun = Math.max(0, g.stun - dt);
      if (g.stun === 0 && g.mode === 'repel') g.mode = 'patrol';
    }
    const dxp = px - g.x, dyp = py - g.y;
    const dist = Math.hypot(dxp, dyp);
    const sameLevel = Math.abs(pz - g.z) <= GHOST_Z_TOL;

    if (g.stun <= 0) {
      if (g.mode === 'chase') {
        if (hidden || !sameLevel || dist > GHOST_LOSE_RADIUS) g.mode = 'patrol';
      } else if (!hidden && sameLevel && dist <= GHOST_CHASE_RADIUS * (state.ghostSenseMul || 1)) {
        g.mode = 'chase';
      }
      let tx, ty, spd;
      if (g.mode === 'chase') {
        tx = px; ty = py; spd = GHOST_CHASE_SPEED * speedMul;
      } else {
        const wp = g.route[g.wi];
        tx = wp[0]; ty = wp[1]; spd = GHOST_PATROL_SPEED * speedMul;
        if (Math.hypot(tx - g.x, ty - g.y) < 0.4) {
          g.wi = (g.wi + 1) % g.route.length;
          g.z = g.route[g.wi][2];
        }
      }
      const d = Math.hypot(tx - g.x, ty - g.y);
      if (d > 1e-6) {
        const step = Math.min(d, spd * dt);
        g.x += ((tx - g.x) / d) * step;
        g.y += ((ty - g.y) / d) * step;
      }
    }

    if (sameLevel) {
      const d2 = Math.hypot(px - g.x, py - g.y);
      if (d2 < nearest) nearest = d2;
      if (d2 < GHOST_CATCH_RADIUS && !hidden && g.stun <= 0) caught = true;
    }
  }

  state.frost = nearest < GHOST_FROST_RADIUS ? clamp(1 - nearest / GHOST_FROST_RADIUS, 0, 1) : 0;
  state.heartbeatRate = 1 + 2.4 * state.frost; // beats per second
  if (caught && !state.caught) {
    state.caught = true;
    state.caughtCount = (state.caughtCount || 0) + 1;
  }
  return { caught: state.caught, frost: state.frost, heartbeatRate: state.heartbeatRate, nearest };
}

export function selectSpell(state, n) {
  if (SPELLS[n]) state.selectedSpell = n;
  return state.selectedSpell;
}

function facingDot(state, p) {
  const dx = p[0] - state.x, dy = p[1] - state.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return 1;
  return (-Math.sin(state.yaw) * dx + Math.cos(state.yaw) * dy) / d;
}

export function findFreezeTarget(state) {
  let best = null, bd = Infinity;
  for (const t of FREEZE_TARGETS) {
    if (state.frozen.includes(t.id)) continue;
    const d = Math.hypot(state.x - t.p[0], state.y - t.p[1]);
    if (d > t.range || Math.abs(state.z - t.p[2]) > 2.2) continue;
    if (d > 2.5 && facingDot(state, t.p) < 0.35) continue;
    if (d < bd) { bd = d; best = t; }
  }
  return best;
}

export function findMagicDoor(state) {
  let best = null, bd = Infinity;
  for (const m of MAGIC_DOORS) {
    if (state.magicOpen.includes(m.id)) continue;
    const d = Math.hypot(state.x - m.p[0], state.y - m.p[1]);
    if (d > 5 || Math.abs(state.z - m.p[2]) > 2.2) continue;
    if (d > 2.5 && facingDot(state, m.p) < 0.35) continue;
    if (d < bd) { bd = d; best = m; }
  }
  return best;
}

export function castSpell(state, colliders, spellNo = state.selectedSpell) {
  const sp = SPELLS[spellNo];
  if (!sp) return { ok: false, reason: 'bad_spell', sound: null };
  if (state.mana < sp.cost) {
    state.spellFlash = 0.45;
    return { ok: false, spell: sp.id, reason: 'no_mana', sound: 'spell_fail' };
  }
  if (sp.id === 'orb') {
    state.mana -= sp.cost;
    state.orbTimer = ORB_DURATION;
    let repelled = 0;
    for (const g of state.ghosts) {
      const d = Math.hypot(g.x - state.x, g.y - state.y);
      if (d <= ORB_RADIUS && Math.abs(g.z - state.z) <= GHOST_Z_TOL) {
        g.stun = ORB_STUN; g.mode = 'repel'; repelled++;
        if (d > 1e-6) {
          g.x += ((g.x - state.x) / d) * 3;
          g.y += ((g.y - state.y) / d) * 3;
        } else {
          g.x += 3;
        }
      }
    }
    return { ok: true, spell: 'orb', repelled, sound: 'spell_orb' };
  }
  if (sp.id === 'freeze') {
    const t = findFreezeTarget(state);
    if (!t) return { ok: false, spell: 'freeze', reason: 'no_target', sound: 'spell_fail_soft' };
    state.mana -= sp.cost;
    state.frozen.push(t.id);
    return { ok: true, spell: 'freeze', target: t.id, sound: 'spell_freeze' };
  }
  if (sp.id === 'unlock') {
    const m = findMagicDoor(state);
    if (!m) return { ok: false, spell: 'unlock', reason: 'no_target', sound: 'spell_fail_soft' };
    state.mana -= sp.cost;
    state.magicOpen.push(m.id);
    return { ok: true, spell: 'unlock', target: m.id, sound: 'spell_unlock' };
  }
  return { ok: false, reason: 'bad_spell', sound: null };
}

export function stepMagic(state, dt) {
  const picked = [];
  state.mana = Math.min(state.maxMana, state.mana + MANA_REGEN * dt);
  if (state.orbTimer > 0) state.orbTimer = Math.max(0, state.orbTimer - dt);
  if (state.spellFlash > 0) state.spellFlash = Math.max(0, state.spellFlash - dt);
  for (const c of CRYSTALS) {
    if (state.crystalsTaken.includes(c.id)) continue;
    if (Math.hypot(state.x - c.p[0], state.y - c.p[1]) <= CRYSTAL_PICK_RADIUS && Math.abs(state.z - c.p[2]) <= 2.0) {
      state.crystalsTaken.push(c.id);
      state.mana = Math.min(state.maxMana, state.mana + CRYSTAL_MANA);
      picked.push(c.id);
    }
  }
  return { picked };
}

// One call per frame from index.html: hide check, ghosts, magic.
export function stepWorld(state, dt, opts = {}) {
  const hidden = isHidden(state);
  const rage = state.eventId === 'ghost_rage' ? 1.3 : 1;
  const g = stepGhosts(state, dt, [state.x, state.y, state.z], { hidden, speedMul: (opts.ghostSpeedMul || 1) * rage });
  const m = stepMagic(state, dt);
  const ex = stepExpansion(state, dt, { torchOn: opts.torchOn, sprinting: opts.sprinting });
  return { ...g, picked: m.picked, hidden, events: ex };
}


// =====================================================================
// BATCH 2+3: puzzles, collectibles (diaries/relics), endings, traps, events, sanity/stamina, settlement.
// Pure functions on `state` (no DOM). Zero-text: clues are indices rendered as icons by index.html.
// =====================================================================

export const DIARY_COUNT = 20;
export const DIARY_PICK_RADIUS = 1.4;
export const DIARIES = Object.freeze([
  // F1
  { id: 'diary_01', p: [-16.9, 4.2, 0] }, { id: 'diary_02', p: [-11.5, 25.1, 0] }, { id: 'diary_03', p: [-68, -5.5, 0] },
  // F2
  { id: 'diary_04', p: [-14.9, 5.2, 4.85] }, { id: 'diary_05', p: [-27.2, 34.6, 4.85] }, { id: 'diary_06', p: [68, 12.5, 4.85] },
  // F3
  { id: 'diary_07', p: [-8.1, 5.2, 9.55] }, { id: 'diary_08', p: [27.2, 34.6, 9.55] },
  // F4 / F5
  { id: 'diary_09', p: [-11.5, 5.2, 14.2] }, { id: 'diary_10', p: [44.5, 34.6, 14.2] }, { id: 'diary_11', p: [-18, -1.5, 23.3] },
  // secret rooms
  { id: 'diary_12', p: [18.9, 0.7, 0] }, { id: 'diary_13', p: [18, 30.85, -4.6] }, { id: 'diary_14', p: [-17.7, 32.2, -4.6] }, { id: 'diary_15', p: [-18.3, 2.1, -9.2] },
  // basement
  { id: 'diary_16', p: [-12.4, 23.5, -4.6] }, { id: 'diary_17', p: [10.4, 11.95, -4.6] }, { id: 'diary_18', p: [12.4, 23.45, -4.6] },
  { id: 'diary_19', p: [-13.1, 16.15, -9.2] }, { id: 'diary_20', p: [0, 16.15, -9.2] },
]);
export const DIARY_IDS = Object.freeze(DIARIES.map((d) => d.id));

export const RELIC_IDS = Object.freeze(['relic_boots', 'relic_crystal', 'relic_hourglass', 'relic_lantern', 'relic_eye']);
// boots +15% speed | crystal +50 max mana | hourglass +30s loop | lantern sanity resistance | eye ghost sense radius x0.7
export const RELIC_EFFECTS = Object.freeze({ speedMul: 1.15, manaBonus: 50, timeBonus: 30, sanityResist: 0.5, ghostSenseMul: 0.7 });

// Puzzle objects (interact with E; zero colliders so autowalk is untouched)
export const RUNE_PILLARS = Object.freeze([[-1.5, 0.5, 0], [1.5, 0.5, 0], [-1.5, 3.0, 0], [1.5, 3.0, 0]]);
export const RUNE_CLUE = Object.freeze([0, 6.0, 0]);
export const CANDLES = Object.freeze([[24, 30.75, 4.85], [27, 30.75, 4.85], [30, 30.75, 4.85], [33, 30.75, 4.85], [36, 30.75, 4.85]]);
export const PAINTINGS = Object.freeze([[30, 30.75, 9.55], [33, 30.75, 9.55], [36, 30.75, 9.55]]);
export const CLOCK_DIAL = Object.freeze([-2, -1.2, 23.3]);
export const CLOCK_BELL = Object.freeze([2, -1.2, 23.3]);
export const VALVES = Object.freeze({ drain: [-3, 13.8, -4.6], fill: [-1, 13.8, -4.6] });
export const WATER_GATE_BOX = Object.freeze([-10.05, 11.5, -8.45, 12.75, -4.6, -1.5, 'b1_water_gate']);
export const PUZZLE_RELICS = Object.freeze({
  rune: { relic: 'relic_boots', p: [0, 1.7, 0] },
  candle: { relic: 'relic_crystal', p: [22.5, 30.75, 4.85] },
  painting: { relic: 'relic_hourglass', p: [28, 30.75, 9.55], door: 'SecretDoor_06_Painting' },
  clock: { relic: 'relic_lantern', p: [0, -1.2, 23.3], door: 'SecretDoor_07_RoofTurret' },
  sluice: { relic: 'relic_eye', p: [-12.5, 9.5, -4.6] },
});
export const PUZZLE_IDS = Object.freeze(['rune', 'candle', 'painting', 'clock', 'sluice']);

export const LIGHT_SOURCES = Object.freeze([[0, 2, 0], [30, 30.75, 4.85], [33, 30.75, 9.55], [0, -1.2, 23.3], [-3, 13.8, -4.6], [0, 28, -9.2]]);
export const LIGHT_RADIUS = 6;
export const TRAPS = Object.freeze([
  { id: 'trap_f1', p: [-10.1, 4.2, 0] }, { id: 'trap_f2', p: [8.1, 5.4, 4.85] }, { id: 'trap_f3', p: [8.1, 3.2, 9.55] },
]);
export const TRAP_FALL_POS = Object.freeze([-3, 13.8, -4.6]);
export const TRAP_RADIUS = 0.9;
export const ROCKFALLS = Object.freeze([
  { id: 'rock_f2', z: 4.85, zone: [28, 29.9, 34, 31.7] }, { id: 'rock_f3', z: 9.55, zone: [28, 29.9, 34, 31.7] },
]);
export const ROCK_DELAY = 1.6;
export const ROCK_RADIUS = 1.5;
export const EVENT_IDS = Object.freeze(['blackout', 'early_bell', 'ghost_rage', 'fog']);
export const BAD_ENDING_CAUGHT = 5;
export const TOTAL_COLLECT = DIARY_COUNT + RELIC_IDS.length + 12;

function lcg(seed) {
  let s = (Math.floor(seed) * 2654435761 + 12345) >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
export function seededPermutation(n, seed) {
  const r = lcg(seed); const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export function eventForLoop(loopCount) {
  const perm = seededPermutation(4, Math.floor(loopCount / 4) + 3);
  return EVENT_IDS[perm[loopCount % 4]];
}

export function createExpansionTransient(loopCount = 0) {
  const rseq = seededPermutation(4, loopCount * 7 + 1);
  const corder = seededPermutation(5, loopCount * 5 + 2);
  const r = lcg(loopCount * 13 + 5);
  const angles = [0, 1, 2].map(() => 1 + Math.floor(r() * 3)); // 1..3 quarter-turns off
  const target = 1 + Math.floor(lcg(loopCount * 3 + 9)() * 11); // hour 1..11
  return {
    puzzles: {
      rune: { seq: rseq, progress: 0, solved: false, wrong: 0 },
      candle: { order: corder, progress: 0, lit: [], solved: false, wrong: 0 },
      painting: { angles, solved: false },
      clock: { target, hour: 12, solved: false, wrong: 0 },
      sluice: { level: 3, solved: false },
    },
    trapsTriggered: [], rocks: [], rocksTriggered: [], rockStun: 0,
    eventId: eventForLoop(loopCount), eventWarn: 6,
    sanity: 100, stamina: 1, exhausted: false, collapsed: false,
    ending: null, lastEvent: null, newRelic: null,
  };
}

export function applyRelicEffects(state) {
  const has = (id) => (state.relics || []).includes(id);
  state.speedMul = has('relic_boots') ? RELIC_EFFECTS.speedMul : 1;
  state.maxMana = MAX_MANA + (has('relic_crystal') ? RELIC_EFFECTS.manaBonus : 0);
  state.mana = Math.min(Math.max(state.mana, 0), state.maxMana);
  if (state.loopTime === 0) state.mana = state.maxMana;
  state.timeBonus = has('relic_hourglass') ? RELIC_EFFECTS.timeBonus : 0;
  state.sanityResist = has('relic_lantern') ? RELIC_EFFECTS.sanityResist : 1;
  state.ghostSenseMul = has('relic_eye') ? RELIC_EFFECTS.ghostSenseMul : 1;
  return state;
}

export function getEffectiveLoopDuration(state, base) {
  return base + (state.timeBonus || 0) - (state.eventId === 'early_bell' ? 30 : 0);
}

function near3(state, p, r = 1.5, zt = 1.6) {
  return Math.hypot(state.x - p[0], state.y - p[1]) <= r && Math.abs(state.z - p[2]) <= zt;
}

function solvePuzzle(state, id) {
  const pz = state.puzzles[id];
  pz.solved = true;
  const rw = PUZZLE_RELICS[id];
  if (rw.door && !state.openDoors.includes(rw.door)) {
    state.openDoors.push(rw.door);
    const sid = rw.door;
    if (SECRET_DOOR_IDS.includes(sid) && !state.discoveredSecrets.includes(sid)) state.discoveredSecrets.push(sid);
  }
  state.lastEvent = { type: 'puzzle_solved', id };
}

export function pressRune(state, i) {
  const pz = state.puzzles.rune;
  if (pz.solved || !(i >= 0 && i < 4)) return { ok: false, sound: null };
  if (pz.seq[pz.progress] === i) {
    pz.progress++;
    if (pz.progress >= 4) { solvePuzzle(state, 'rune'); return { ok: true, solved: true, sound: 'puzzle_ok' }; }
    return { ok: true, solved: false, sound: 'puzzle_step' };
  }
  pz.progress = 0; pz.wrong++;
  return { ok: false, wrong: true, sound: 'puzzle_bad' };
}

export function lightCandle(state, i) {
  const pz = state.puzzles.candle;
  if (pz.solved || !(i >= 0 && i < 5) || pz.lit.includes(i)) return { ok: false, sound: null };
  if (pz.order[pz.progress] === i) {
    pz.progress++; pz.lit.push(i);
    if (pz.progress >= 5) { solvePuzzle(state, 'candle'); return { ok: true, solved: true, sound: 'puzzle_ok' }; }
    return { ok: true, solved: false, sound: 'puzzle_step' };
  }
  pz.progress = 0; pz.lit = []; pz.wrong++; // wrong order snuffs all candles
  return { ok: false, wrong: true, sound: 'puzzle_bad' };
}

export function rotatePainting(state, i) {
  const pz = state.puzzles.painting;
  if (pz.solved || !(i >= 0 && i < 3)) return { ok: false, sound: null };
  pz.angles[i] = (pz.angles[i] + 1) % 4;
  if (pz.angles.every((a) => a === 0)) { solvePuzzle(state, 'painting'); return { ok: true, solved: true, sound: 'puzzle_ok' }; }
  return { ok: true, solved: false, sound: 'puzzle_step' };
}

export function clockAdvance(state) {
  const pz = state.puzzles.clock;
  if (pz.solved) return { ok: false, sound: null };
  pz.hour = (pz.hour % 12) + 1;
  return { ok: true, solved: false, sound: 'puzzle_step' };
}
export function clockBell(state) {
  const pz = state.puzzles.clock;
  if (pz.solved) return { ok: false, sound: null };
  if (pz.hour === pz.target) { solvePuzzle(state, 'clock'); return { ok: true, solved: true, sound: 'puzzle_ok' }; }
  pz.wrong++;
  return { ok: false, wrong: true, sound: 'puzzle_bad' };
}

export function turnValve(state, which) {
  const pz = state.puzzles.sluice;
  const d = which === 'drain' ? -1 : 1;
  const nl = clamp(pz.level + d, 0, 3);
  if (nl === pz.level) return { ok: false, sound: 'puzzle_bad' };
  pz.level = nl;
  if (nl === 0) { pz.solved = true; state.lastEvent = { type: 'puzzle_solved', id: 'sluice' }; return { ok: true, solved: true, sound: 'puzzle_ok' }; }
  pz.solved = false;
  return { ok: true, solved: false, sound: 'puzzle_step' };
}

export function isWaterGateOpen(state) {
  return (state.frozen || []).includes('b1_water_platform') || (state.puzzles && state.puzzles.sluice.level === 0);
}

// Nearest puzzle interactable: returns { kind, idx, icon, dist } or null.
export function getNearbyExpansion(state) {
  let best = null;
  const consider = (kind, idx, p, r, icon = 'hand') => {
    if (!near3(state, p, r)) return;
    const dist = Math.hypot(state.x - p[0], state.y - p[1]);
    if (!best || dist < best.dist) best = { kind, idx, icon, dist };
  };
  const pz = state.puzzles;
  if (!pz) return null;
  if (!pz.rune.solved) RUNE_PILLARS.forEach((p, i) => consider('rune', i, p, 1.3));
  if (!pz.candle.solved) CANDLES.forEach((p, i) => { if (!pz.candle.lit.includes(i)) consider('candle', i, p, 1.2); });
  if (!pz.painting.solved) PAINTINGS.forEach((p, i) => consider('painting', i, p, 1.2));
  if (!pz.clock.solved) { consider('clock_dial', 0, CLOCK_DIAL, 1.3); consider('clock_bell', 0, CLOCK_BELL, 1.3, 'unlock'); }
  if (!pz.sluice.solved) { consider('valve', 0, VALVES.drain, 1.0); consider('valve', 1, VALVES.fill, 1.0); }
  return best;
}

export function interactExpansion(state) {
  const n = getNearbyExpansion(state);
  if (!n) return { ok: false, handled: false };
  let r;
  if (n.kind === 'rune') r = pressRune(state, n.idx);
  else if (n.kind === 'candle') r = lightCandle(state, n.idx);
  else if (n.kind === 'painting') r = rotatePainting(state, n.idx);
  else if (n.kind === 'clock_dial') r = clockAdvance(state);
  else if (n.kind === 'clock_bell') r = clockBell(state);
  else r = turnValve(state, n.idx === 0 ? 'drain' : 'fill');
  return { ...r, handled: true, kind: n.kind, idx: n.idx };
}

export function computeEnding(state) {
  if ((state.caughtCount || 0) >= BAD_ENDING_CAUGHT) return 'bad';
  if (state.completed) return (state.relics || []).length >= RELIC_IDS.length ? 'true' : 'normal';
  return null;
}

export function collectionRate(state) {
  const n = (state.diaries || []).length + (state.relics || []).length + (state.discoveredSecrets || []).length;
  return Math.round((100 * n) / TOTAL_COLLECT);
}

export function computeAchievements(state) {
  return {
    allSecrets: (state.discoveredSecrets || []).length >= SECRET_DOOR_IDS.length,
    allDiaries: (state.diaries || []).length >= DIARY_COUNT,
    allRelics: (state.relics || []).length >= RELIC_IDS.length,
    noCaught: (state.caughtCount || 0) === 0,
    speedrun: state.completed === true && (state.loopCount || 0) === 0 && state.loopTime <= 120,
  };
}

export function computeSettlement(state) {
  const ending = computeEnding(state) || 'normal';
  const rate = collectionRate(state);
  const loops = (state.loopCount || 0) + 1;
  let score = rate + (ending === 'true' ? 15 : 0) - Math.min(30, (loops - 1) * 3) - (state.caughtCount || 0) * 4;
  if (ending === 'bad') score = Math.min(score, 40);
  const rating = score >= 90 ? 'S' : score >= 70 ? 'A' : score >= 45 ? 'B' : 'C';
  const ach = computeAchievements(state);
  return { ending, loops, totalTime: Math.round(state.totalTime || 0), collectRate: rate, rating, achievements: ach, achievementCount: Object.values(ach).filter(Boolean).length };
}

// After the ending screen is dismissed.
export function acknowledgeEnding(state) {
  if (computeEnding(state) === 'bad') state.caughtCount = 0;
  state.ending = null;
  return state;
}

export function stepExpansion(state, dt, opts = {}) {
  const evs = [];
  const torchOn = opts.torchOn !== false;
  state.totalTime = (state.totalTime || 0) + dt;
  if (state.eventWarn > 0) state.eventWarn = Math.max(0, state.eventWarn - dt);
  if (state.rockStun > 0) state.rockStun = Math.max(0, state.rockStun - dt);

  // diaries
  for (const d of DIARIES) {
    if (state.diaries.includes(d.id)) continue;
    if (near3(state, d.p, DIARY_PICK_RADIUS, 1.8)) { state.diaries.push(d.id); evs.push({ type: 'diary', id: d.id }); }
  }
  // relic pickup (only after the puzzle reward is available)
  for (const pid of PUZZLE_IDS) {
    const rw = PUZZLE_RELICS[pid];
    if (state.relics.includes(rw.relic)) continue;
    const ready = pid === 'sluice' ? isWaterGateOpen(state) : state.puzzles[pid].solved;
    if (ready && near3(state, rw.p, 1.7, 1.8)) {
      state.relics.push(rw.relic); state.newRelic = rw.relic; evs.push({ type: 'relic', id: rw.relic });
      applyRelicEffects(state);
    }
  }
  // traps
  for (const t of TRAPS) {
    if (state.trapsTriggered.includes(t.id)) continue;
    if (Math.hypot(state.x - t.p[0], state.y - t.p[1]) <= TRAP_RADIUS && Math.abs(state.z - t.p[2]) <= 0.7) {
      state.trapsTriggered.push(t.id);
      state.x = TRAP_FALL_POS[0]; state.y = TRAP_FALL_POS[1]; state.z = TRAP_FALL_POS[2];
      state.sanity = Math.max(0, state.sanity - 15);
      evs.push({ type: 'trap', id: t.id });
    }
  }
  // rockfall: zone entry arms a falling rock 2m ahead of you; step out of the marker before it lands
  for (const rf of ROCKFALLS) {
    const [x0, y0, x1, y1] = rf.zone;
    if (!state.rocksTriggered.includes(rf.id) && Math.abs(state.z - rf.z) <= 1.0 && state.x >= x0 && state.x <= x1 && state.y >= y0 && state.y <= y1) {
      state.rocksTriggered.push(rf.id);
      const fx = -Math.sin(state.yaw), fy = Math.cos(state.yaw);
      state.rocks.push({ id: rf.id, x: state.x + fx * 1, y: state.y + fy * 1, z: rf.z, t: ROCK_DELAY, landed: 0 });
      evs.push({ type: 'rock_warn', id: rf.id });
    }
  }
  for (const rk of state.rocks) {
    if (rk.t > 0) {
      rk.t -= dt;
      if (rk.t <= 0) {
        rk.t = 0; rk.landed = 1.5;
        if (Math.hypot(state.x - rk.x, state.y - rk.y) <= ROCK_RADIUS && Math.abs(state.z - rk.z) <= 1.5) {
          state.sanity = Math.max(0, state.sanity - 25); state.rockStun = 1.5; evs.push({ type: 'rock_hit', id: rk.id });
        } else evs.push({ type: 'rock_miss', id: rk.id });
      }
    } else if (rk.landed > 0) rk.landed = Math.max(0, rk.landed - dt);
  }
  state.rocks = state.rocks.filter((rk) => rk.t > 0 || rk.landed > 0);

  // sanity
  let lit = (state.orbTimer || 0) > 0;
  if (!lit) for (const p of LIGHT_SOURCES) { if (near3(state, p, LIGHT_RADIUS, 2.5)) { lit = true; break; } }
  const effTorch = torchOn && state.eventId !== 'blackout';
  if (lit) state.sanity = Math.min(100, state.sanity + 3 * dt);
  else {
    let drain = effTorch ? (state.z < -1.5 ? 0.25 : -0.3) : 0.9;
    if (drain > 0) drain *= state.sanityResist;
    state.sanity = clamp(state.sanity - drain * dt, 0, 100);
  }
  if (state.frost > 0) state.sanity = Math.max(0, state.sanity - 4 * state.frost * (state.sanityResist || 1) * dt);
  if (state.sanity <= 0 && !state.collapsed) { state.collapsed = true; evs.push({ type: 'collapse' }); }

  // stamina
  if (opts.sprinting && !state.exhausted) {
    state.stamina = Math.max(0, state.stamina - 0.2 * dt);
    if (state.stamina <= 0) state.exhausted = true;
  } else {
    state.stamina = Math.min(1, state.stamina + 0.18 * dt);
    if (state.exhausted && state.stamina >= 0.3) state.exhausted = false;
  }

  if (state.caught && computeEnding(state) === 'bad') state.ending = 'bad';
  return evs;
}
