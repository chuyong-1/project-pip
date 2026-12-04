// Voice notes (owner's choice, 2026-11-15: the "Voice notes" upgrade): a voice note YOU record in your self-chat is
// turned into text ON THIS PC (faster-whisper, a small local speech model; the audio never leaves the laptop) and then
// handled exactly like the same words typed. Only your own voice notes count (classify in src/incoming.js: a forwarded
// voice note is someone else's voice and stays a file; other chats are data). The audio file is deleted right after,
// like screenshots. PIP_VOICE=0 turns it off; PIP_VOICE_MODEL picks the model (default "base").
//
// One hard limit (rule 1): a waiting yes/no gate (send a draft, run a job, shut down) is NEVER answered by voice.
// Speech can be misheard, and the final yes must be typed by you. voiceGate() decides that, in code, tested offline.
import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { findPython } from "./laptop.js";
import { setting } from "./settings.js";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "tools", "transcribe.py");

const MODEL = () => setting("PIP_VOICE_MODEL");

let transcriber = null; // tests inject one; real runs use python tools/transcribe.py
export const __setTranscriber = (fn) => (transcriber = fn);

export const voiceOn = () => setting("PIP_VOICE") && Boolean(transcriber || findPython());

// The text in an audio file, or "" when no words could be made out. Throws when speech-to-text isn't set up.
export function transcribe(file, { timeoutMs = 180_000 } = {}) {
  if (transcriber) return Promise.resolve(transcriber(file)).then((t) => String(t || "").trim());
  const py = findPython();
  if (!py) throw new Error("Python isn't installed, so I can't turn speech into text");
  return new Promise((resolve, reject) => {
    const child = spawn(py, [SCRIPT, file, MODEL()], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => (clearTimeout(timer), reject(e)));
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out.trim()) return reject(new Error(/no module named/i.test(err) ? "faster-whisper isn't installed (pip install faster-whisper)" : err.trim().split("\n").pop() || `exit ${code}`));
      resolve(out.trim());
    });
  });
}

// A short spoken answer that sounds like a yes (or a no) to something Pip is waiting on.
const YES_NO = /^(?:y|yes|yeah|yep|ya|haa?n?|ok(?:ay)?|sure|go ahead|do it|send(?: it)?|confirm|n|no|nope|nah|cancel|stop|don'?t)[.!,\s]*$/i;

// What to do with a transcript, decided by code (tested in test/voice.test.js):
//   { run: text }    handle it like the same words typed
//   { block: text }  don't run it; tell the owner this instead
export function voiceGate(text, { confirmPending = false } = {}) {
  const t = String(text || "").trim();
  if (!t) return { block: "🎙️ I got your voice note but couldn't make out any words. Try again closer to the mic, or type it." };
  if (confirmPending && YES_NO.test(t)) {
    return { block: `🎙️ I heard “${t}” — but a yes or no to something waiting (a send, a job, a shutdown) has to be *typed*, since voice can be misheard. Type *yes* or *no*.` };
  }
  return { run: t };
}

export function deleteQuietly(file) {
  try {
    fs.unlinkSync(file);
  } catch {}
}
