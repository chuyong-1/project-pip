// The WhatsApp watchdog, with a fake WhatsApp and the clock sped up 1000x. No WhatsApp, no AI.
// Run: node test/watchdog.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";
import { EventEmitter } from "events";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-watchdog-"));
process.env.PIP_WATCHDOG_SPEEDUP = "1000";
const store = await import("../src/store.js");
const { ctx, status } = await import("../src/ctx.js");
const { startWatchdog, requestRestart } = await import("../src/watchdog.js");
const flag = path.join(store.DATA_DIR, "restart.flag");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 1. Logged in but never ready (what happened on 2026-11-09) → asks for a graceful restart.
ctx.wa = new EventEmitter();
ctx.wa.getState = async () => "CONNECTED";
status.whatsapp = "starting";
startWatchdog();
ctx.wa.emit("authenticated");
await wait(400);
assert.ok(fs.existsSync(flag), "stuck after login should request a restart");
assert.match(fs.readFileSync(flag, "utf8"), /never became ready/);
fs.rmSync(flag);

// 2. Connected but the page stops answering twice → restart.
ctx.wa = new EventEmitter();
let answer = "CONNECTED";
ctx.wa.getState = async () => answer;
status.whatsapp = "ready";
startWatchdog();
await wait(300);
assert.ok(!fs.existsSync(flag), "healthy WhatsApp: no restart");
answer = "TIMEOUT";
await wait(500);
assert.ok(fs.existsSync(flag), "two failed health checks should request a restart");
fs.rmSync(flag);

// 3. Never loops: after 3 restarts in 30 minutes it stops trying.
const st = store.loadState();
st.watchdog = [Date.now(), Date.now(), Date.now()];
store.saveState(st);
assert.equal(requestRestart("test"), false);
assert.ok(!fs.existsSync(flag), "no 4th restart within 30 minutes");

console.log("All watchdog tests passed.");
process.exit(0);
