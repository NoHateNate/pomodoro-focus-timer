/**
 * Pomodoro phase math.
 * Remaining time is always derived from timestamps the caller supplies,
 * so a hidden tab does not need to count ticks.
 */

export const PHASES = {
  FOCUS: "focus",
  SHORT_BREAK: "shortBreak",
  LONG_BREAK: "longBreak",
};

export const LONG_BREAK_EVERY = 4;
export const MAX_MINUTES = 180;

export const DEFAULT_SETTINGS = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
};

export const SETTINGS_STORAGE_KEY = "pomodoro.settings";
export const TODAY_STORAGE_KEY = "pomodoro.today";

const MAX_CATCH_UP = 20000;

export function localDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatRemaining(ms) {
  const safe = typeof ms === "number" && Number.isFinite(ms) ? ms : 0;
  const totalSeconds = Math.max(0, Math.ceil(safe / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function phaseLabel(phase) {
  if (phase === PHASES.SHORT_BREAK) return "Short break";
  if (phase === PHASES.LONG_BREAK) return "Long break";
  return "Focus";
}

function clampMinutes(value, fallback) {
  const numeric =
    typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof numeric !== "number" || !Number.isFinite(numeric)) return fallback;
  const rounded = Math.round(numeric);
  if (rounded < 1) return fallback;
  return Math.min(MAX_MINUTES, rounded);
}

export function normalizeSettings(input) {
  const source = input && typeof input === "object" ? input : {};
  return {
    focusMinutes: clampMinutes(source.focusMinutes, DEFAULT_SETTINGS.focusMinutes),
    shortBreakMinutes: clampMinutes(
      source.shortBreakMinutes,
      DEFAULT_SETTINGS.shortBreakMinutes,
    ),
    longBreakMinutes: clampMinutes(
      source.longBreakMinutes,
      DEFAULT_SETTINGS.longBreakMinutes,
    ),
  };
}

export function durationMs(phase, settings) {
  const normalized = normalizeSettings(settings);
  if (phase === PHASES.SHORT_BREAK) return normalized.shortBreakMinutes * 60 * 1000;
  if (phase === PHASES.LONG_BREAK) return normalized.longBreakMinutes * 60 * 1000;
  return normalized.focusMinutes * 60 * 1000;
}

function memorySafe(storage, fn, fallback) {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

export function readSettings(storage) {
  return memorySafe(
    storage,
    () => {
      const raw = storage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) return normalizeSettings();
      return normalizeSettings(JSON.parse(raw));
    },
    normalizeSettings(),
  );
}

export function writeSettings(storage, settings) {
  const normalized = normalizeSettings(settings);
  memorySafe(storage, () => {
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
  });
  return normalized;
}

export function readToday(storage, now) {
  const today = localDateKey(new Date(now));
  return memorySafe(
    storage,
    () => {
      const raw = storage.getItem(TODAY_STORAGE_KEY);
      if (!raw) return { date: today, count: 0 };
      const parsed = JSON.parse(raw);
      if (
        !parsed ||
        parsed.date !== today ||
        !Number.isInteger(parsed.count) ||
        parsed.count < 0
      ) {
        return { date: today, count: 0 };
      }
      return { date: today, count: parsed.count };
    },
    { date: today, count: 0 },
  );
}

export function writeToday(storage, date, count) {
  memorySafe(storage, () => {
    storage.setItem(
      TODAY_STORAGE_KEY,
      JSON.stringify({ date, count: Number.isInteger(count) && count > 0 ? count : 0 }),
    );
  });
}

function clampCount(value) {
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function clampCycle(value) {
  if (!Number.isInteger(value) || value < 0) return 0;
  return Math.min(LONG_BREAK_EVERY, value);
}

function validPhase(phase) {
  return (
    phase === PHASES.FOCUS ||
    phase === PHASES.SHORT_BREAK ||
    phase === PHASES.LONG_BREAK
  );
}

/**
 * @param {object} [options]
 * @param {object} [options.settings]
 * @param {string} [options.phase]
 * @param {number} [options.remainingMs]
 * @param {number} [options.completedToday]
 * @param {string|null} [options.todayKey]
 * @param {number} [options.focusInCycle] completed focus sessions toward the next long break
 */
export function createTimer(options = {}) {
  const settings = normalizeSettings(options.settings);
  let phase = validPhase(options.phase) ? options.phase : PHASES.FOCUS;
  let focusInCycle = clampCycle(options.focusInCycle);
  let phaseDurationMs = durationMs(phase, settings);
  let remainingMs = phaseDurationMs;
  if (Number.isFinite(options.remainingMs) && options.remainingMs >= 0) {
    remainingMs = Math.min(phaseDurationMs, options.remainingMs);
  }
  let running = false;
  let endAt = null;
  let completedToday = clampCount(options.completedToday);
  let todayKey =
    typeof options.todayKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(options.todayKey)
      ? options.todayKey
      : null;

  function snapshot(now) {
    const remaining = running && endAt != null ? Math.max(0, endAt - now) : remainingMs;
    return {
      phase,
      running,
      remainingMs: remaining,
      phaseDurationMs,
      endAt: running ? endAt : null,
      completedToday,
      todayKey,
      focusInCycle,
      settings: { ...settings },
    };
  }

  function beginPhase(nextPhase, at, shouldRun) {
    phase = nextPhase;
    phaseDurationMs = durationMs(phase, settings);
    remainingMs = phaseDurationMs;
    if (shouldRun) {
      running = true;
      endAt = at + phaseDurationMs;
    } else {
      running = false;
      endAt = null;
    }
  }

  function recordFocus(at) {
    const key = localDateKey(new Date(at));
    if (todayKey !== key) {
      todayKey = key;
      completedToday = 0;
    }
    completedToday += 1;
  }

  function finishPhase(finishedAt) {
    const finished = phase;
    if (finished === PHASES.FOCUS) {
      recordFocus(finishedAt);
      focusInCycle = Math.min(LONG_BREAK_EVERY, focusInCycle + 1);
      beginPhase(
        focusInCycle >= LONG_BREAK_EVERY ? PHASES.LONG_BREAK : PHASES.SHORT_BREAK,
        finishedAt,
        true,
      );
      return finished;
    }
    if (finished === PHASES.LONG_BREAK) focusInCycle = 0;
    beginPhase(PHASES.FOCUS, finishedAt, true);
    return finished;
  }

  function settle(now) {
    const completed = [];
    let guard = 0;
    while (running && endAt != null && now >= endAt && guard < MAX_CATCH_UP) {
      completed.push(finishPhase(endAt));
      guard += 1;
    }
    if (running && endAt != null && now >= endAt) {
      remainingMs = 0;
      running = false;
      endAt = null;
    }
    return completed;
  }

  function rollDay(now) {
    const key = localDateKey(new Date(now));
    if (todayKey == null) {
      todayKey = key;
      return false;
    }
    if (todayKey !== key) {
      todayKey = key;
      completedToday = 0;
      return true;
    }
    return false;
  }

  function result(completed, rolled, now) {
    return { completed, rolled, state: snapshot(now) };
  }

  return {
    start(now) {
      const completed = settle(now);
      const rolled = rollDay(now);
      if (!running) {
        if (remainingMs <= 0) remainingMs = phaseDurationMs;
        endAt = now + remainingMs;
        running = true;
      }
      return result(completed, rolled, now);
    },

    pause(now) {
      const completed = settle(now);
      const rolled = rollDay(now);
      if (running) {
        remainingMs = Math.max(0, endAt - now);
        running = false;
        endAt = null;
      }
      return result(completed, rolled, now);
    },

    reset(now) {
      const completed = settle(now);
      const rolled = rollDay(now);
      running = false;
      endAt = null;
      phaseDurationMs = durationMs(phase, settings);
      remainingMs = phaseDurationMs;
      return result(completed, rolled, now);
    },

    skip(now) {
      const completed = settle(now);
      const rolled = rollDay(now);
      if (completed.length > 0) return result(completed, rolled, now);
      if (phase === PHASES.LONG_BREAK) focusInCycle = 0;
      const next = phase === PHASES.FOCUS ? PHASES.SHORT_BREAK : PHASES.FOCUS;
      beginPhase(next, now, false);
      return result([], rolled, now);
    },

    sync(now) {
      const completed = settle(now);
      const rolled = rollDay(now);
      return result(completed, rolled, now);
    },

    updateSettings(input, now) {
      const completed = settle(now);
      const rolled = rollDay(now);
      const previousDuration = phaseDurationMs;
      const wasFull = !running && remainingMs === previousDuration;
      const next = normalizeSettings({ ...settings, ...input });
      settings.focusMinutes = next.focusMinutes;
      settings.shortBreakMinutes = next.shortBreakMinutes;
      settings.longBreakMinutes = next.longBreakMinutes;
      if (!running) {
        const updated = durationMs(phase, settings);
        if (wasFull || remainingMs > updated) {
          remainingMs = updated;
        }
        phaseDurationMs = updated;
      }
      return result(completed, rolled, now);
    },
  };
}
