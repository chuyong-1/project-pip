// ---- Gemini, through Google's Antigravity CLI (`agy`), signed in with the owner's Google account (owner's requests,
// 2026-11-12: "i have gemini pro as well … use only good models on gemini"; Google switched the Gemini CLI off for
// personal and AI Pro accounts in June 2026, so: "i guess we can try the antigravity cli once") ----
// Runs `agy` headless (stream-json in and out; the prompt goes on stdin, never on the command line). Planning and
// reviews in its read-only "plan" mode; work in "accept-edits" (it may edit files in its workspace; commands, web pages
// and MCP tools would need an approval, which headless runs can't get, so they're refused; Pip runs the checks).
// Its workspace is the folder it runs in, so it only ever runs inside a project's folder or a self-fix copy
// (geminiAllowed), never from your home folder. It isn't used at all when its settings file loosens that
// (agySettingsProblem). Only its best Gemini model, never Flash, Lite or a non-Gemini model (bestGeminiModel).
import { spawn, spawnSync, execFile } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { record } from "../usage.js";
import { HOME, agySettingsProblem, geminiAllowed, geminiArgs } from "../seals.js";
import { outOfUsage } from "./limits.js";

export function findGemini() {
  if (process.env.AGY_EXE && fs.existsSync(process.env.AGY_EXE)) return process.env.AGY_EXE;
  const exe = path.join(process.env.LOCALAPPDATA || path.join(HOME, "AppData", "Local"), "agy", "bin", "agy.exe");
  return fs.existsSync(exe) ? exe : null;
}
export const AGY_SETTINGS = () => path.join(HOME, ".gemini", "antigravity-cli", "settings.json");
function readAgySettings() {
  try {
    return JSON.parse(fs.readFileSync(AGY_SETTINGS(), "utf8"));
  } catch {
    return null;
  }
}
// The sign-in lives in Windows Credential Manager, so Pip finds out on the first run: a run that says it isn't
// signed in puts Gemini aside for 30 minutes (the others carry on), and the owner is told how to sign in.
let geminiSignInFailedAt = 0;
export const __setGeminiSignIn = (at) => (geminiSignInFailedAt = at); // tests
export const geminiSignedIn = () => Date.now() - geminiSignInFailedAt > 30 * 60_000;
export const geminiReady = () => process.env.PIP_GEMINI !== "0" && Boolean(findGemini()) && geminiSignedIn() && !agySettingsProblem(readAgySettings());
// From `agy models` ("gemini-4-argon-high   Gemini 4 Argon (High)"): the best Gemini model there. Newest version
// first, then Carbon > Argon > Pro, then high effort (xhigh is slower, then medium). Never Flash, Lite, Nano, Gemma,
// or another company's model. A main-line name Pip hasn't seen yet (Google renames them: "gemini-4-hydrogen-high" on
// 2026-11-30) still counts, ranked with Argon, so a rename doesn't switch Gemini off.
export function bestGeminiModel(listing) {
  const family = (id) => (/carbon/.test(id) ? 3 : /pro/.test(id) && !/argon/.test(id) ? 1 : 2);
  const effort = (id) => (/-high$/.test(id) ? 3 : /-xhigh$/.test(id) ? 2 : /-medium$/.test(id) ? 1 : 0);
  const version = (id) => Number((id.match(/^gemini-(\d+(?:\.\d+)?)/) || [0, 0])[1]);
  const ids = String(listing || "")
    .split(/\r?\n/)
    .map((l) => (l.trim().match(/^(gemini-[a-z0-9.-]+)/i) || [])[1]?.toLowerCase())
    .filter((id) => id && version(id) && !/flash|lite|nano|gemma|preview|exp|embed|image|tts|audio|live/.test(id));
  return ids.sort((a, b) => version(b) - version(a) || family(b) - family(a) || effort(b) - effort(a))[0] || null;
}
let geminiModelCache = null;
export async function geminiModel() {
  if (process.env.PIP_GEMINI_MODEL) return process.env.PIP_GEMINI_MODEL;
  if (geminiModelCache && Date.now() - geminiModelCache.at < (geminiModelCache.id ? 6 * 3_600_000 : 5 * 60_000)) return geminiModelCache.id;
  const exe = findGemini();
  const listing = await new Promise((resolve) => {
    if (!exe) return resolve("");
    execFile(exe, ["models"], { encoding: "utf8", timeout: 60_000, windowsHide: true, cwd: os.tmpdir() }, (e, out) => resolve(String(out || "")));
  });
  geminiModelCache = { id: bestGeminiModel(listing), at: Date.now() };
  return geminiModelCache.id;
}
const NOT_SIGNED_IN = /auth(?:entication|enticate)? required|not (?:signed|logged) in|sign ?in|log ?in|credential|unauthenticated/i;

// The files under `dir` that git sees as changed (to catch a read-only run that edited something anyway).
function gitChanges(dir) {
  try {
    const r = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: dir, encoding: "utf8", timeout: 20_000, windowsHide: true });
    return r.status === 0 ? r.stdout : null;
  } catch {
    return null;
  }
}

export async function geminiRun({ prompt, readOnly, timeoutMs, job, onEvent, cwd }) {
  const exe = findGemini();
  if (!exe) throw Object.assign(new Error("the Antigravity CLI isn't installed"), { unavailable: true });
  if (!geminiAllowed(cwd)) throw new Error("Gemini only works inside a project's own folder");
  const problem = agySettingsProblem(readAgySettings());
  if (problem) throw Object.assign(new Error(`Pip won't use Gemini: ${problem}`), { unavailable: true });
  const model = await geminiModel();
  if (!model) throw Object.assign(new Error("no good Gemini model on this account (only Flash), or agy isn't signed in"), { unavailable: true });
  const before = readOnly ? gitChanges(cwd) : null;
  // A headless run ends at the first tool it isn't allowed (tested 2026-11-12: Flash tried a command first and the
  // run stopped with no answer), so it's told up front what it has.
  const rules = `How you work here: you can ${readOnly ? "read" : "read and edit"} files in this folder with your file tools. You cannot run commands or terminals, use the web or a browser, or call other tools: those are switched off and trying one ends your turn. Find files by reading folders, not with commands. ${readOnly ? "Don't change any file." : "Pip runs the tests itself after you finish."}\n\n`;
  const args = geminiArgs(readOnly, model, timeoutMs); // src/seals.js
  onEvent?.({ step: `Gemini (${model}) is working` });
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { cwd, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    if (job) job.children.add(child);
    let buf = "";
    let err = "";
    let result = null;
    const timer = setTimeout(() => {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }).on("error", () => {});
      reject(new Error(`time limit reached (${Math.round(timeoutMs / 60000)} min)`));
    }, timeoutMs + 60_000);
    const onLine = (line) => {
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        return;
      }
      if (ev.event === "result") result = ev.result || {};
      const s = ev.step_update;
      if (s?.step_type === "tool" && s.state === "DONE" && s.tool_info) {
        const p = s.tool_info.parameters || {};
        const file = p.Path || p.TargetFile || p.AbsolutePath || p.file_path || p.path; // agy 1.5: "Path"
        if (/write|edit|replace|create/i.test(s.tool_name || "") && file) onEvent?.({ file: String(file), step: `writing ${path.basename(String(file))}` });
        else if (s.tool_name) onEvent?.({ step: `Gemini: ${String(s.tool_name).replace(/_/g, " ")}` });
      }
    };
    child.stdout.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        onLine(buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
    });
    child.stderr.on("data", (d) => (err = (err + d).slice(-8000)));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      job?.children.delete(child);
      if (buf.trim()) onLine(buf);
      if (job?.cancelled) return reject(new Error("stopped by you"));
      record({ cost: 0, usage: { input_tokens: result?.usage?.total_tokens || 0 }, kind: `gemini-${model}` });
      const status = String(result?.status || "");
      const failure = result?.error ? String(result.error) : status && !["SUCCESS", "WAITING"].includes(status) ? `status ${status}` : null;
      if (!result?.response && (failure || code)) {
        const why = failure || err.trim().split("\n").filter(Boolean).pop() || `exit code ${code}`;
        if (NOT_SIGNED_IN.test(why) && !outOfUsage(why)) {
          geminiSignInFailedAt = Date.now();
          return reject(Object.assign(new Error("Gemini isn't signed in (open a terminal, run agy once and sign in with Google)"), { unavailable: true }));
        }
        return reject(new Error(`Gemini stopped: ${why}`.slice(0, 300)));
      }
      // Cut short by a tool it isn't allowed, with nothing to show: the next agent does this step instead.
      const denied = (result?.denied_actions || []).map((d) => d.action || d.display_name).filter(Boolean);
      if (!String(result?.response || "").trim() && denied.length) {
        return reject(Object.assign(new Error(`Gemini stopped: it needed ${[...new Set(denied)].join(", ")}, which Pip doesn't allow it`), { unavailable: true }));
      }
      // A read-only run must leave the folder as it found it.
      const changed = readOnly && before !== null && gitChanges(cwd) !== before ? "Gemini changed files during a read-only run" : null;
      resolve({ text: String(result?.response || "").trim(), cost: 0, denied: 0, error: changed || failure, changedFiles: Boolean(changed), session: result?.conversation_id || null });
    });
    child.stdin.end(`${JSON.stringify({ event: "user", message: { content: rules + prompt } })}\n`);
  });
}
