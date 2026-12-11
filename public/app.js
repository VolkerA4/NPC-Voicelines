const SITUATIONS = ["Greeting", "Farewell", "Idle", "Shop / trade", "Quest offer", "Quest complete", "Combat taunt", "Hurt", "Death", "Warning"];
const DEFAULT_ON = new Set(["Greeting", "Farewell", "Idle", "Combat taunt"]);

// Kokoro voice ids -> labels
const VOICES = {
  af_heart: "Heart (F, US)", af_bella: "Bella (F, US)", af_nicole: "Nicole (F, US)",
  am_adam: "Adam (M, US)", am_michael: "Michael (M, US)",
  bf_emma: "Emma (F, UK)", bm_george: "George (M, UK)", bm_fable: "Fable (M, UK)",
};

const $ = (id) => document.getElementById(id);
let lines = [];
let tts = null;
let ttsLoading = null;
const audioCache = new Map(); // `${voice}|${speed}|${text}` -> blob URL
let current = null;

// ---------- setup ----------
const MAX_SITUATIONS = 12; // keep in sync with server.js
const CUSTOM_KEY = "npc-custom-situations";

function addSituation(name, { checked, custom }) {
  name = name.replace(/\s+/g, " ").trim().slice(0, 40);
  if (!name) return false;
  const exists = [...document.querySelectorAll("#situations input")].some((i) => i.value.toLowerCase() === name.toLowerCase());
  if (exists) return false;
  const label = document.createElement("label");
  if (custom) label.className = "custom";
  const box = document.createElement("input");
  box.type = "checkbox";
  box.value = name; // set via DOM, never innerHTML: user text
  box.checked = checked;
  label.append(box, " ", name);
  if (custom) {
    const x = document.createElement("button");
    x.type = "button";
    x.textContent = "×";
    x.title = "Remove";
    x.onclick = () => { label.remove(); saveCustom(); };
    label.append(x);
  }
  $("situations").append(label);
  return true;
}

function saveCustom() {
  try {
    const names = [...document.querySelectorAll("#situations .custom input")].map((i) => i.value);
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(names));
  } catch {}
  saveState();
}

// ---------- persistence: character info + generated lines survive a refresh ----------
const STATE_KEY = "npc-state";
const FIELDS = ["name", "genre", "bio", "tone", "count", "voice", "speed"];

function saveState() {
  try {
    const state = { lines };
    for (const f of FIELDS) state[f] = $(f).value;
    state.checked = [...document.querySelectorAll("#situations input:checked")].map((i) => i.value);
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {}
}

function restoreState() {
  try {
    const state = JSON.parse(localStorage.getItem(STATE_KEY) || "null");
    if (!state) return;
    for (const f of FIELDS) if (typeof state[f] === "string") $(f).value = state[f];
    if (Array.isArray(state.checked)) {
      const on = new Set(state.checked);
      document.querySelectorAll("#situations input").forEach((i) => { i.checked = on.has(i.value); });
    }
    if (Array.isArray(state.lines) && state.lines.every((l) => typeof l?.text === "string" && typeof l?.situation === "string")) {
      lines = state.lines;
      if (lines.length) render();
    }
  } catch {}
}

SITUATIONS.forEach((s) => addSituation(s, { checked: DEFAULT_ON.has(s) }));
try {
  JSON.parse(localStorage.getItem(CUSTOM_KEY) || "[]").forEach((s) => addSituation(String(s), { checked: false, custom: true }));
} catch {}

function submitCustom() {
  if (document.querySelectorAll("#situations input").length >= MAX_SITUATIONS * 2) return setStatus("Too many situations - remove some first.", true);
  if (addSituation($("custom").value, { checked: true, custom: true })) {
    $("custom").value = "";
    saveCustom();
    setStatus("");
  } else {
    setStatus("Enter a new situation name.", true);
  }
}
// Voice options must exist before restoreState() so the saved voice can be re-selected.
$("voice").innerHTML = Object.entries(VOICES).map(([id, label]) => `<option value="${id}">${label}</option>`).join("");
restoreState();
$("form").addEventListener("input", saveState);
$("form").addEventListener("change", saveState);
$("clear").onclick = () => {
  if (!confirm("Clear the saved character and generated lines?")) return;
  try { localStorage.removeItem(STATE_KEY); } catch {}
  location.reload();
};

$("addSit").onclick = submitCustom;
$("custom").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); submitCustom(); }
});
const setStatus = (msg, isError = false) => {
  $("status").textContent = msg;
  $("status").className = isError ? "error" : "";
};

// ---------- generation ----------
async function requestLines({ situations, count, avoid }) {
  const res = await fetch("/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: $("name").value, genre: $("genre").value, bio: $("bio").value, tone: $("tone").value,
      count, situations, avoid,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data.lines;
}

// Replace one line with a fresh take, steering the model away from the situation's existing lines.
async function reroll(i, btn, ta) {
  const { situation } = lines[i];
  btn.disabled = true;
  setStatus("Rerolling...");
  try {
    const avoid = lines.filter((l) => l.situation === situation).map((l) => l.text);
    const fresh = await requestLines({ situations: [situation], count: 1, avoid });
    const next = fresh.find((l) => l.text && l.text.trim());
    if (!next) throw new Error("No line came back - try again.");
    lines[i] = { situation, text: next.text };
    ta.value = next.text;
    autosize(ta);
    saveState();
    setStatus("");
  } catch (err) {
    setStatus(err.message, true);
  } finally {
    btn.disabled = false;
  }
}

function autosize(ta) {
  ta.style.height = "auto";
  ta.style.height = ta.scrollHeight + "px";
}
$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const situations = [...document.querySelectorAll("#situations input:checked")].map((i) => i.value);
  if (!situations.length) return setStatus("Pick at least one situation.", true);
  if (situations.length > MAX_SITUATIONS) return setStatus(`Pick at most ${MAX_SITUATIONS} situations.`, true);
  $("go").disabled = true;
  setStatus("Writing lines...");
  try {
    lines = await requestLines({ situations, count: $("count").value });
    render();
    saveState();
    setStatus(`${lines.length} lines generated.`);
  } catch (err) {
    setStatus(err.message, true);
  } finally {
    $("go").disabled = false;
  }
});

function render() {
  const groups = new Map();
  lines.forEach((l, i) => {
    if (!groups.has(l.situation)) groups.set(l.situation, []);
    groups.get(l.situation).push([l, i]);
  });
  $("lines").innerHTML = "";
  for (const [situation, items] of groups) {
    const g = document.createElement("div");
    g.className = "group";
    g.innerHTML = `<h3></h3>`;
    g.firstChild.textContent = situation;
    for (const [l, i] of items) {
      const row = document.createElement("div");
      row.className = "line";
      row.innerHTML = `<textarea rows="1" maxlength="500" aria-label="Voiceline text"></textarea><button type="button" data-play>Play</button><button type="button" data-dl>WAV</button><button type="button" data-reroll class="icon" title="Reroll: generate a new version of this line" aria-label="Reroll this line"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg></button>`;
      const ta = row.querySelector("textarea");
      ta.value = l.text;
      ta.addEventListener("input", () => {
        lines[i].text = ta.value; // edits are used as-is for Play/WAV/export
        autosize(ta);
        saveState();
      });
      row.querySelector("[data-play]").onclick = (ev) => play(i, ev.target);
      row.querySelector("[data-dl]").onclick = (ev) => download(i, ev.target);
      row.querySelector("[data-reroll]").onclick = (ev) => reroll(i, ev.target, ta);
      g.append(row);
    }
    $("lines").append(g);
  }
  $("results").hidden = false;
  document.querySelectorAll("#lines textarea").forEach(autosize); // after unhide so scrollHeight is real
}

// ---------- TTS: Kokoro in-browser, Web Speech fallback ----------
async function loadTTS() {
  if (tts) return tts;
  ttsLoading ??= (async () => {
    setStatus("Loading voice model (first time only, ~90MB)...");
    const { KokoroTTS } = await import("https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm");
    // WebGPU output is buzzy/garbled on some laptop GPUs, so WASM (q8) is the default.
    // Opt in with ?webgpu=1 for speed on machines where it sounds fine.
    const wantGpu = new URLSearchParams(location.search).has("webgpu");
    const device = wantGpu && navigator.gpu ? "webgpu" : "wasm";
    tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", {
      dtype: device === "webgpu" ? "fp32" : "q8", device,
    });
    return tts;
  })();
  try { return await ttsLoading; } catch (e) { ttsLoading = null; throw e; }
}

async function synth(i) {
  const voice = $("voice").value, speed = parseFloat($("speed").value);
  const text = lines[i].text;
  const key = `${voice}|${speed}|${text}`;
  if (!audioCache.has(key)) {
    const engine = await loadTTS();
    const audio = await engine.generate(text, { voice, speed });
    audioCache.set(key, URL.createObjectURL(audio.toBlob()));
  }
  return audioCache.get(key);
}

async function play(i, btn) {
  current?.pause();
  speechSynthesis.cancel();
  btn.disabled = true;
  try {
    const url = await synth(i);
    setStatus("");
    current = new Audio(url);
    await current.play();
  } catch (err) {
    console.warn("Neural TTS failed, falling back to Web Speech:", err);
    setStatus("Neural voice unavailable - using browser voice.");
    const u = new SpeechSynthesisUtterance(lines[i].text);
    u.rate = parseFloat($("speed").value);
    speechSynthesis.speak(u);
  } finally {
    btn.disabled = false;
  }
}

async function download(i, btn) {
  btn.disabled = true;
  try {
    const url = await synth(i);
    setStatus("");
    const a = document.createElement("a");
    a.href = url;
    a.download = `${$("name").value.trim().replace(/\W+/g, "_")}_${lines[i].situation.replace(/\W+/g, "_")}_${i + 1}.wav`;
    a.click();
  } catch (err) {
    setStatus("Could not render audio: " + err.message, true);
  } finally {
    btn.disabled = false;
  }
}

// ---------- export ----------
$("copy").onclick = async () => {
  await navigator.clipboard.writeText(lines.map((l) => `[${l.situation}] ${l.text}`).join("\n"));
  setStatus("Copied.");
};
$("json").onclick = () => {
  const blob = new Blob([JSON.stringify({ npc: $("name").value, lines }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "voicelines.json";
  a.click();
};
