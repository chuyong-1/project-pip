// The Chat view.
import * as store from "../store.js";
import { L, block, hhmm, TEAL } from "./text.js";

// One timeline: AI conversation + command replies, in time order, then messages still waiting for an answer.
export function chatLines(data, width, local = [], inflight = []) {
  const out = [];
  const timeline = [
    ...data.history.map((h) => ({ ...h, ts: h.ts || store.parseLocal(h.at)?.getTime() || 0, kind: "ai" })),
    ...local.map((l) => ({ ...l, kind: "cmd" })),
  ].sort((a, b) => a.ts - b.ts);
  if (!timeline.length && !inflight.length) {
    out.push(L("Say hi! Type below, or text your “Message yourself” chat on WhatsApp.", { dim: true }));
    out.push(L("Try: remind me to call mom at 6pm · tell Sam I'm running late · /pet", { dim: true }));
  }
  const where = (s) => (s === "whatsapp" ? "WhatsApp" : "here");
  for (const e of timeline) {
    out.push(L(`› you  ${hhmm(e.ts)} · ${where(e.source)}`, { color: "#60a5fa", bold: true }));
    out.push(...block(e.you, width, {}));
    if (e.kind === "ai") out.push(e.who === "haiku" ? L("✦ Claude Haiku", { color: "#c4b5fd", bold: true }) : L("✻ Pip", { color: TEAL, bold: true }));
    out.push(...block(e.reply ?? e.assistant, width, { color: "#d1d5db" }));
    out.push(L(""));
  }
  // Waiting for an answer (hide one that has just been saved to the history, to avoid a double for a split second).
  const answered = new Set(data.history.filter((h) => h.ts).map((h) => h.you));
  const dots = ".".repeat((Date.now() / 400) % 4 | 0);
  for (const m of inflight) {
    if (answered.has(m.text) && data.history.some((h) => h.you === m.text && h.ts >= m.ts)) continue;
    out.push(L(`› you  ${hhmm(m.ts)} · ${where(m.source)}`, { color: "#60a5fa", bold: true }));
    out.push(...block(m.text, width, {}));
    out.push(m.state === "thinking" ? L(`✻ Pip is thinking${dots}`, { color: TEAL }) : L("⏳ queued, Pip will get to it next", { dim: true }));
    out.push(L(""));
  }
  return out;
}
