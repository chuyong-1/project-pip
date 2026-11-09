// One-off refactor: splits src/core.js into focused modules by moving exact line ranges (code is moved, not rewritten).
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync("src/core.js", "utf8").split("\n");
const L = (a, b) => src.slice(a - 1, b).join("\n"); // inclusive, 1-based

const modules = {
  "ctx.js": {
    doc: `// Shared state and helpers for Pip's engine: events, status, the work queue, messages in flight.`,
    body: [L(29, 80).replace("const { Client, LocalAuth } = pkg;\n", ""), L(607, 631)],
  },
  "wa.js": {
    doc: `// WhatsApp side: writing to YOUR self-chat only, sending/downloading files, who-am-I, and indexing chats (read-only).`,
    body: [L(82, 92), L(193, 242), L(495, 537), L(790, 825), L(846, 957)],
  },
  "files.js": {
    doc: `// Finding WhatsApp files, downloading them, and saving them safely on the laptop.`,
    body: [L(140, 192), L(243, 271), L(296, 316)],
  },
  "laptop-control.js": {
    doc: `// Laptop control (owner-approved: "safe actions + yes") and background Claude Code jobs.`,
    body: [L(407, 494), L(538, 598)],
  },
  "mail-bridge.js": {
    doc: `// Gmail, read-only and only when you ask.`,
    body: [L(958, 1000)],
  },
  "commands.js": {
    doc: `// Everything you type: your own commands first, then Pip (tasks) or plain Claude Haiku. Plus the actions the AI can use.`,
    body: [L(94, 139), L(317, 406), L(599, 606), L(633, 789), L(826, 845)],
  },
  "core.js": {
    doc: `// Pip's engine entry point: starts WhatsApp, wires up events, timers and reminders.
// HARD RULES (see CLAUDE.md): reads your chats into a private search index on this PC; writes freely only to your own
// "Message yourself" chat; messages to anyone else are drafts sent only after you approve; cheapest Claude model only.`,
    body: [L(272, 295), L(1001, src.length)],
    head: `import "dotenv/config";`,
  },
};

// Mutable state shared across modules lives on ctx (ES module bindings can't be reassigned by importers).
const toCtx = (code) =>
  code
    .replace(/\bmyId\b/g, "ctx.myId")
    .replace(/\bselfChatId\b/g, "ctx.selfChatId")
    .replace(/\bmailBusy\b/g, "ctx.mailBusy")
    .replace(/(^|[^.\w])wa\b(?!\s*:)/gm, "$1ctx.wa")
    .replace(/\bjobs\.size\b(?=\s*\|\|\s*ctx\.mailBusy|\s*\|\|)/g, "(status.jobsRunning || 0)");

const ctxDecl = `export const ctx = { wa: null, myId: null, selfChatId: null, mailBusy: false };`;

// Pass 1: build bodies and export every top-level declaration.
const exportsOf = {};
for (const [file, m] of Object.entries(modules)) {
  let code = m.body.join("\n\n");
  if (file === "ctx.js") {
    code = code
      .replace(/^let wa = null;\n/m, "")
      .replace(/^let myId = null;.*\n/m, "")
      .replace(/^let selfChatId = null;.*\n/m, "")
      .replace(/^let readyOnce = false;\n/m, "");
  }
  if (file === "mail-bridge.js") code = code.replace(/^let mailBusy = false;\n/m, "");
  code = toCtx(code);
  if (file === "ctx.js") code = ctxDecl + "\n" + code;
  if (file === "core.js") code = `let readyOnce = false;\nconst { Client, LocalAuth } = pkg;\n` + code;
  if (file !== "core.js") {
    code = code
      .replace(/^(async function|function) /gm, "export $1 ")
      .replace(/^(const|let) (\w+) =/gm, (s, kw, name) => (kw === "let" ? s : `export const ${name} =`))
      .replace(/^export export /gm, "export ");
  }
  m.code = code;
  exportsOf[file] = [...code.matchAll(/^export (?:async function|function|const) (\w+)/gm)].map((x) => x[1]);
}
// core.js keeps its own exported names
exportsOf["core.js"] = [...modules["core.js"].code.matchAll(/^export (?:async function|function|const) (\w+)/gm)].map((x) => x[1]);

const EXTERNAL = `import fs from "fs";
import os from "os";
import path from "path";
import { EventEmitter } from "events";
import { fileURLToPath } from "url";
import pkg from "whatsapp-web.js";
import qrcode from "qrcode-terminal";
import Anthropic from "@anthropic-ai/sdk";
import * as store from "./store.js";
import * as index from "./messages.js";
import * as usage from "./usage.js";
import * as laptop from "./laptop.js";
import * as gmail from "./gmail.js";
import { handleMessage, startFreshChat, chatWithHaiku } from "./brain.js";
import { findClaude } from "./claude-cli.js";
import { enforceRules, registerSelfChat, isSelfChat, sendToSelf, sendApprovedDraft } from "./whatsapp-guard.js";`;

// Pass 2: add imports between our modules, only for names actually used.
const order = ["ctx.js", "wa.js", "files.js", "laptop-control.js", "mail-bridge.js", "commands.js", "core.js"];
for (const file of order) {
  const m = modules[file];
  const own = new Set(exportsOf[file]);
  const imports = [];
  for (const other of order) {
    if (other === file || other === "core.js") continue;
    const names = exportsOf[other].filter((n) => !own.has(n) && new RegExp(`(^|[^.\\w])${n}\\b`, "m").test(m.code));
    if (names.length) imports.push(`import { ${names.join(", ")} } from "./${other}";`);
  }
  const externals = EXTERNAL.split("\n").filter((line) => {
    const names = line.match(/import (?:\* as )?\{?\s*([^}]+?)\s*\}? from/)[1].split(",").map((s) => s.trim());
    return names.some((n) => new RegExp(`(^|[^.\\w])${n}\\b`).test(m.code));
  });
  const head = [m.head, m.doc, ...externals, ...imports].filter(Boolean).join("\n");
  fs.writeFileSync(path.join("src", file), `${head}\n\n${m.code.trim()}\n`);
  console.log(`${file.padEnd(18)} ${m.code.split("\n").length} lines · exports: ${exportsOf[file].length}`);
}
