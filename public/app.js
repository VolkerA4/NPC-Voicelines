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
$("situations").innerHTML = SITUATIONS.map(
  (s) => `<label><input type="checkbox" value="${s}" ${DEFAULT_ON.has(s) ? "checked" : ""}> ${s}</label>`
).join("");
$("voice").innerHTML = Object.entries(VOICES).map(([id, label]) => `<option value="${id}">${label}</option>`).join("");

const setStatus = (msg, isError = false) => {
  $("status").textContent = msg;
  $("status").className = isError ? "error" : "";
};

// ---------- generation ----------
$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const situations = [...document.querySelectorAll("#situations input:checked")].map((i) => i.value);
  $("go").disabled = true;
  setStatus("Writing lines...");
  try {
    const res = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: $("name").value, bio: $("bio").value, tone: $("tone").value,
        count: $("count").value, situations,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Request failed");
    lines = data.lines;
    render();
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
      row.innerHTML = `<p></p><button type="button" data-play>Play</button><button type="button" data-dl>WAV</button>`;
      row.querySelector("p").textContent = l.text;
      row.querySelector("[data-play]").onclick = (ev) => play(i, ev.target);
      row.querySelector("[data-dl]").onclick = (ev) => download(i, ev.target);
      g.append(row);
    }
    $("lines").append(g);
  }
  $("results").hidden = false;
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
