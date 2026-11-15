// The Search and Files views, and the QR code shown while WhatsApp is being linked.
import fs from "fs";
import * as index from "../messages.js";
import { status, FILES_DIR } from "../core.js";
import { L, wrap, TEAL } from "./text.js";

export function resultLines(results, empty, width, files) {
  if (!results) return [L(empty, { dim: true })];
  if (!results.items.length) return [L(`Nothing found for “${results.query}”.`, { dim: true })];
  const took = results.ms !== undefined ? ` in ${results.ms < 1 ? results.ms.toFixed(2) : Math.round(results.ms)} ms` : "";
  const out = [L(`${results.items.length} result(s) for “${results.query}”${took}${files ? "   (/get N to fetch a file)" : ""}`, { dim: true }), L("")];
  results.items.forEach((m, i) => {
    out.push(...wrap(index.describe(m), width - 6).map((t, j) => (j ? L(`     ${t}`) : { parts: [{ text: `${String(i + 1).padStart(3)}. `, color: TEAL }, { text: t, color: m.hasMedia ? "#fbbf24" : undefined }] })));
  });
  return out;
}

export function fileLines(data, results, width) {
  const out = resultLines(results, "Type part of a file name to find it in your chats. Then /get N.", width, true);
  let saved = [];
  try {
    saved = fs.readdirSync(FILES_DIR).sort().reverse().slice(0, 10);
  } catch {}
  if (saved.length) {
    out.push(L(""), L(`Saved files (${FILES_DIR})`, { dim: true, bold: true }));
    for (const f of saved) out.push(L(`  📎 ${f.replace(/^\d+_/, "")}`, { dim: true }));
  }
  return out;
}

export function qrLines() {
  return [
    L("Link WhatsApp: on your phone open WhatsApp → Settings → Linked devices → Link a device, and scan:", { color: TEAL, bold: true }),
    L(""),
    ...status.qr.split("\n").map((t) => L(t)),
  ];
}
