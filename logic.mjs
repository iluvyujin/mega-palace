// Pure game logic & physics in modelling coordinates (X east, Y north, Z up).
// Shared between browser (index.html) and Node.js (tests.mjs) — no DOM or Three.js dependencies.

export const PLAYER_RADIUS = 0.35;
export const EYE_HEIGHT = 1.65;
export const BODY_LOW_OFFSET = 0.35;
export const BODY_HIGH_OFFSET = 1.65;
export const LOOP_DURATION = 180; // 3 minutes in seconds
export const WALK_SPEED = 4.2;
export const SPRINT_SPEED = 7.2;
export const MAX_SUBSTEP = 0.08; // <= 0.1m anti-tunneling substep
export const SPAWN_POS = Object.freeze([0.0, -33.0, 0.0]);
export const WORLD_BOUNDS = Object.freeze({
  minX: -27.5,
  maxX: 28.5,
  minY: -33.8,
  maxY: 17.2,
});
export const SAVE_KEY = 'mega_building_slice_save_v1';
export const CLUE_IDS = Object.freeze(['secret_room', 'key_pedestal', 'iron_gate']);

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

export function createDefaultSettings() {
  return {
    volume: 0.75,
    sensitivity: 1.0,
    muted: false,
    flashlightDefault: true,
  };
}

export function createGameState(savedKnowledge = null) {
  const k = savedKnowledge && typeof savedKnowledge === 'object' ? savedKnowledge : {};
  const clues = Array.isArray(k.clueNotes)
    ? k.clueNotes.filter((c, i, arr) => CLUE_IDS.includes(c) && arr.indexOf(c) === i)
    : [];
  const mk = k.mechanismKnowledge && typeof k.mechanismKnowledge === 'object'
    ? k.mechanismKnowledge
    : {};
  return {
    x: SPAWN_POS[0],
    y: SPAWN_POS[1],
    z: SPAWN_POS[2],
    yaw: 0, // 0 faces +Y (North)
    pitch: 0,
    loopTime: 0,
    loopCount: 0,
    // Per-loop transient flags (cleared on resetLoop)
    hasKey: false,
    secretDoorOpen: false,
    ironGateOpen: false,
    completed: false,
    gateShakeTimer: 0,
    // Persistent across loops
    secretDiscovered: Boolean(k.secretDiscovered),
    clueNotes: clues,
    mechanismKnowledge: {
      secretDoor: Boolean(mk.secretDoor),
      ironGate: Boolean(mk.ironGate),
    },
  };
}

export function resetLoop(state) {
  // Preserve: secretDiscovered, clueNotes, mechanismKnowledge
  // Clear: hasKey, secretDoorOpen, ironGateOpen, position/orientation, loop timer
  state.x = SPAWN_POS[0];
  state.y = SPAWN_POS[1];
  state.z = SPAWN_POS[2];
  state.yaw = 0;
  state.pitch = 0;
  state.loopTime = 0;
  state.loopCount = (state.loopCount || 0) + 1;
  state.hasKey = false;
  state.secretDoorOpen = false;
  state.ironGateOpen = false;
  state.completed = false;
  state.gateShakeTimer = 0;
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
    },
    knowledge: {
      secretDiscovered: Boolean(state?.secretDiscovered),
      clueNotes: Array.isArray(state?.clueNotes)
        ? state.clueNotes.filter((c, i, arr) => CLUE_IDS.includes(c) && arr.indexOf(c) === i)
        : [],
      mechanismKnowledge: {
        secretDoor: Boolean(state?.mechanismKnowledge?.secretDoor),
        ironGate: Boolean(state?.mechanismKnowledge?.ironGate),
      },
    },
  };
  return JSON.stringify(payload);
}

export function deserializeSave(raw) {
  const defaults = {
    settings: createDefaultSettings(),
    knowledge: {
      secretDiscovered: false,
      clueNotes: [],
      mechanismKnowledge: { secretDoor: false, ironGate: false },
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
      },
      knowledge: {
        secretDiscovered: Boolean(k.secretDiscovered),
        clueNotes: Array.isArray(k.clueNotes)
          ? k.clueNotes.filter((c, i, arr) => CLUE_IDS.includes(c) && arr.indexOf(c) === i)
          : [],
        mechanismKnowledge: {
          secretDoor: Boolean(mk.secretDoor),
          ironGate: Boolean(mk.ironGate),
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
  if (tag === 'secret_door' && state.secretDoorOpen) return false;
  if (tag === 'iron_gate' && state.ironGateOpen) return false;
  return true;
}

// Analytic & tabular surface height query at modelling (x, y) near current feetZ.
export function surfaceAt(x, y, feetZ, colliders) {
  let nearH = null;
  let hasLowerSurface = false;
  const minH = feetZ - 0.65;
  const maxH = feetZ + 0.55;

  const grounds = colliders.grounds || [];
  for (let i = 0; i < grounds.length; i++) {
    const g = grounds[i];
    if (x >= g[0] && x <= g[2] && y >= g[1] && y <= g[3]) {
      const h = g[4];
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
          // Center inside AABB: push out along nearest face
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

    // Also guard spiral outer railing on closed steps so player stays on stairs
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
          // If player is standing on this helix step, keep inside outer rail (rmax - radius)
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

// Compute minimum center-to-box distance across all active vertically-overlapping boxes.
// Returns signed distance (>= PLAYER_RADIUS means zero penetration).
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

function addClue(state, clueId) {
  if (!CLUE_IDS.includes(clueId)) return false;
  if (!state.clueNotes.includes(clueId)) {
    state.clueNotes.push(clueId);
    return true;
  }
  return false;
}

export function updateClueDiscovery(state, colliders) {
  let changed = false;
  const inter = colliders.interact || {};

  // 1. Secret room / passage entered
  if (state.x > 22.1 && state.y >= 5.5 && state.y <= 14.5 && state.z > 4.0) {
    if (!state.secretDiscovered) {
      state.secretDiscovered = true;
      changed = true;
    }
    if (addClue(state, 'secret_room')) changed = true;
  }

  // 2. Key pedestal proximity
  const kp = inter.key?.p || [25.4, 10.0, 5.33];
  if (Math.hypot(state.x - kp[0], state.y - kp[1]) <= 3.2 && Math.abs(state.z - 4.7) < 1.5) {
    if (addClue(state, 'key_pedestal')) changed = true;
  }

  // 3. Underground iron gate proximity
  const gp = inter.iron_gate?.p || [-21.4, -8.0, -3.6];
  if (Math.hypot(state.x - gp[0], state.y - gp[1]) <= 3.0 && Math.abs(state.z - gp[2]) < 1.5) {
    if (addClue(state, 'iron_gate')) changed = true;
  }

  return changed;
}

export function checkVictoryZone(state) {
  // Cellar end zone around cellar_end [-26.0, -8.0, -3.6] (past cellar_mid [-24.5, -8.0, -3.6])
  if (
    !state.completed &&
    state.x <= -24.8 &&
    state.y >= -10.8 &&
    state.y <= -5.2 &&
    Math.abs(state.z - (-3.6)) < 1.0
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
  const surf = surfaceAt(pos.x, pos.y, prevZ, colliders);
  if (surf.nearH !== null) {
    pos.z = surf.nearH;
    resolveCollisions(pos, state, colliders);
    return pos;
  }
  if (!surf.hasLowerSurface) {
    // Doorway gap with no floor polygon directly underneath: preserve current Z (anti-fall)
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
      // Ledge guardrail sliding: try X only, then Y only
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
  const justCompleted = checkVictoryZone(state);
  return { clueAdded, justCompleted };
}

// Player input wrapper: advances 3-minute loop clock & converts WASD/joystick relative to yaw.
export function stepPlayerInput(state, colliders, dt, input = {}) {
  const safeDt = Math.min(Math.max(dt, 0), 0.1);
  if (state.completed) {
    return { loopExpired: false, clueAdded: false, justCompleted: false, movedDist: 0 };
  }

  state.loopTime += safeDt;
  if (state.loopTime >= LOOP_DURATION) {
    return { loopExpired: true, clueAdded: false, justCompleted: false, movedDist: 0 };
  }

  let fwd = Number(input.forward) || 0;
  let right = Number(input.right) || 0;
  const mag = Math.hypot(fwd, right);
  if (mag > 1) {
    fwd /= mag;
    right /= mag;
  }

  const speed = input.sprint ? SPRINT_SPEED : WALK_SPEED;
  // yaw=0 faces +Y (North); turning right decreases yaw (matches Three.js camera.rotation.y)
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

  if (!state.secretDoorOpen && inter.secret_door) {
    const p = inter.secret_door.p;
    const d = Math.hypot(state.x - p[0], state.y - p[1]);
    if (d <= 2.3 && Math.abs(state.z - p[2]) <= 1.6) {
      candidates.push({ id: 'secret_door', icon: 'hand', dist: d });
    }
  }

  if (!state.hasKey && inter.key) {
    const p = inter.key.p;
    const d = Math.hypot(state.x - p[0], state.y - p[1]);
    if (d <= 2.3 && Math.abs(state.z - 4.7) <= 1.6) {
      candidates.push({ id: 'key', icon: 'key', dist: d });
    }
  }

  if (!state.ironGateOpen && inter.iron_gate) {
    const p = inter.iron_gate.p;
    const d = Math.hypot(state.x - p[0], state.y - p[1]);
    if (d <= 2.3 && Math.abs(state.z - p[2]) <= 1.6) {
      candidates.push({
        id: 'iron_gate',
        icon: state.hasKey ? 'unlock' : 'lock',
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

  if (target.id === 'secret_door') {
    state.secretDoorOpen = true;
    state.secretDiscovered = true;
    addClue(state, 'secret_room');
    state.mechanismKnowledge.secretDoor = true;
    return { ok: true, id: 'secret_door', sound: 'bookcase' };
  }

  if (target.id === 'key') {
    state.hasKey = true;
    addClue(state, 'key_pedestal');
    return { ok: true, id: 'key', sound: 'key' };
  }

  if (target.id === 'iron_gate') {
    addClue(state, 'iron_gate');
    state.mechanismKnowledge.ironGate = true;
    if (state.hasKey) {
      state.ironGateOpen = true;
      return { ok: true, id: 'iron_gate', sound: 'gate_open' };
    }
    state.gateShakeTimer = 0.45;
    return { ok: false, id: 'iron_gate', reason: 'no_key', sound: 'gate_locked' };
  }

  return { ok: false, id: null, sound: null };
}

// --- Autowalk helpers (same stepPhysics engine, local steering for doorways & spiral descent) ---

function isFreeAt(x, y, z, state, colliders, pad = PLAYER_RADIUS + 0.05) {
  const zLow = z + BODY_LOW_OFFSET;
  const zHigh = z + BODY_HIGH_OFFSET;
  const r2 = pad * pad;
  const boxes = colliders.boxes || [];
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (!isBoxActive(b, state)) continue;
    if (zLow >= b[5] || zHigh <= b[4]) continue;
    const cx = clamp(x, b[0], b[2]);
    const cy = clamp(y, b[1], b[3]);
    const dx = x - cx, dy = y - cy;
    if (dx * dx + dy * dy < r2) return false;
  }
  const circles = colliders.circles || [];
  for (let i = 0; i < circles.length; i++) {
    const c = circles[i];
    if (zLow >= c[4] || zHigh <= c[3]) continue;
    const rr = c[2] + pad;
    const dx = x - c[0], dy = y - c[1];
    if (dx * dx + dy * dy < rr * rr) return false;
  }
  return true;
}

function hasDirectLOS(x0, y0, x1, y1, z, state, colliders) {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const samples = Math.max(2, Math.ceil(dist / 0.2));
  for (let i = 1; i < samples; i++) {
    const t = i / samples;
    const x = x0 + (x1 - x0) * t;
    const y = y0 + (y1 - y0) * t;
    if (!isFreeAt(x, y, z, state, colliders, PLAYER_RADIUS + 0.03)) return false;
    const surf = surfaceAt(x, y, z, colliders);
    if (surf.nearH === null && surf.hasLowerSurface) return false;
  }
  return true;
}

// Lightweight 2D grid A* on current floor elevation when walls/doorways lie between waypoints
function planFloorSubpath(startX, startY, goalX, goalY, z, state, colliders) {
  const cell = 0.45;
  const minX = WORLD_BOUNDS.minX;
  const minY = WORLD_BOUNDS.minY;
  const cols = Math.ceil((WORLD_BOUNDS.maxX - minX) / cell) + 1;
  const rows = Math.ceil((WORLD_BOUNDS.maxY - minY) / cell) + 1;
  const toGrid = (x, y) => [
    clamp(Math.round((x - minX) / cell), 0, cols - 1),
    clamp(Math.round((y - minY) / cell), 0, rows - 1),
  ];
  const toWorld = (gx, gy) => [minX + gx * cell, minY + gy * cell];

  const [sx, sy] = toGrid(startX, startY);
  const [tx, ty] = toGrid(goalX, goalY);
  const keyOf = (gx, gy) => gy * cols + gx;
  const startKey = keyOf(sx, sy);
  const goalKey = keyOf(tx, ty);

  const gScore = new Map([[startKey, 0]]);
  const parent = new Map();
  const closed = new Set();
  const open = [[Math.hypot(tx - sx, ty - sy), startKey, sx, sy]];

  const dirs = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
  ];

  while (open.length > 0) {
    // Pop lowest f
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i][0] < open[bestIdx][0]) bestIdx = i;
    }
    const [, curKey, cx, cy] = open[bestIdx];
    open[bestIdx] = open[open.length - 1];
    open.pop();

    if (closed.has(curKey)) continue;
    if (curKey === goalKey) {
      const pts = [[goalX, goalY, z]];
      let k = curKey;
      while (parent.has(k) && k !== startKey) {
        const gy = Math.floor(k / cols);
        const gx = k - gy * cols;
        const [wx, wy] = toWorld(gx, gy);
        pts.push([wx, wy, z]);
        k = parent.get(k);
      }
      pts.reverse();
      // String-pull intermediate nodes with direct LOS
      const smooth = [];
      let cur = [startX, startY];
      let idx = 0;
      while (idx < pts.length) {
        let furthest = idx;
        for (let j = pts.length - 1; j > idx; j--) {
          if (hasDirectLOS(cur[0], cur[1], pts[j][0], pts[j][1], z, state, colliders)) {
            furthest = j;
            break;
          }
        }
        smooth.push(pts[furthest]);
        cur = pts[furthest];
        idx = furthest + 1;
      }
      return smooth;
    }
    closed.add(curKey);

    const baseG = gScore.get(curKey);
    for (let d = 0; d < dirs.length; d++) {
      const nx = cx + dirs[d][0];
      const ny = cy + dirs[d][1];
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const nKey = keyOf(nx, ny);
      if (closed.has(nKey)) continue;

      const [wx, wy] = toWorld(nx, ny);
      if (nKey !== goalKey) {
        if (!isFreeAt(wx, wy, z, state, colliders, PLAYER_RADIUS + 0.06)) continue;
        const surf = surfaceAt(wx, wy, z, colliders);
        if (surf.nearH === null && surf.hasLowerSurface) continue;
      }

      const ng = baseG + dirs[d][2];
      if (ng < (gScore.get(nKey) ?? Infinity)) {
        gScore.set(nKey, ng);
        parent.set(nKey, curKey);
        const h = Math.hypot(tx - nx, ty - ny);
        open.push([ng + h, nKey, nx, ny]);
      }
    }
  }
  return [[goalX, goalY, z]];
}

function buildSegmentSubtargets(state, targetWp, colliders) {
  const [tx, ty, tz] = targetWp.p;
  // Detect spiral staircase multi-step traversal (e.g., spiral_A_down_top -> spiral_A_down_bottom)
  if (Math.abs(tz - state.z) > 1.5 && Array.isArray(colliders.helix)) {
    for (const hx of colliders.helix) {
      const r0 = Math.hypot(state.x - hx.center[0], state.y - hx.center[1]);
      const r1 = Math.hypot(tx - hx.center[0], ty - hx.center[1]);
      if (r0 <= hx.rmax + 0.6 && r1 <= hx.rmax + 0.6) {
        const midR = (hx.rmin + hx.rmax) * 0.5 + 0.15;
        const descending = tz < state.z;
        const sub = [];
        const samples = 14;
        for (let k = 1; k < samples; k++) {
          const frac = descending ? 1 - k / samples : k / samples;
          const angRad = ((hx.phase_deg + frac * 360) * Math.PI) / 180;
          const sx = hx.center[0] + Math.cos(angRad) * midR;
          const sy = hx.center[1] + Math.sin(angRad) * midR;
          const sz = hx.z0 + frac * hx.rise;
          sub.push([sx, sy, sz]);
        }
        sub.push([tx, ty, tz]);
        return sub;
      }
    }
  }

  // Same-floor movement: use direct path if clear, else 2D A* around walls/doorways
  if (Math.abs(tz - state.z) < 0.8 && !hasDirectLOS(state.x, state.y, tx, ty, state.z, state, colliders)) {
    return planFloorSubpath(state.x, state.y, tx, ty, tz, state, colliders);
  }
  return [[tx, ty, tz]];
}

// Walk colliders.route sequentially using the exact same stepPhysics engine.
export function autowalk(state, colliders, options = {}) {
  const route = colliders.route || [];
  const dt = options.dt || 1 / 60;
  const speed = options.speed || SPRINT_SPEED;
  const arriveRadius = options.arriveRadius || 0.35;
  const maxTicksPerSub = options.maxTicksPerSub || 900;
  const onWaypoint = typeof options.onWaypoint === 'function' ? options.onWaypoint : null;

  const report = [];
  let stuckAt = null;

  if (route.length > 0) {
    state.x = route[0].p[0];
    state.y = route[0].p[1];
    state.z = route[0].p[2];
    const s0 = surfaceAt(state.x, state.y, state.z, colliders);
    if (s0.nearH !== null) state.z = s0.nearH;
    if (onWaypoint) onWaypoint(state, route[0], 0);
    report.push({
      index: 0,
      name: route[0].name,
      target: route[0].p,
      reached: true,
      arrivedAt: [
        Number(state.x.toFixed(3)),
        Number(state.y.toFixed(3)),
        Number(state.z.toFixed(3)),
      ],
      ticks: 0,
    });
  }

  for (let i = 1; i < route.length; i++) {
    const wp = route[i];
    const subtargets = buildSegmentSubtargets(state, wp, colliders);
    let totalTicks = 0;
    let segmentReached = true;

    for (let s = 0; s < subtargets.length; s++) {
      const [sx, sy, sz] = subtargets[s];
      const isFinalSub = s === subtargets.length - 1;
      const tol = isFinalSub ? arriveRadius : 0.4;
      let ticks = 0;
      let stallCounter = 0;
      let lastX = state.x;
      let lastY = state.y;

      while (ticks < maxTicksPerSub) {
        const dxGoal = sx - state.x;
        const dyGoal = sy - state.y;
        const distXY = Math.hypot(dxGoal, dyGoal);
        const distZ = Math.abs(sz - state.z);
        if (distXY <= tol && (!isFinalSub || distZ <= 0.75)) {
          break;
        }

        state.yaw = Math.atan2(-dxGoal, dyGoal);
        const stepLen = Math.min(distXY, speed * dt);
        const mx = distXY > 1e-6 ? (dxGoal / distXY) * stepLen : 0;
        const my = distXY > 1e-6 ? (dyGoal / distXY) * stepLen : 0;

        stepPhysics(state, colliders, dt, mx, my);
        ticks++;
        totalTicks++;

        if (Math.hypot(state.x - lastX, state.y - lastY) < 0.0015) {
          stallCounter++;
          if (stallCounter > 45) break;
        } else {
          stallCounter = 0;
          lastX = state.x;
          lastY = state.y;
        }
      }

      const finalDistXY = Math.hypot(sx - state.x, sy - state.y);
      const finalDistZ = Math.abs(sz - state.z);
      if (finalDistXY > tol + 0.1 || (isFinalSub && finalDistZ > 0.85)) {
        segmentReached = false;
        break;
      }
    }

    const posSnap = [
      Number(state.x.toFixed(3)),
      Number(state.y.toFixed(3)),
      Number(state.z.toFixed(3)),
    ];

    report.push({
      index: i,
      name: wp.name,
      target: wp.p,
      reached: segmentReached,
      arrivedAt: posSnap,
      ticks: totalTicks,
    });

    if (!segmentReached) {
      stuckAt = { index: i, name: wp.name, target: wp.p, pos: posSnap };
      break;
    }

    if (onWaypoint) onWaypoint(state, wp, i);
  }

  const reachedCount = report.filter((r) => r.reached).length;
  return {
    allReached: reachedCount === route.length && stuckAt === null,
    reachedCount,
    total: route.length,
    stuckAt,
    waypoints: report,
  };
}
