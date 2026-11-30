// The Drafts view.
import { L, block, TEAL } from "./text.js";
import { friendly } from "./tasks.js";

// Drafts waiting for your yes, newest first: what ↑↓ move through on the Drafts tab.
export const draftOrder = (drafts) => drafts.filter((d) => d.status === "pending").reverse();

export function draftLines(data, width, selId = null) {
  const pending = draftOrder(data.drafts);
  const out = [L("Drafts wait here until you say send.  (↑↓ pick · Enter = send, asks y/n · send #N sends now · /discard N)", { color: TEAL }), L("")];
  if (!pending.length) out.push(L("No drafts. Try: tell Sam I'll be 10 minutes late", { dim: true }));
  for (const d of pending) {
    const sel = d.id === selId;
    out.push({ sel, parts: [{ text: sel ? "▶ " : "", color: TEAL, bold: true }, { text: `#${d.id} `, dim: true }, { text: `→ ${d.toName}`, bold: true, color: sel ? TEAL : undefined }, { text: `  written ${friendly(d.created)}`, dim: true }, { text: sel ? "   ↵ send (asks y/n)" : "", color: TEAL }] });
    out.push(...block(`“${d.text}”`, width, {}, "   "));
    out.push(L(`   /send ${d.id}   /discard ${d.id}`, { dim: true }), L(""));
  }
  const old = data.drafts.filter((d) => d.status !== "pending").slice(-6).reverse();
  if (old.length) {
    out.push(L("History", { dim: true, bold: true }));
    for (const d of old) {
      const color = d.status === "sent" ? TEAL : d.status === "failed" ? "#ef4444" : undefined;
      // ✓✓ when WhatsApp says it reached their phone (src/delivery.js), ✓ when it's only sent so far.
      const tick = d.status === "sent" ? (d.delivered ? ` ✓✓ delivered ${friendly(d.delivered)}` : " ✓") : "";
      out.push({ parts: [{ text: `  ${d.status}`, color, dim: !color }, { text: tick, color: TEAL }, { text: `  #${d.id} → ${d.toName}: ${d.text}`, dim: true }] });
    }
  }
  return out;
}
