// WhatsApp watchdog: notices when WhatsApp gets stuck and restarts Pip by itself (gracefully, once Pip is idle,
// through data/restart.flag — the same way as a manual restart). It never loops: at most 3 restarts in 30 minutes.
//   • logged in but never "ready" within 45 seconds (happened on 2026-11-09; good starts are ready within 3 s)
//   • never even got to log in or show a QR code within 4 minutes
//   • connected, but stops answering health checks twice in a row
import fs from "fs";
import path from "path";
import * as store from "./store.js";
import { ctx, status, log, health } from "./ctx.js";
import { setting } from "./settings.js";

const FAST = setting("PIP_WATCHDOG_SPEEDUP"); // tests only: run the clock faster
// Measured on 2026-11-30 from 153 good starts: "ready" came 1–2.4 s after logging in, every time; the 121 starts
// that weren't ready after 2 minutes never became ready at all. So 45 s is plenty, and a stuck start is retried sooner.
export const READY_WITHIN_MS = (45_000) / FAST;
export const START_WITHIN_MS = (4 * 60_000) / FAST;
const CHECK_EVERY_MS = (2 * 60_000) / FAST;
const MAX_RESTARTS = 3;
const RESTART_WINDOW_MS = 30 * 60_000;

// Returns true if a restart was requested.
export function requestRestart(why) {
  const st = store.loadState();
  const recent = (st.watchdog || []).filter((t) => Date.now() - t < RESTART_WINDOW_MS);
  if (recent.length >= MAX_RESTARTS) {
    log(`Watchdog: ${why}, but I've already restarted ${recent.length} times in 30 min, so I'm leaving it. Try /doctor or restart Pip.`);
    health.watchdog = `gave up: ${why}`;
    return false;
  }
  st.watchdog = [...recent, Date.now()];
  store.saveState(st);
  health.watchdog = `restarting: ${why}`;
  log(`Watchdog: ${why} — restarting as soon as Pip is idle.`);
  fs.writeFileSync(path.join(store.DATA_DIR, "restart.flag"), `watchdog: ${why}`);
  return true;
}

// WhatsApp's hidden page reloaded or closed under Pip ("Attempted to use detached Frame", seen 2026-11-10 just before
// Pip went quiet). Nothing on that page works any more, so restart (once Pip is idle) instead of carrying on broken.
export const PAGE_GONE = /detached Frame|Execution context was destroyed|Target closed|Session closed|Protocol error.*(?:closed|detached)/i;
export function noteWhatsAppError(e) {
  if (!PAGE_GONE.test(String(e?.message || e))) return false;
  return requestRestart("WhatsApp's page closed under me");
}

const withTimeout = (p, ms, fallback) => Promise.race([p, new Promise((r) => setTimeout(() => r(fallback), ms))]);

export function startWatchdog() {
  const started = Date.now();
  let loggedInAt = 0;
  let requested = false;
  let fails = 0;
  ctx.wa.on("authenticated", () => (loggedInAt = Date.now()));
  ctx.wa.on("qr", () => (loggedInAt = 0));

  // Getting started: QR → logged in → ready.
  const startTimer = setInterval(() => {
    if (requested || status.whatsapp === "ready") return clearInterval(startTimer);
    if (status.whatsapp === "qr") return; // waiting for you to scan: not stuck
    if (status.whatsapp === "offline") return; // no internet yet: Pip waits to start it (src/core.js), not stuck
    if (loggedInAt && Date.now() - loggedInAt > READY_WITHIN_MS) requested = requestRestart("WhatsApp logged in but never became ready");
    else if (!loggedInAt && Date.now() - (status.launchedAt || started) > START_WITHIN_MS) requested = requestRestart("WhatsApp didn't start");
    if (requested) clearInterval(startTimer);
  }, 15_000 / FAST);

  // Running: is the WhatsApp page still answering?
  setInterval(async () => {
    if (requested || status.whatsapp !== "ready") return;
    const state = await withTimeout(ctx.wa.getState().catch((e) => `error: ${e?.message || e}`), 20_000 / FAST, "no answer");
    health.lastWatchdogCheck = `${new Date().toTimeString().slice(0, 5)} ${state}`;
    if (state === "CONNECTED") return void (fails = 0);
    if (PAGE_GONE.test(String(state))) return void (requested = requestRestart("WhatsApp's page closed under me"));
    if (state === "CONFLICT") return log("Watchdog: WhatsApp is open in another browser, so this one is paused. Close the other one."); // not stuck: don't steal it back
    fails++;
    log(`Watchdog: WhatsApp health check ${fails}/2 failed (${state}).`);
    if (fails >= 2) requested = requestRestart(`WhatsApp stopped responding (${state})`);
  }, CHECK_EVERY_MS);
}
