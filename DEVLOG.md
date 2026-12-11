# Dev Log

Running record of what was done and why, newest first. Add an entry for every meaningful change.

## 2026-12-11 (genre field)

- Follow-up: replaced the "Cosmic horror" suggestion with "Lovecraftian".

- Added an optional "Genre / setting" input with a `<datalist>` of suggestions (fantasy, cyberpunk, post-apocalypse, retro-future, space opera, steampunk, western, noir, cosmic horror, etc.). It's free text, so users can type anything; the list is only suggestions.
- Sent as `genre` on generate and reroll; the server trims it to 60 chars and adds a "Genre/setting" line to the prompt. Genre is logged (it's not sensitive); bios still aren't.
- Saved with the rest of the form state across refreshes.
- Untested in a browser (Node still not installed). Datalist dropdown look varies by browser.

## 2026-12-11 (reroll icon)

- Reroll button text replaced with an inline SVG refresh icon (no icon library). Keeps `title` and `aria-label` for hover text and screen readers. The icon spins while a reroll is in flight (disabled state), unless `prefers-reduced-motion` is set.
- Untested visually: not run in a browser (Node still not installed).

## 2026-12-11 (edit and reroll lines)

- Each generated line is now an editable textarea (auto-sizing, 500 char max). Edits update `lines[i].text` immediately, are saved to `localStorage`, and are what Play, WAV, Copy all and Export JSON use. Audio cache is keyed by text, so edited lines re-synthesize automatically.
- Per-line **Reroll** button: calls `/api/generate` for that line's situation with `count: 1` and an `avoid` list (the situation's current lines). Replaces only that line in place, so other edits and focus are untouched. Uses the current form values (name, bio, tone), so edits to the bio apply to rerolls.
- Server: new optional `avoid` field (max 10 entries, 300 chars each, trimmed) added to the prompt as "do not repeat or closely paraphrase". Logged as a count only, never the text. Rerolls count against the same 10/min rate limit.
- Refactor: generation moved into `requestLines()` in `public/app.js`, shared by the form and reroll.
- Bug fix found along the way: the voice `<select>` was populated after `restoreState()` ran, so the saved voice never restored. Options are now built first.
- Untested: not run in a browser (Node still not installed).

## 2026-12-11 (persist state across refresh)

- The form (name, bio, tone, lines per situation, voice, speed, checked situations) and the generated lines are saved to `localStorage` under `npc-state` on every input/change and after each generation, then restored on load. Added a "Clear saved" button that wipes it (custom situations are kept, as they have their own key).
- Stored data is validated on restore (lines must have string `text` and `situation`); all storage access is in try/catch so private mode or blocked storage just means no persistence.
- Generated audio is not persisted: it's re-synthesized (and cached in memory) on Play, since Blob URLs don't survive a refresh.
- Per-browser only: nothing is stored server-side, and bios still aren't logged.
- Untested: not run in a browser (Node still not installed).

## 2026-12-11 (custom situations)

- Users can add their own situations (text box + Add/Enter). Custom ones are checked on add, removable with ×, persisted in `localStorage`, de-duplicated case-insensitively. Names are built via DOM (not innerHTML) since they're user text.
- Limits: 40 chars per name, max 12 selected. Server cap raised from 8 to 12, and it now trims, de-dupes and drops empty names. The limit lives in both `public/app.js` and `server.js`; keep them in sync.
- Known gap: custom situation names go straight into the Gemini prompt, so a user could try prompt injection via them. Impact is limited to that user's own output, but worth remembering if the output is ever stored or shared.
- Untested: not run in a browser (Node still not installed).

## 2026-12-10 (audio fix)

- Reported: Kokoro voices sound like buzzing on the user's laptop. Likely cause: the WebGPU (fp32) path producing corrupted audio on some laptop GPUs. Default is now WASM (q8) everywhere; WebGPU is opt-in via `?webgpu=1`.
- Unverified: the attached sample `goose_Idle_5.wav` wasn't found at the given path and audio can't be auditioned from here, so the cause is a hypothesis. If WASM still buzzes, next suspects: `dtype` (try `fp32` on WASM), browser/driver audio issues, or the Kokoro/onnxruntime-web version.

## 2026-12-10 (model fix)

- First live call failed with Gemini 404: `gemini-2.5-flash` is no longer available to new users. Default model changed to `gemini-3.5-flash-lite` (Google's suggested replacement). `GEMINI_MODEL` still overrides it, so a future retirement can be fixed from the Render dashboard without a redeploy of code.
- Google also suggests its newer Interactions API; we still use `generateContent`. Revisit if that endpoint is deprecated.

## 2026-12-10 (deploy prep)

- **Hosting decision:** Render free web service (runs `server.js` unchanged). Cloudflare Pages + Function is the fallback if cold starts (~30-60s after 15 min idle) are a problem; it would need the proxy rewritten and the in-memory rate limit replaced.
- Server now binds `0.0.0.0` (required by Render). Added `render.yaml`; `GEMINI_API_KEY` is set in the Render dashboard, not committed.
- Render's filesystem is ephemeral, so `logs/app.log` resets on restart; use Render's console logs (same JSON lines).
- Remote added: https://github.com/VolkerA4/NPC-Voicelines
- Still open: consider a tighter rate limit or daily cap, since all visitors share one free Gemini quota.

## 2026-12-10

### Decisions
- **Text generation:** Gemini free tier, called through a small Node proxy so the API key stays server-side. (Alternatives considered: in-browser WebLLM, local Ollama.)
- **Audio:** Kokoro neural TTS running in the browser (`kokoro-js`, WebGPU or WASM), with Web Speech API as fallback.
- **Project location:** standalone project, separate from the Dungeon Adventure repo.

### Changes
- Scaffolded the project: `server.js` (zero-dependency Node server, `/api/generate`, static serving, per-IP rate limit of 10/min), `package.json`, `.env.example`, `.gitignore`.
- Built the frontend in `public/`: bio form, situation checkboxes, per-line Play and WAV download, voice and speed controls, Copy all, Export JSON.
- Added `README.md` (setup, config, usage, deploy, troubleshooting).
- Added JSON-lines server logging to `logs/app.log` (git-ignored); bios and keys are not logged.
- Initialized git (`main`) and made the initial commit.
- Added this dev log and a `CLAUDE.md` rule to keep it updated.

### Known gaps
- Not yet run: Node.js is not installed on this machine, so the server and page are untested.
- Kokoro import and `from_pretrained` options in `public/app.js` need a first-run check.
- Gemini model name `gemini-2.5-flash` was chosen from memory; override with `GEMINI_MODEL` if rejected.
