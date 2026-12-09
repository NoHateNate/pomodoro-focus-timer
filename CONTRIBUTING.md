# Contributing

Thanks for helping improve the timer. The app is vanilla HTML, CSS, and JavaScript with no build step and no dependencies.

## Run locally

From the repository root:

```bash
python3 -m http.server 8080
```

Open http://localhost:8080. Browsers block the module script on `file://` URLs, so use a local server.

## Tests

```bash
node --test
```

## Pull requests

- Keep changes small and focused on one thing.
- Run `node --test` before opening a pull request.
- Say what changed and how you tested it.
- Leave unrelated code alone, and do not add frameworks, build tools, or other dependencies.
- If you change the list of files in `sw.js`, bump the cache name so the next visit replaces the old cache.
- `theme.css`, `theme.js`, and `fonts/` are shared. Leave those files unchanged.
- Do not add personal names, email addresses, or usernames.
