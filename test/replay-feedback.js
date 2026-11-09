// Replays every mistake you flagged (👎 / "wrong") against today's Pip and shows then vs now, side by side.
// Run: npm run feedback          (all)      npm run feedback -- 3 5   (just #3 and #5)
// Uses real Claude Haiku (a cent or two). Nothing is done for real: every action is only recorded.
// Your flagged messages are read from data/feedback.jsonl; the replay itself runs in a throwaway folder.
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const realData = process.env.ASSISTANT_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const feedbackFile = path.join(realData, "feedback.jsonl");
const all = fs.existsSync(feedbackFile) ? fs.readFileSync(feedbackFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const pick = process.argv.slice(2).map(Number).filter(Boolean);
const items = pick.length ? all.filter((f) => pick.includes(f.id)) : all;
if (!items.length) {
  console.log(all.length ? "No flagged mistakes with those numbers." : "No flagged mistakes yet. Reply 👎 or \"wrong: …\" to a Pip answer to add one.");
  process.exit(0);
}

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pip-replay-"));
delete process.env.ANTHROPIC_API_KEY;
const store = await import("../src/store.js");
const brain = await import("../src/brain.js");

const recorder = () => {
  const did = [];
  const note = (what) => async (...a) => (did.push(`${what}: ${a.filter((x) => typeof x === "string").join(" ").slice(0, 100)}`), "");
  const actions = new Proxy(
    { draft: (to, text) => (did.push(`draft to ${to}: “${String(text).slice(0, 80)}”`), ""), project: async (p) => (did.push(`project ${p.action} “${p.query || p.name || ""}”${p.instruction ? `: ${p.instruction.slice(0, 80)}` : ""}`), ""), laptop: async (a, t) => (did.push(`laptop ${a}${t ? `: ${String(t).slice(0, 100)}` : ""}`), "") },
    { get: (o, k) => o[k] || note(String(k)) },
  );
  return { did, actions };
};

brain.warmUp();
await new Promise((r) => setTimeout(r, 3000));
for (const f of items) {
  const t = f.trace || {};
  for (const x of fs.readdirSync(store.DATA_DIR)) fs.rmSync(path.join(store.DATA_DIR, x), { recursive: true, force: true });
  // Put back the exchange just before it (when the note has one) and the areas it was in.
  if (t.before?.you) store.rememberExchange(t.before.you, t.before.answer || "", "whatsapp", "pip", null, t.before.lanes);
  const lastLanes = t.before?.lanes?.length ? t.before.lanes : t.areas;
  if (lastLanes?.length) store.saveState({ ...store.loadState(), lastLanes });
  const { did, actions } = recorder();
  let reply = "";
  try {
    reply = await brain.handleMessage(String(t.you || "").replace(/^\[forwarded\] /, ""), actions, { forwarded: String(t.you || "").startsWith("[forwarded]") });
  } catch (e) {
    reply = `(error: ${e.message})`;
  }
  const now = brain.handleMessage.lastTrace?.did || [];
  console.log(`\n#${f.id} (${f.at}) you said: “${t.you}”${f.note ? `\n   you wanted: ${f.note}` : ""}`);
  console.log(`   THEN: ${(t.did || []).join("; ") || "?"}\n         “${String(t.answer || "").slice(0, 160)}”`);
  console.log(`   NOW:  ${(now.length ? now : did).join("; ") || "just replied"}\n         “${String(reply).split("\n")[0].slice(0, 160)}”`);
}
console.log("\n(The replay restores only the one exchange before each message, so long conversations may still differ.)");
process.exit(0);
