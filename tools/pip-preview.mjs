// Draws every Pip pose into tools/pip-preview.html so the sprite can be checked visually. Run: node tools/pip-preview.mjs
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { pixels, W } from "../src/mascot.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const poses = {
  idle: { eyes: "open", mouth: "smile", paw: "down", tail: 0, yarn: { x: 3, f: 0 } },
  "yarn (bat)": { eyes: "open", mouth: "open", paw: "reach", tail: 1, yarn: { x: 1, f: 1 } },
  groom: { eyes: "happy", mouth: "tongue", paw: "lick", tail: 2, yarn: { x: 3, f: 0 } },
  butterfly: { eyes: "right", mouth: "open", paw: "up", tail: 0, yarn: { x: 3, f: 0 }, butterfly: { x: 22, y: 1, f: 0 } },
  yawn: { eyes: "sleep", yawn: true, paw: "down", tail: 1, yarn: { x: 3, f: 0 } },
  stretch: { eyes: "happy", mouth: "smile", paw: "stretch", tail: 2, yarn: { x: 3, f: 0 } },
  wave: { eyes: "happy", mouth: "open", paw: "up", blush: true, tail: 1, yarn: { x: 3, f: 0 } },
  think: { eyes: "think", mouth: "hmm", paw: "chin", tail: 0, yarn: { x: 3, f: 0 } },
  work: { eyes: "effort", mouth: "effort", paw: "type", laptop: true, typing: 1, sweat: 0, blush: true, tail: 1, yarn: { x: 3, f: 0 } },
  "happy + idea": { eyes: "happy", mouth: "open", paw: "up", blush: true, jump: true, sparkle: 0, bulb: true, tail: 0 },
  pet: { eyes: "heart", mouth: "smile", paw: "down", blush: true, hearts: 1, tail: 1 },
  sleep: { eyes: "sleep", mouth: "sleep", paw: "down", tail: 2, earTwitch: true },
};
const px = 7;
let html = `<!doctype html><meta charset="utf-8"><title>Pip poses</title>
<body style="margin:0;background:#15161a;color:#ccc;font:13px system-ui;padding:16px">
<div style="display:flex;flex-wrap:wrap;gap:18px">`;
for (const [name, pose] of Object.entries(poses)) {
  html += `<div><div style="margin-bottom:4px">${name}</div><div style="display:grid;grid-template-columns:repeat(${W},${px}px);grid-auto-rows:${px}px">`;
  for (const row of pixels(pose)) for (const c of row) html += `<i style="background:${c || "transparent"}"></i>`;
  html += "</div></div>";
}
fs.writeFileSync(path.join(here, "pip-preview.html"), html + "</div></body>");
// Also save the raw pixels for tools/pip_sheet.py (Python) to turn into a PNG sprite sheet.
fs.writeFileSync(path.join(here, "pip-poses.json"), JSON.stringify(Object.fromEntries(Object.entries(poses).map(([n, p]) => [n, pixels(p)]))));
console.log("wrote tools/pip-preview.html and tools/pip-poses.json");
