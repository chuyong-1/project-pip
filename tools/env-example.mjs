// Writes .env.example from the settings list in src/settings.js, so it names every setting you can change, with its
// default and what it does. Run after adding a setting: node tools/env-example.mjs
// (test/settings.test.js checks .env.example is up to date.)
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { SETTINGS } from "../src/settings.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function envExample() {
  const out = [
    "# Copy this file to \".env\" (optional) and take the # off a line to change that setting.",
    "# Every setting Pip reads is listed in src/settings.js; this file is made from it (node tools/env-example.mjs).",
    "# /doctor shows the ones you changed. Chat stays on Claude Haiku whatever is set here (CLAUDE.md, rule 3).",
    "",
  ];
  for (const [name, s] of Object.entries(SETTINGS)) {
    if (s.internal) continue;
    const def = typeof s.default === "function" ? "" : s.kind === "on" ? "1" : s.kind === "off" ? "0" : String(s.default);
    out.push(`# ${s.about}${s.kind === "on" ? " (0 turns it off)" : s.kind === "off" ? " (1 turns it on)" : s.kind === "choice" ? ` (${s.choices.join(" | ")})` : ""}`);
    out.push(name === "ANTHROPIC_API_KEY" ? `${name}=` : `# ${name}=${def}`);
  }
  return out.join("\n") + "\n";
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.writeFileSync(path.join(root, ".env.example"), envExample());
  console.log("Wrote .env.example");
}
