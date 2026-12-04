// Pip's settings (src/settings.js): every one the code reads is listed with its default, the values make sense, and
// .env.example matches the list. Offline. Run: node test/settings.test.js
import assert from "assert";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { SETTINGS, SYSTEM, setting, changedSettings } from "../src/settings.js";
import { envExample } from "../tools/env-example.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// 1. Every process.env.NAME in src/ is a listed setting (or Windows' own), and every listed one is read somewhere.
const files = [];
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.m?js$/.test(e.name)) files.push(p);
  }
};
walk(path.join(root, "src"));
const read = new Set();
const all = files.filter((f) => path.basename(f) !== "settings.js").map((f) => fs.readFileSync(f, "utf8")).join("\n") + fs.readFileSync(path.join(root, "tools", "run-tests.mjs"), "utf8");
for (const m of all.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)) read.add(m[1]);
for (const m of all.matchAll(/setting\("([A-Z][A-Z0-9_]+)"\)/g)) read.add(m[1]);
for (const name of read) assert.ok(SETTINGS[name] || SYSTEM.has(name), `${name} is read in src/ but isn't in SETTINGS (src/settings.js)`);
for (const name of Object.keys(SETTINGS)) assert.ok(read.has(name), `SETTINGS lists ${name}, which nothing reads any more`);
for (const [name, s] of Object.entries(SETTINGS)) assert.ok(s.about?.length > 8, `${name} says what it does`);

// Outside settings.js, a Pip setting with a default is read through setting(), so the default lives in one place.
const direct = /process\.env\.(PIP_|LAPTOP_|PLAN_|CONTEXT_|BACKFILL_|DIGEST_|TOMORROW_|CLAUDE_TIMEOUT)/;
for (const f of files) {
  const base = path.basename(f);
  if (base === "settings.js" || base === "job-guard.mjs") continue; // the guard hook runs on its own, with what Pip gave it
  assert.doesNotMatch(fs.readFileSync(f, "utf8"), direct, `${path.relative(root, f)} reads a setting through setting()`);
}

// 2. What setting() gives back.
const env = (name, v, fn) => {
  const old = process.env[name];
  if (v === undefined) delete process.env[name];
  else process.env[name] = v;
  try {
    return fn();
  } finally {
    if (old === undefined) delete process.env[name];
    else process.env[name] = old;
  }
};
assert.equal(env("LAPTOP_MAX_JOBS", undefined, () => setting("LAPTOP_MAX_JOBS")), 3, "missing: the default");
assert.equal(env("LAPTOP_MAX_JOBS", "5", () => setting("LAPTOP_MAX_JOBS")), 5);
assert.equal(env("LAPTOP_MAX_JOBS", "lots", () => setting("LAPTOP_MAX_JOBS")), 3, "nonsense: the default");
assert.equal(env("LAPTOP_MAX_JOBS", "0", () => setting("LAPTOP_MAX_JOBS")), 3, "0 isn't a number of jobs");
assert.equal(env("LAPTOP_MAX_JOBS", " ", () => setting("LAPTOP_MAX_JOBS")), 3);
assert.equal(env("BACKFILL_PER_CHAT", "0", () => setting("BACKFILL_PER_CHAT")), 0, "where 0 means none, 0 is kept");
assert.equal(env("PIP_VOICE", undefined, () => setting("PIP_VOICE")), true);
assert.equal(env("PIP_VOICE", "0", () => setting("PIP_VOICE")), false);
assert.equal(env("PIP_VOICE", "no", () => setting("PIP_VOICE")), true, "only 0 turns it off");
assert.equal(env("PIP_DEMO", undefined, () => setting("PIP_DEMO")), false);
assert.equal(env("PIP_DEMO", "1", () => setting("PIP_DEMO")), true);
assert.equal(env("PIP_EFFORT", "high", () => setting("PIP_EFFORT")), "high");
assert.equal(env("PIP_EFFORT", "max", () => setting("PIP_EFFORT")), "medium", "an unknown choice is the default");
assert.equal(env("DIGEST_TIME", " 07:30 ", () => setting("DIGEST_TIME")), "07:30");
assert.equal(env("DIGEST_TIME", "", () => setting("DIGEST_TIME")), "", "empty turns the morning summary off");
assert.equal(env("PIP_VOICE_MODEL", "", () => setting("PIP_VOICE_MODEL")), "base", "empty is the default where off makes no sense");
assert.match(env("PIP_DEV_ROOT", undefined, () => setting("PIP_DEV_ROOT")), /\.pip-dev$/);
assert.throws(() => setting("PIP_NOPE"), /Unknown setting PIP_NOPE/);

// 3. /doctor's list: only what you changed, and never the API key itself.
env("ANTHROPIC_API_KEY", "sk-secret", () => env("LAPTOP_MAX_JOBS", "5", () => env("PIP_DEMO", "0", () => {
  const c = changedSettings();
  assert.deepEqual(c.find((x) => x.name === "LAPTOP_MAX_JOBS")?.value, 5);
  assert.equal(c.find((x) => x.name === "ANTHROPIC_API_KEY")?.value, "(set)");
  assert.ok(!JSON.stringify(c).includes("sk-secret"));
  assert.ok(!c.some((x) => x.name === "PIP_DEMO"), "set to its default: not a change");
})));

// 4. .env.example is made from the list (node tools/env-example.mjs) and is up to date.
const example = fs.readFileSync(path.join(root, ".env.example"), "utf8").replace(/\r\n/g, "\n");
assert.equal(example, envExample(), ".env.example is out of date: run node tools/env-example.mjs");
for (const m of example.matchAll(/^#?\s*([A-Z][A-Z0-9_]+)=/gm)) assert.ok(SETTINGS[m[1]], `.env.example names ${m[1]}, which isn't a setting`);

console.log("settings.test.js passed");
