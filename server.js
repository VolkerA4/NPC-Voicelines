// Zero-dependency server: serves /public and proxies voiceline generation to Gemini's free tier.
// The API key stays server-side (GEMINI_API_KEY in .env or the environment).
const http = require("http");
const fs = require("fs");
const path = require("path");

// Minimal .env loader so no dotenv dependency is needed.
try {
  for (const line of fs.readFileSync(path.join(__dirname, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch {}

// Append-only JSON-lines log (logs/app.log) mirrored to the console. Never log secrets.
const LOG_DIR = path.join(__dirname, "logs");
fs.mkdirSync(LOG_DIR, { recursive: true });
const logStream = fs.createWriteStream(path.join(LOG_DIR, "app.log"), { flags: "a" });
function log(level, event, data = {}) {
  const entry = { time: new Date().toISOString(), level, event, ...data };
  const line = JSON.stringify(entry);
  logStream.write(line + "\n");
  (level === "error" ? console.error : console.log)(line);
}

const PORT = process.env.PORT || 3000;
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const PUBLIC = path.join(__dirname, "public");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };

// Crude per-IP rate limit to protect the free-tier quota.
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > 10;
}

function buildPrompt({ name, genre, bio, tone, situations, count, avoid = [] }) {
  const avoidNote = avoid.length
    ? `\nThese lines already exist; do not repeat or closely paraphrase them:\n${avoid.map((a) => `- ${a}`).join("\n")}\n`
    : "";
  return `You write in-game dialogue for a video game NPC.

NPC name: ${name}
${genre ? `Genre/setting: ${genre} (vocabulary, slang, and references should fit this world)\n` : ""}Bio: ${bio}
Tone/style: ${tone || "true to the bio"}
${avoidNote}
Write ${count} short voicelines (1-2 sentences each, speakable aloud, no stage directions, no emojis)
for each of these situations: ${situations.join(", ")}.
Stay strictly in character and keep every line distinct.`;
}

async function generate(body) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw Object.assign(new Error("Server is missing GEMINI_API_KEY"), { status: 500 });

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: buildPrompt(body) }] }],
        generationConfig: {
          temperature: 1,
          responseMimeType: "application/json",
          responseSchema: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: { situation: { type: "STRING" }, text: { type: "STRING" } },
              required: ["situation", "text"],
            },
          },
        },
      }),
    }
  );
  if (!res.ok) {
    const detail = await res.text();
    throw Object.assign(new Error(`Gemini error ${res.status}: ${detail.slice(0, 300)}`), { status: 502 });
  }
  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw Object.assign(new Error("Empty response from model"), { status: 502 });
  return JSON.parse(text);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
      if (raw.length > 20_000) { reject(Object.assign(new Error("Payload too large"), { status: 413 })); req.destroy(); }
    });
    req.on("end", () => { try { resolve(JSON.parse(raw)); } catch { reject(Object.assign(new Error("Invalid JSON"), { status: 400 })); } });
  });
}

const send = (res, status, obj) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(obj));
};

http.createServer(async (req, res) => {
  try {
    if (req.method === "POST" && req.url === "/api/generate") {
      if (limited(req.socket.remoteAddress)) {
        log("warn", "rate_limited", { ip: req.socket.remoteAddress });
        return send(res, 429, { error: "Slow down - try again in a minute." });
      }
      const b = await readJson(req);
      const name = String(b.name || "").trim().slice(0, 80);
      const bio = String(b.bio || "").trim().slice(0, 4000);
      if (!name || bio.length < 10) return send(res, 400, { error: "Provide a name and a bio (10+ characters)." });
      const situations = [...new Set(
        (Array.isArray(b.situations) ? b.situations : []).map((s) => String(s).replace(/\s+/g, " ").trim().slice(0, 40)).filter(Boolean)
      )].slice(0, 12); // keep in sync with MAX_SITUATIONS in public/app.js
      if (!situations.length) return send(res, 400, { error: "Pick at least one situation." });
      const count = Math.min(Math.max(parseInt(b.count) || 2, 1), 5);
      const avoid = (Array.isArray(b.avoid) ? b.avoid : []).map((a) => String(a).replace(/\s+/g, " ").trim().slice(0, 300)).filter(Boolean).slice(0, 10);
      const started = Date.now();
      const genre = String(b.genre || "").replace(/\s+/g, " ").trim().slice(0, 60);
      const lines = await generate({ name, genre, bio, tone: String(b.tone || "").slice(0, 200), situations, count, avoid });
      log("info", "generate_ok", { npc: name, genre, situations, count, avoid: avoid.length, lines: lines.length, ms: Date.now() - started });
      return send(res, 200, { lines });
    }

    // Static files
    const rel = req.url.split("?")[0] === "/" ? "/index.html" : decodeURIComponent(req.url.split("?")[0]);
    const file = path.join(PUBLIC, path.normalize(rel));
    if (!file.startsWith(PUBLIC)) return send(res, 403, { error: "Forbidden" });
    fs.readFile(file, (err, buf) => {
      if (err) return send(res, 404, { error: "Not found" });
      res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
      res.end(buf);
    });
  } catch (e) {
    log("error", "request_failed", { method: req.method, url: req.url, status: e.status || 500, message: e.message });
    send(res, e.status || 500, { error: e.message });
  }
}).listen(PORT, "0.0.0.0", () => log("info", "server_start", { port: PORT, model: MODEL }));
