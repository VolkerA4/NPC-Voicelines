# NPC Voicelines

Paste a game NPC's bio, generate in-character voicelines with Google Gemini's free tier, and hear them read aloud with an in-browser neural voice (Kokoro).

## How it works

- **Text:** `server.js` (zero-dependency Node server) proxies requests to Gemini so the API key never reaches the browser. It rate-limits to 10 requests/min per IP.
- **Audio:** `public/app.js` loads [kokoro-js](https://www.npmjs.com/package/kokoro-js) from a CDN and synthesizes speech locally (WebGPU if available, otherwise WASM). The ~90 MB model downloads on first use and is cached by the browser. If it fails to load, the browser's built-in Web Speech voice is used instead.

## Setup

Requires Node 18+.

1. Get a free API key at https://aistudio.google.com/apikey
2. Copy `.env.example` to `.env` and set `GEMINI_API_KEY`.
3. Start the server:

```bash
npm start
```

4. Open http://localhost:3000

### Configuration (`.env`)

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | _(required)_ | Your Gemini key |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Change if your key doesn't support this model |
| `PORT` | `3000` | Server port |

## Usage

1. Enter a name, bio, and optional tone. Optionally set a genre/setting (pick a suggestion like Cyberpunk or Post-apocalypse, or type your own) so the slang and references fit the world.
2. Choose situations (greeting, idle, combat taunt, ...) and lines per situation. Add your own with the text box under the list (up to 12 selected); custom ones are remembered in your browser and can be removed with ×.
3. Click **Generate voicelines**.
4. Pick a voice and speed, then **Play** a line or download it as **WAV**. Click into any line to edit it by hand, or press the refresh icon (reroll) to replace just that line with a new version.
5. Your character info and generated lines are saved in your browser, so a refresh won't lose them. **Clear saved** wipes them.
6. **Copy all** or **Export JSON** to bring the lines into your game.

## Logs

The server appends JSON-lines to `logs/app.log` (git-ignored): server start, each successful generation (NPC name, situations, count, duration), rate-limit hits, and request errors. Bios and API keys are not logged.

## Deploying

Any host that runs Node works (Render, Railway, Fly.io, a VPS). Set `GEMINI_API_KEY` as an environment variable on the host; do not commit `.env`. Free-tier Gemini quotas are shared by all visitors, so keep the built-in rate limit or tighten it for public use.

## Troubleshooting

- **"Server is missing GEMINI_API_KEY"**: `.env` is missing or the server wasn't restarted after editing it.
- **Gemini error 404 / model not found**: set `GEMINI_MODEL` to a model your key can use.
- **Voice never loads**: check the browser console; the app falls back to the browser voice. Kokoro needs a modern browser and internet access to fetch the model the first time.
