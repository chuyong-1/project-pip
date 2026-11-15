// The few pieces that draw with Ink: the prompt line, one line of a view, a row of Pip's picture, the speech bubble.
import React from "react";
import { Text } from "ink";
import { strWidth, wrap } from "./text.js";

const h = React.createElement;

// The prompt line: cursor where you are typing (at the START when empty, before the grey hint),
// scrolled sideways so the cursor always stays visible in long text.
export function promptParts({ text, pos }, placeholder, room) {
  if (!text) return [h(Text, { key: "c", inverse: true }, " "), h(Text, { key: "p", dimColor: true }, placeholder)];
  const chars = [...text];
  let start = 0;
  let before = chars.slice(0, pos);
  while (strWidth(before.slice(start).join("")) > room - 12 && start < before.length) start++;
  const shownBefore = (start ? "…" : "") + before.slice(start).join("");
  const at = chars[pos] ?? " ";
  let after = chars.slice(pos + 1).join("");
  const left = room - strWidth(shownBefore) - strWidth(at);
  if (strWidth(after) > left) after = [...after].slice(0, Math.max(0, left - 1)).join("") + "…";
  return [h(Text, { key: "b" }, shownBefore), h(Text, { key: "c", inverse: true }, at), h(Text, { key: "a" }, after)];
}

// ---- rendering helpers ----

export function Line({ line, width }) {
  if (line.parts) {
    return h(Text, { wrap: "truncate" }, ...line.parts.map((p, i) =>
      h(Text, { key: i, color: p.color, dimColor: p.dim, bold: p.bold }, p.text)));
  }
  return h(Text, { wrap: "truncate", color: line.color, dimColor: line.dim, bold: line.bold }, line.text || " ");
}

export function cellsToRow(cells, key) {
  // merge runs of equal style to keep the element count small
  const runs = [];
  for (const c of cells) {
    const last = runs[runs.length - 1];
    if (last && last.fg === c.fg && last.bg === c.bg) last.text += c.ch;
    else runs.push({ text: c.ch, fg: c.fg, bg: c.bg });
  }
  return h(Text, { key, wrap: "truncate" }, ...runs.map((r, i) => h(Text, { key: i, color: r.fg, backgroundColor: r.bg }, r.text)));
}

// Speech bubble at most `maxWidth` columns wide; long text wraps onto up to 3 lines instead of being cut off.
export function bubbleBox(text, maxWidth) {
  const inner = Math.max(4, maxWidth - 4);
  let rows = wrap(text, inner);
  if (rows.length > 3) {
    rows = rows.slice(0, 3);
    let last = rows[2];
    while (last && strWidth(last) > inner - 1) last = [...last].slice(0, -1).join("");
    rows[2] = last + "…";
  }
  const w = Math.max(...rows.map(strWidth));
  return [`╭${"─".repeat(w + 2)}╮`, ...rows.map((r) => `│ ${r}${" ".repeat(w - strWidth(r))} │`), `╰${"─".repeat(w + 2)}╯`];
}
