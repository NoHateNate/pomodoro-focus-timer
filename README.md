# Pomodoro focus timer

![Pomodoro banner with a grainy thermal glow](docs/banner.png)

A small focus timer that runs entirely in your browser. No account, no tracking, and no build step.

Privacy: runs 100% in your browser. No account, no tracking, and your data never leaves your device. Anything saved is stored only in this browser.

## Live demo

https://nohatenate.github.io/pomodoro-focus-timer/

To install it on a home screen, open that site and choose Add to Home Screen or Install app.

![Desktop view of the timer ready for a focus session, with two sessions counted today](docs/timer-desktop.png)

![Mobile view of the timer ready for a focus session, with two sessions counted today](docs/timer-mobile.png)

## What it does

- Runs 25-minute focus sessions, 5-minute short breaks, and a 15-minute long break after every 4 completed focus sessions.
- Start, pause, reset, and skip. Press Space to start or pause.
- Shows a large countdown, including in the browser tab title.
- Stays accurate when the tab is in the background. Remaining time is computed from timestamps, not from ticks.
- Starts the next phase on its own when one ends, so a break still finishes on time if you switch away.
- Plays a short chime (Web Audio, no audio files) and shows a browser notification when a phase ends, if you allow notifications. Permission is requested only after you start the timer, never on page load.
- Skip moves to the next phase without counting an unfinished focus session.
- Lets you change the three durations (1–180 minutes). Settings are saved on this device.
- Counts focus sessions completed today, saves that count on this device, and starts over each local day.
- Follows your light or dark color scheme. Dark mode uses a near-black field with a grainy thermal glow. Light mode is a warm cream variant of the same palette. A header switch remembers the choice on this device, separate from the timer settings. The layout works on phones and desktops.

## Run locally

From this directory:

```bash
python3 -m http.server 8080
```

Open http://localhost:8080

The page loads its script as a module, which browsers block on `file://` URLs, so use a local server.

## Tests

```bash
node --test
```

## Theme

`theme.css`, `theme.js`, and `fonts/` are the shared look, copied in unchanged. The timer's own layout and Freefall glow colors are in `styles.css`. The glow band is cropped, rotated, and scaled from `assets/style-ref.png`. The theme follows `prefers-color-scheme`. A button with `data-theme-toggle` stores light or dark in `localStorage` under the key `theme`. Timer durations use `pomodoro.settings`, and today's count uses `pomodoro.today`.

Inter is a Latin subset, self-hosted as `fonts/inter-latin.woff2`. The SIL Open Font License is in [fonts/OFL.txt](fonts/OFL.txt).

## License

MIT. See [LICENSE](LICENSE). The font is SIL Open Font License 1.1, not MIT.
