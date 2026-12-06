import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_SETTINGS,
  LONG_BREAK_EVERY,
  createTimer,
  formatRemaining,
  localDateKey,
  readSettings,
  readToday,
  writeSettings,
  writeToday,
} from "./timer.js";

const MIN = 60 * 1000;
const T0 = new Date(2026, 11, 6, 9, 0, 0).getTime();

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key, value) {
      data[key] = String(value);
    },
  };
}

test("a new timer is a paused 25-minute focus session", () => {
  const { state } = createTimer().sync(T0);
  assert.equal(state.phase, "focus");
  assert.equal(state.running, false);
  assert.equal(state.remainingMs, 25 * MIN);
  assert.equal(state.phaseDurationMs, 25 * MIN);
  assert.equal(state.completedToday, 0);
  assert.equal(state.focusInCycle, 0);
  assert.equal(formatRemaining(state.remainingMs), "25:00");
});

test("formatRemaining rounds up partial seconds and rejects bad input", () => {
  assert.equal(formatRemaining(25 * MIN), "25:00");
  assert.equal(formatRemaining(61 * 1000), "01:01");
  assert.equal(formatRemaining(1000), "00:01");
  assert.equal(formatRemaining(1), "00:01");
  assert.equal(formatRemaining(0), "00:00");
  assert.equal(formatRemaining(-50), "00:00");
  assert.equal(formatRemaining(Number.NaN), "00:00");
  assert.equal(formatRemaining(90 * MIN), "90:00");
  assert.equal(formatRemaining(25 * MIN - 1000), "24:59");
});

test("remaining time follows timestamps, not how often the clock is sampled", () => {
  const sampled = createTimer();
  const jumped = createTimer();
  sampled.start(T0);
  jumped.start(T0);
  sampled.sync(T0 + 1000);
  sampled.sync(T0 + 2000);
  sampled.sync(T0 + 90_000);
  const often = sampled.sync(T0 + 10 * MIN).state.remainingMs;
  const once = jumped.sync(T0 + 10 * MIN).state.remainingMs;
  assert.equal(often, 15 * MIN);
  assert.equal(once, often);
});

test("pause freezes remaining time and resume continues from that instant", () => {
  const timer = createTimer();
  timer.start(T0);
  const paused = timer.pause(T0 + 5_000);
  assert.equal(paused.state.running, false);
  assert.equal(paused.state.remainingMs, 25 * MIN - 5_000);
  const held = timer.sync(T0 + 120_000);
  assert.equal(held.state.remainingMs, 25 * MIN - 5_000);
  timer.start(T0 + 120_000);
  const resumed = timer.sync(T0 + 130_000);
  assert.equal(resumed.state.running, true);
  assert.equal(resumed.state.remainingMs, 25 * MIN - 15_000);
});

test("starting twice does not extend the phase", () => {
  const timer = createTimer();
  timer.start(T0);
  timer.start(T0 + 10_000);
  assert.equal(timer.sync(T0 + 10_000).state.remainingMs, 25 * MIN - 10_000);
});

test("pausing twice does not move the frozen time", () => {
  const timer = createTimer();
  timer.start(T0);
  timer.pause(T0 + 10_000);
  timer.pause(T0 + 20_000);
  assert.equal(timer.sync(T0 + 50_000).state.remainingMs, 25 * MIN - 10_000);
});

test("finishing a focus session starts a short break and counts the session", () => {
  const timer = createTimer({ todayKey: localDateKey(new Date(T0)) });
  timer.start(T0);
  const done = timer.sync(T0 + 25 * MIN);
  assert.deepEqual(done.completed, ["focus"]);
  assert.equal(done.state.phase, "shortBreak");
  assert.equal(done.state.running, true);
  assert.equal(done.state.remainingMs, 5 * MIN);
  assert.equal(done.state.completedToday, 1);
  assert.equal(done.state.focusInCycle, 1);
});

test("pausing at the exact end still counts the finished focus session", () => {
  const timer = createTimer({ todayKey: localDateKey(new Date(T0)) });
  timer.start(T0);
  const paused = timer.pause(T0 + 25 * MIN);
  assert.deepEqual(paused.completed, ["focus"]);
  assert.equal(paused.state.phase, "shortBreak");
  assert.equal(paused.state.running, false);
  assert.equal(paused.state.remainingMs, 5 * MIN);
  assert.equal(paused.state.completedToday, 1);
});

test("the fourth completed focus session starts a long break", () => {
  const timer = createTimer({
    todayKey: localDateKey(new Date(T0)),
    focusInCycle: LONG_BREAK_EVERY - 1,
    completedToday: 3,
  });
  timer.start(T0);
  const done = timer.sync(T0 + 25 * MIN);
  assert.equal(done.state.phase, "longBreak");
  assert.equal(done.state.focusInCycle, LONG_BREAK_EVERY);
  assert.equal(done.state.completedToday, 4);
  assert.equal(done.state.remainingMs, 15 * MIN);
  assert.equal(done.state.running, true);

  const after = timer.sync(T0 + 40 * MIN);
  assert.equal(after.state.phase, "focus");
  assert.equal(after.state.focusInCycle, 0);
  assert.equal(after.completed.at(-1), "longBreak");
  assert.equal(after.state.remainingMs, 25 * MIN);
  assert.equal(after.state.completedToday, 4);
});

test("four completed focus sessions in a row end in a 15-minute long break", () => {
  const timer = createTimer({ todayKey: localDateKey(new Date(T0)) });
  let t = T0;
  let done;
  for (let i = 0; i < LONG_BREAK_EVERY; i++) {
    timer.start(t);
    done = timer.sync(t + 25 * MIN); // finish this focus session
    assert.equal(done.completed.at(-1), "focus");
    t += 25 * MIN;
    if (i < LONG_BREAK_EVERY - 1) {
      assert.equal(done.state.phase, "shortBreak");
      done = timer.sync(t + 5 * MIN); // finish the short break
      t += 5 * MIN;
    }
  }
  assert.equal(done.state.phase, "longBreak");
  assert.equal(done.state.remainingMs, 15 * MIN);
  assert.equal(done.state.focusInCycle, LONG_BREAK_EVERY);
});

test("a long gap in the background completes every phase that elapsed", () => {
  const timer = createTimer({ todayKey: localDateKey(new Date(T0)) });
  timer.start(T0);
  const result = timer.sync(T0 + 115 * MIN);
  assert.equal(result.completed.filter((phase) => phase === "focus").length, 4);
  assert.equal(result.state.phase, "longBreak");
  assert.equal(result.state.completedToday, 4);
  assert.equal(result.state.focusInCycle, 4);
  assert.equal(result.state.remainingMs, 15 * MIN);
  assert.equal(result.state.running, true);
});

test("one-minute phases catch up across a full four-session cycle", () => {
  const timer = createTimer({
    settings: { focusMinutes: 1, shortBreakMinutes: 1, longBreakMinutes: 1 },
    todayKey: localDateKey(new Date(T0)),
  });
  timer.start(T0);
  const result = timer.sync(T0 + 8 * MIN);
  assert.equal(result.completed.length, 8);
  assert.equal(result.state.phase, "focus");
  assert.equal(result.state.focusInCycle, 0);
  assert.equal(result.state.completedToday, 4);
  assert.equal(result.state.remainingMs, MIN);
});

test("a focus session that ends after midnight counts for the new day", () => {
  const start = new Date(2026, 11, 6, 23, 59, 30).getTime();
  const timer = createTimer({
    settings: { focusMinutes: 1, shortBreakMinutes: 1, longBreakMinutes: 1 },
    todayKey: "2026-12-06",
    completedToday: 4,
  });
  timer.start(start);
  const done = timer.sync(start + MIN);
  assert.deepEqual(done.completed, ["focus"]);
  assert.equal(done.state.todayKey, "2026-12-07");
  assert.equal(done.state.completedToday, 1);
  assert.equal(done.state.phase, "shortBreak");
});

test("the daily count clears on the next local day even if no session finishes", () => {
  const evening = new Date(2026, 11, 6, 23, 50, 0).getTime();
  const morning = new Date(2026, 11, 7, 0, 10, 0).getTime();
  const timer = createTimer({ todayKey: "2026-12-06", completedToday: 2 });
  timer.start(evening);
  const rolled = timer.sync(morning);
  assert.equal(rolled.rolled, true);
  assert.equal(rolled.state.completedToday, 0);
  assert.equal(rolled.state.todayKey, "2026-12-07");
  assert.equal(rolled.state.running, true);
});

test("reset restarts the current phase and does not count a partial focus", () => {
  const timer = createTimer({ todayKey: localDateKey(new Date(T0)), completedToday: 2 });
  timer.start(T0);
  const reset = timer.reset(T0 + 10 * MIN);
  assert.deepEqual(reset.completed, []);
  assert.equal(reset.state.phase, "focus");
  assert.equal(reset.state.running, false);
  assert.equal(reset.state.remainingMs, 25 * MIN);
  assert.equal(reset.state.completedToday, 2);
});

test("reset after a phase already ended counts it, then restarts the next phase", () => {
  const timer = createTimer({ todayKey: localDateKey(new Date(T0)) });
  timer.start(T0);
  const reset = timer.reset(T0 + 26 * MIN);
  assert.deepEqual(reset.completed, ["focus"]);
  assert.equal(reset.state.phase, "shortBreak");
  assert.equal(reset.state.running, false);
  assert.equal(reset.state.remainingMs, 5 * MIN);
  assert.equal(reset.state.completedToday, 1);
});

test("skip leaves an unfinished focus uncounted and paused on a short break", () => {
  const timer = createTimer({
    todayKey: localDateKey(new Date(T0)),
    completedToday: 1,
    focusInCycle: 3,
  });
  timer.start(T0);
  const skipped = timer.skip(T0 + 1000);
  assert.deepEqual(skipped.completed, []);
  assert.equal(skipped.state.phase, "shortBreak");
  assert.equal(skipped.state.running, false);
  assert.equal(skipped.state.remainingMs, 5 * MIN);
  assert.equal(skipped.state.completedToday, 1);
  assert.equal(skipped.state.focusInCycle, 3);
});

test("skip from a break returns to focus without changing the cycle", () => {
  const timer = createTimer({ phase: "shortBreak", focusInCycle: 2 });
  const skipped = timer.skip(T0);
  assert.equal(skipped.state.phase, "focus");
  assert.equal(skipped.state.focusInCycle, 2);
  assert.equal(skipped.state.running, false);
  assert.equal(skipped.state.remainingMs, 25 * MIN);
});

test("skip from a long break starts the cycle over", () => {
  const timer = createTimer({ phase: "longBreak", focusInCycle: 4 });
  const skipped = timer.skip(T0);
  assert.equal(skipped.state.phase, "focus");
  assert.equal(skipped.state.focusInCycle, 0);
  assert.equal(skipped.state.remainingMs, 25 * MIN);
});

test("skip at the exact end follows the natural transition instead of skipping twice", () => {
  const timer = createTimer({ todayKey: localDateKey(new Date(T0)) });
  timer.start(T0);
  const skipped = timer.skip(T0 + 26 * MIN);
  assert.deepEqual(skipped.completed, ["focus"]);
  assert.equal(skipped.state.phase, "shortBreak");
  assert.equal(skipped.state.running, true);
  assert.equal(skipped.state.remainingMs, 4 * MIN);
  assert.equal(skipped.state.completedToday, 1);
});

test("editing durations updates an unstarted phase and keeps a running one", () => {
  const timer = createTimer();
  const idle = timer.updateSettings(
    { focusMinutes: 40, shortBreakMinutes: 2, longBreakMinutes: 20 },
    T0,
  );
  assert.equal(idle.state.remainingMs, 40 * MIN);
  assert.deepEqual(idle.state.settings, {
    focusMinutes: 40,
    shortBreakMinutes: 2,
    longBreakMinutes: 20,
  });

  timer.start(T0);
  const running = timer.updateSettings({ focusMinutes: 10 }, T0 + 1000);
  assert.equal(running.state.remainingMs, 40 * MIN - 1000);
  assert.equal(running.state.settings.focusMinutes, 10);

  timer.pause(T0 + 1000);
  const restarted = timer.reset(T0 + 1000);
  assert.equal(restarted.state.remainingMs, 10 * MIN);
});

test("a paused partial phase is clamped when the new duration is shorter", () => {
  const timer = createTimer();
  timer.start(T0);
  timer.pause(T0 + 20 * MIN);
  const updated = timer.updateSettings({ focusMinutes: 5 }, T0 + 20 * MIN);
  assert.equal(updated.state.running, false);
  assert.equal(updated.state.remainingMs, 5 * MIN);
  assert.equal(updated.state.phaseDurationMs, 5 * MIN);
});

test("invalid durations fall back to the defaults and huge values cap at 180", () => {
  const timer = createTimer();
  const updated = timer.updateSettings(
    { focusMinutes: 0, shortBreakMinutes: -5, longBreakMinutes: 9999 },
    T0,
  );
  assert.equal(updated.state.settings.focusMinutes, DEFAULT_SETTINGS.focusMinutes);
  assert.equal(updated.state.settings.shortBreakMinutes, DEFAULT_SETTINGS.shortBreakMinutes);
  assert.equal(updated.state.settings.longBreakMinutes, 180);
  assert.equal(updated.state.remainingMs, 25 * MIN);
});

test("settings and today's count round-trip through storage", () => {
  const storage = memoryStorage();
  writeSettings(storage, {
    focusMinutes: 50.2,
    shortBreakMinutes: "3",
    longBreakMinutes: 500,
  });
  assert.deepEqual(readSettings(storage), {
    focusMinutes: 50,
    shortBreakMinutes: 3,
    longBreakMinutes: 180,
  });

  const today = localDateKey(new Date(T0));
  writeToday(storage, today, 6);
  assert.deepEqual(readToday(storage, T0), { date: today, count: 6 });
  assert.deepEqual(readToday(storage, new Date(2026, 11, 7, 8, 0, 0).getTime()), {
    date: "2026-12-07",
    count: 0,
  });
});

test("broken or corrupt storage reads as defaults and writes do not throw", () => {
  const broken = {
    getItem() {
      throw new Error("storage blocked");
    },
    setItem() {
      throw new Error("storage blocked");
    },
  };
  assert.deepEqual(readSettings(broken), DEFAULT_SETTINGS);
  assert.deepEqual(readToday(broken, T0), {
    date: localDateKey(new Date(T0)),
    count: 0,
  });
  assert.doesNotThrow(() => writeSettings(broken, { focusMinutes: 10 }));
  assert.doesNotThrow(() => writeToday(broken, "2026-12-06", 1));

  const corrupt = memoryStorage({
    "pomodoro.settings": "{",
    "pomodoro.today": JSON.stringify({ date: localDateKey(new Date(T0)), count: -3 }),
  });
  assert.deepEqual(readSettings(corrupt), DEFAULT_SETTINGS);
  assert.equal(readToday(corrupt, T0).count, 0);
});

test("localDateKey uses the local calendar day", () => {
  assert.equal(localDateKey(new Date(2026, 0, 5)), "2026-01-05");
  assert.equal(localDateKey(new Date(2026, 11, 6)), "2026-12-06");
});
