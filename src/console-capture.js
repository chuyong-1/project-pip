// Captures console output (and stray stderr writes) so it doesn't break the terminal UI.
// Everything goes to the Log view and to data/assistant.log.
import fs from "fs";
import path from "path";
import { EventEmitter } from "events";
import { DATA_DIR } from "./store.js";

export const logs = new EventEmitter();
export const lines = [];
const FILE = path.join(DATA_DIR, "assistant.log");
fs.mkdirSync(DATA_DIR, { recursive: true });

function push(text) {
  const stamp = new Date().toTimeString().slice(0, 8);
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.trim()) continue;
    lines.push(`${stamp}  ${line}`);
    try {
      fs.appendFileSync(FILE, `${new Date().toISOString()} ${line}\n`);
    } catch {}
  }
  if (lines.length > 500) lines.splice(0, lines.length - 500);
  logs.emit("line");
}

export function capture() {
  const fmt = (args) => args.map((a) => (a instanceof Error ? a.stack : typeof a === "string" ? a : JSON.stringify(a))).join(" ");
  for (const k of ["log", "info", "warn", "error", "debug"]) console[k] = (...args) => push(fmt(args));
  process.stderr.write = (chunk, enc, cb) => {
    push(chunk.toString());
    if (typeof enc === "function") enc();
    else if (typeof cb === "function") cb();
    return true;
  };
}
