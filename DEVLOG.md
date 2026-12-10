# Dev Log

Running record of what was done and why, newest first. Add an entry for every meaningful change.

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
