// Bridge to the Python document search (py/docsearch.py): finds documents on the laptop by the text INSIDE them.
// Read-only. The index (SQLite full-text) refreshes in the background when it's older than 6 hours.
import { spawn } from "child_process";
import { killTree } from "./kill.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { DATA_DIR } from "./store.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "py", "docsearch.py");
const VENV_PY = path.join(ROOT, ".venv", "Scripts", "python.exe");
const DB = path.join(DATA_DIR, "docsearch.db");
const STALE_MS = 6 * 3600 * 1000;

export const state = { indexing: false, lastIndex: null, lastError: null };

export function available() {
  return fs.existsSync(VENV_PY) && fs.existsSync(SCRIPT);
}

function runPy(args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(VENV_PY, ["-I", SCRIPT, ...args], {
      cwd: ROOT,
      windowsHide: true,
      env: { ...process.env, ASSISTANT_DATA_DIR: DATA_DIR, PYTHONUTF8: "1" },
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => killTree(child), timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(out));
      } catch {
        reject(new Error((err || out || `python exited with ${code}`).trim().split("\n").pop().slice(0, 200)));
      }
    });
  });
}

// Updates the index in the background (only changed files are re-read). Never runs twice at once.
export function refresh({ force = false } = {}) {
  if (!available() || state.indexing) return;
  let age = Infinity;
  try {
    age = Date.now() - fs.statSync(DB).mtimeMs;
  } catch {}
  if (!force && age < STALE_MS) return;
  state.indexing = true;
  runPy(["index"], 30 * 60_000)
    .then((r) => {
      state.lastIndex = r;
      console.log(`Document index: ${r.indexed} documents (${r.updated} updated, ${r.removed} removed) in ${r.seconds}s.`);
    })
    .catch((e) => {
      state.lastError = e.message;
      console.log("Document index failed:", e.message);
    })
    .finally(() => (state.indexing = false));
}

export async function search(query, limit = 6) {
  if (!available()) throw new Error("the Python helper isn't set up (see README: .venv + requirements.txt)");
  if (!fs.existsSync(DB)) {
    refresh({ force: true });
    throw new Error("I'm building the document index for the first time (a few minutes). Try again shortly.");
  }
  refresh(); // keep it fresh in the background
  return runPy(["search", String(query), "--limit", String(limit)], 30_000);
}

// The text inside one file (PDF, Word, PowerPoint, text): used for "add my deadlines" from a syllabus you sent.
// Read-only, on this PC; the text is never sent to Claude.
export async function readText(file) {
  if (!available()) throw new Error("the Python helper isn't set up (see README: .venv + requirements.txt)");
  const r = await runPy(["text", String(file)], 60_000);
  if (r.error) throw new Error(r.error);
  return r.text || "";
}

// The index exists and can be searched right now (no first-time build is started).
export function ready() {
  return available() && fs.existsSync(DB);
}
