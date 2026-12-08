import {
  createTimer,
  formatRemaining,
  phaseLabel,
  readSettings,
  readToday,
  writeSettings,
  writeToday,
} from "./timer.js";

const RING_RADIUS = 46;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const timeEl = document.querySelector("#time");
const phaseEl = document.querySelector("#phase");
const todayEl = document.querySelector("#today");
const cycleEl = document.querySelector("#cycle");
const dotsEl = document.querySelector("#dots");
const ringEl = document.querySelector("#ring");
const startButton = document.querySelector("#start");
const resetButton = document.querySelector("#reset");
const skipButton = document.querySelector("#skip");
const liveEl = document.querySelector("#live");
const focusInput = document.querySelector("#focus-minutes");
const shortInput = document.querySelector("#short-minutes");
const longInput = document.querySelector("#long-minutes");
const inputs = [focusInput, shortInput, longInput];

const settings = readSettings(localStorage);
const today = readToday(localStorage, Date.now());
const timer = createTimer({
  settings,
  completedToday: today.count,
  todayKey: today.date,
});

let running = false;
let audioCtx = null;
let alarmTimer = 0;
let alarmToken = 0;
let armedUntil = null;

ringEl.style.strokeDasharray = String(RING_CIRCUMFERENCE);

function sessionText(count) {
  if (count === 1) return "1 focus session today";
  if (count === 0) return "No focus sessions yet today";
  return `${count} focus sessions today`;
}

function cycleLine(state) {
  if (state.phase === "longBreak") return "4 of 4 sessions done";
  if (state.phase === "shortBreak") return `${state.focusInCycle} of 4 sessions done`;
  return `Session ${state.focusInCycle + 1} of 4`;
}

function liveMessage(state) {
  const count = sessionText(state.completedToday);
  if (state.phase === "shortBreak") {
    return `Focus session complete. Time for a short break. ${count}.`;
  }
  if (state.phase === "longBreak") {
    return `Focus session complete. Time for a long break. ${count}.`;
  }
  return `Break finished. Time to focus. ${count}.`;
}

function notificationCopy(state) {
  if (state.phase === "shortBreak") {
    return { title: "Focus session complete", body: "Time for a short break." };
  }
  if (state.phase === "longBreak") {
    return { title: "Focus session complete", body: "Time for a long break." };
  }
  return { title: "Break finished", body: "Time to focus." };
}

function armFeedback() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (AudioContext) {
    if (!audioCtx) audioCtx = new AudioContext();
    if (audioCtx.state === "suspended") void audioCtx.resume();
  }
  if ("Notification" in window && Notification.permission === "default") {
    void Notification.requestPermission().catch(() => {});
  }
}

function chime(phase) {
  if (!audioCtx) return;
  if (audioCtx.state === "suspended") void audioCtx.resume();
  const notes = phase === "focus" ? [392, 523.25] : [523.25, 659.25];
  const start = audioCtx.currentTime;
  for (let i = 0; i < notes.length; i += 1) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const at = start + i * 0.14;
    osc.type = "sine";
    osc.frequency.value = notes[i];
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.12, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(at);
    osc.stop(at + 0.5);
  }
}

function notify(state) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const copy = notificationCopy(state);
  try {
    new Notification(copy.title, { body: copy.body });
  } catch {
    // Notification construction can fail without a service worker.
  }
}

function fillInputs(currentSettings) {
  focusInput.value = String(currentSettings.focusMinutes);
  shortInput.value = String(currentSettings.shortBreakMinutes);
  longInput.value = String(currentSettings.longBreakMinutes);
}

function render(state) {
  const clock = formatRemaining(state.remainingMs);
  timeEl.textContent = clock;
  phaseEl.textContent = phaseLabel(state.phase);
  todayEl.textContent = sessionText(state.completedToday);
  cycleEl.textContent = cycleLine(state);
  startButton.textContent = state.running ? "Pause" : "Start";
  startButton.setAttribute("aria-pressed", state.running ? "true" : "false");
  document.title = state.running ? `${clock} · ${phaseLabel(state.phase)}` : `${clock} · Paused`;
  if (!state.running && state.remainingMs === state.phaseDurationMs) {
    document.title = `${clock} · ${phaseLabel(state.phase)}`;
  }
  document.body.dataset.phase = state.phase;
  document.body.dataset.running = state.running ? "true" : "false";

  const ratio =
    state.phaseDurationMs === 0 ? 0 : Math.min(1, state.remainingMs / state.phaseDurationMs);
  const offset = RING_CIRCUMFERENCE * (1 - ratio);
  const previous = Number(ringEl.dataset.offset || 0);
  if (offset < previous - 1) {
    ringEl.style.transition = "none";
    ringEl.style.strokeDashoffset = String(offset);
    ringEl.getBoundingClientRect();
    ringEl.style.transition = "";
  } else {
    ringEl.style.strokeDashoffset = String(offset);
  }
  ringEl.dataset.offset = String(offset);

  const dots = dotsEl.querySelectorAll("span");
  for (let i = 0; i < dots.length; i += 1) {
    dots[i].classList.toggle("done", i < state.focusInCycle);
    dots[i].classList.toggle("current", state.phase === "focus" && i === state.focusInCycle);
  }
}

function scheduleAlarm(state) {
  const target = state.running ? state.endAt : null;
  if (target === armedUntil) return;
  clearTimeout(alarmTimer);
  alarmToken += 1;
  armedUntil = target;
  if (target == null) return;
  const token = alarmToken;
  const delay = Math.max(0, target - Date.now());
  alarmTimer = setTimeout(() => {
    if (token !== alarmToken) return;
    armedUntil = null;
    pump();
  }, delay);
}

function pump(result) {
  const next = result ?? timer.sync(Date.now());
  if (next.rolled || next.completed.includes("focus")) {
    writeToday(localStorage, next.state.todayKey, next.state.completedToday);
  }
  if (next.completed.length > 0) {
    chime(next.state.phase);
    notify(next.state);
    liveEl.textContent = liveMessage(next.state);
  }
  running = next.state.running;
  render(next.state);
  scheduleAlarm(next.state);
  return next;
}

function toggle() {
  const now = Date.now();
  if (!running) armFeedback();
  pump(running ? timer.pause(now) : timer.start(now));
}

function parseMinutes(value) {
  if (typeof value !== "string" || value.trim() === "") return null;
  const numeric = Number(value);
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > 180) return null;
  return numeric;
}

function readInputs() {
  const focusMinutes = parseMinutes(focusInput.value);
  const shortBreakMinutes = parseMinutes(shortInput.value);
  const longBreakMinutes = parseMinutes(longInput.value);
  if (focusMinutes == null || shortBreakMinutes == null || longBreakMinutes == null) {
    return null;
  }
  return { focusMinutes, shortBreakMinutes, longBreakMinutes };
}

function commitSettings() {
  const next = readInputs();
  if (!next) {
    fillInputs(pump().state.settings);
    return;
  }
  writeSettings(localStorage, next);
  pump(timer.updateSettings(next, Date.now()));
}

startButton.addEventListener("click", toggle);
resetButton.addEventListener("click", () => pump(timer.reset(Date.now())));
skipButton.addEventListener("click", () => pump(timer.skip(Date.now())));

for (const input of inputs) {
  input.addEventListener("change", commitSettings);
  input.addEventListener("blur", () => {
    if (parseMinutes(input.value) == null) fillInputs(pump().state.settings);
  });
  input.addEventListener("wheel", () => input.blur(), { passive: true });
}

document.addEventListener("keydown", (event) => {
  if (event.repeat) return;
  const target = event.target;
  if (target instanceof HTMLElement) {
    const tag = target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) {
      return;
    }
  }
  if (event.code === "Space" || event.key === " ") {
    event.preventDefault();
    toggle();
    return;
  }
  const key = event.key.toLowerCase();
  if (key === "r") {
    event.preventDefault();
    resetButton.click();
  } else if (key === "s") {
    event.preventDefault();
    skipButton.click();
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") pump();
});

fillInputs(settings);
pump();
setInterval(() => pump(), 250);

if ("serviceWorker" in navigator) {
  try {
    navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {});
  } catch {
    // Registration is optional. The timer still runs when the page is online.
  }
}
