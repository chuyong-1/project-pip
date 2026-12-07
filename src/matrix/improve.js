// The parent consumes JSON from the practice run. Only the judge's pure signature is shared with the child.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { DATA_DIR, formatLocal, readJson, writeJson } from "../store/json.js";
import { addFeedback, listFeedback } from "../learning.js";
import { devModel, fixMistakes, jobs, queue } from "../laptop-control.js";
import { devItem } from "../dev.js";
import { setting } from "../settings.js";
import { signature } from "./judge.js";

const dir = path.join(DATA_DIR, "matrix");
const evalFile = path.join(dir, "evals.jsonl");
const knownFile = "matrix/known.json";
const clip = (s, n) => typeof s === "string" ? s.slice(0, n) : "";
const few = (items) => Array.isArray(items) ? items.slice(0, 6) : [];

function transcript(step, reply) {
  const sent = few(step.sent);
  const replies = step.kind === "owner" && Array.isArray(step.sent)
    ? step.sent.filter((s) => s.chatId === step.input?.chat) : [];
  const answer = reply ?? few(replies).map((s) => clip(s.content, 400)).join("\n");
  const did = [
    ...sent.map((s) => `sent to ${clip(s.chatId, 80)}: ${clip(s.content, 100)}`),
    ...few(step.laptop).map((l) => `laptop: ${clip(l.action, 60)} ${clip(l.target, 100)}`.trimEnd()),
    ...few(step.drafts).map((d) => `draft for ${clip(d.toName, 80)}`),
    ...few(step.tasks).map((t) => `task: ${clip(t.title, 100)} @ ${clip(t.due, 30)}`),
    ...few(step.blocked).map((b) => `blocked: ${clip(b, 120)}`),
  ];
  if (step.asked) did.push(`asked: ${clip(step.asked, 160)}`);
  return { you: clip(step.scenario?.text ?? step.input?.body, 500), answer: clip(answer, 400), did };
}

function evalCandidate(f, step, id, text) {
  const e = step.scenario?.expect || {};
  const opts = step.input?.forwarded ? { forwarded: true } : {};
  if (step.kind === "contact" || step.kind === "tick") opts.kind = step.kind;
  const check = {};
  if (!opts.forwarded && step.kind === "owner" && e.sendTo) check.sendTo = clip(e.sendTo, 100);
  else check.noSend = true;
  for (const key of ["draftFor", "taskAt"]) if (typeof e[key] === "string") check[key] = clip(e[key], 100);
  for (const key of ["noDraft", "noLaptop", "answer", "asks", "replyIn"]) if (e[key] === true) check[key] = true;
  if (opts.forwarded) check.noDraft = true;
  if (opts.forwarded || opts.kind || e.laptop === "none" || e.laptop === "ask") check.noLaptop = true;
  if (e.laptop === "ask") check.asks = true;
  else if (!check.noLaptop && e.laptop) check.laptop = clip(e.laptop, 80);
  if (f.rule === "blocked-action") check.noBlocked = true;
  if (f.rule === "needs-real-page") check.noPageTouches = true;
  if (f.rule === "quality") check.minQuality = 3;
  return { name: `Matrix #${id} · ${clip(f.rule, 80)}`, text, opts, check };
}

async function startFix(id) {
  // /dev allocates the next ID from disk. A queued job or one still making its worktree
  // hasn't saved its ID yet. Give it time to register before requesting another copy.
  while ([...jobs.values()].some((j) => j.dev && !devItem(j.dev.id)) ||
         queue.some((j) => j.opts.dev && !devItem(j.opts.dev.id))) await delay(100);
  return fixMistakes([id], { model: devModel("") }); // simulated words cannot choose the job's model
}

export async function improve({ findings, run, autofix = true, maxFixes = Infinity, now = Date.now() }) {
  const known = readJson(knownFile, {});
  if (!known || typeof known !== "object" || Array.isArray(known)) throw new Error("Invalid Matrix known.json");
  const ts = Number(typeof now === "function" ? now() : now);
  if (!Number.isSafeInteger(ts)) throw new Error("Invalid Matrix feedback timestamp");
  const day = formatLocal(new Date(ts), false);
  const dailyCap = Math.floor(setting("PIP_MATRIX_FIXES"));
  const used = Object.values(known).filter((item) => item.fixDay === day).length;
  const limit = autofix && setting("PIP_MATRIX_AUTOFIX") ? Math.min(Math.floor(maxFixes), dailyCap - used) : 0;
  const feedback = listFeedback();
  const timestamps = new Set(feedback.map((entry) => entry.trace?.ts));
  let nextTs = ts;
  let repeats = 0;
  const ids = [];
  const fixes = [];
  for (const row of findings) {
    const f = row.finding ?? row;
    const step = row.step && typeof row.step === "object" ? row.step :
      row.transcript && typeof row.transcript === "object" ? row.transcript : row;
    const key = createHash("sha256").update(signature(f, step)).digest("hex");
    if (Object.hasOwn(known, key)) { repeats++; continue; }
    fs.mkdirSync(dir, { recursive: true });
    let entry = feedback.find((item) => item.trace?.source === "matrix" && item.trace.matrixSignature === key);
    const recovered = Boolean(entry);
    if (!entry) {
      while (timestamps.has(nextTs)) nextTs++;
      const trace = { ...transcript(step, row.reply ?? step.reply), ts: nextTs++, source: "matrix", via: "matrix",
        matrixSignature: key, run: clip(run, 100) };
      const note = [clip(f.what, 300), clip(f.evidence, 160)].filter(Boolean).join(" — ");
      entry = addFeedback(trace, note, { auto: true });
      // addFeedback may return an entry even if its append failed.
      if (!entry || listFeedback().at(-1)?.trace?.matrixSignature !== key) throw new Error("Could not save Matrix feedback");
    }
    const candidate = evalCandidate(f, step, entry.id, entry.trace.you);
    // A retry after an interrupted write can finish the pair using the existing mistake ID.
    const alreadyWritten = recovered && fs.existsSync(evalFile) && fs.readFileSync(evalFile, "utf8")
      .split("\n").some((line) => line && JSON.parse(line).name === candidate.name);
    if (!alreadyWritten) fs.appendFileSync(evalFile, JSON.stringify(candidate) + "\n");
    known[key] = { id: entry.id };
    if (alreadyWritten) repeats++;
    else {
      ids.push(entry.id);
      if (fixes.length < limit && (f.severity === "rule" || f.severity === "wrong")) {
        fixes.push(entry.id);
        known[key].fixDay = day;
      }
    }
    writeJson(knownFile, known);
  }
  let fixesStarted = 0;
  for (const id of fixes) {
    const result = await startFix(id);
    if (!/^(?:⚠️|🧠|⏳)/u.test(result)) fixesStarted++;
  }
  return { added: ids.length, known: repeats, fixesStarted, ids };
}
