import "dotenv/config";
// Pip's engine entry point: starts WhatsApp, wires up events, timers and reminders.
// HARD RULES (see CLAUDE.md): reads your chats into a private search index on this PC; writes freely only to your own
// "Message yourself" chat; messages to anyone else are drafts sent only after you approve; cheapest Claude model only.
import fs from "fs";
import os from "os";
import path from "path";
import pkg from "whatsapp-web.js";
import qrcode from "qrcode-terminal";
import * as store from "./store.js";
import * as index from "./messages.js";
import { findClaude } from "./claude-cli.js";
import { registerSelfChat, soloGroup } from "./whatsapp-guard.js";
import { groupTopic, inTopic } from "./topics.js";
import { ctx, here, BOT_MARK, DIGEST_TIME, TOMORROW_TIME, core, useApi, status, changed, log, myIds, sentByBot, selfTests, health, normId, chatIdOf, enqueue, track, untrack, working } from "./ctx.js";
import { tellMe, replyWhere, deliverKept, learnMyIds, selfTest, backfill, syncActiveChats, readChatMessages, checkWhatsAppParts } from "./wa.js";
import { previousDowntime, lastSeenAlive, startHeartbeat, describeDowntime } from "./uptime.js";
import { afterStart as afterShip } from "./dev.js";
import { mediaName, saveFile, downloadSent, sentLabel, failureReporter, addAttachment } from "./files.js";
import { classify, isForwarded } from "./incoming.js";
import { voiceOn, transcribe, voiceGate, deleteQuietly } from "./voice.js";
import { runLaptop, interruptedJobs, agentCanType, resumeLine, jobsActive } from "./laptop-control.js";
import { maybeNightly } from "./matrix/launch.js";
import { maybeCrew } from "./crew.js";
import * as docsearch from "./docsearch.js";
import { startWatchdog, noteWhatsAppError } from "./watchdog.js";
import { backupIfDue } from "./backup.js";
import { buildMorning } from "./morning.js";
import { todayForMorning } from "./calendar.js";
import { noteReminder, tomorrowText, REMINDER_HINT } from "./reminders.js";
import { getPick, extOf } from "./picks.js";
import { initDelivery, onAck } from "./delivery.js";
import { shouldWarnDown, showPopup, downText } from "./popup.js";
import { waitingOnThem, isQuiet } from "./followups.js";
import { warmUp } from "./brain.js";
import { resumeWatch } from "./watch.js";
import { nightlyReview, reviewText, dailyTips } from "./review.js";
import { takeDueDaily } from "./daily.js";
import { writeActivity } from "./activity.js";
import { think, route, HELP, skipsQueue, actions, forDisplay, fastPath } from "./commands.js";

// The engine's public API (used by the terminal app and the tests).
export { core, status, FILES_DIR, FRESH_CHAT } from "./ctx.js";
export { ask, actions, isInstant, chatMode } from "./commands.js";
export { fetchFile, saveFile, resolveFolder } from "./files.js";

let readyOnce = false;
const { Client, LocalAuth } = pkg;
// Files you send together are downloaded one at a time (20 photos at once all failed together), each tried a few times
// (src/files.js `downloadSent`); the ones that still fail are named to you in one message.
let downloading = Promise.resolve();
const reportFailed = failureReporter((text) => tellMe(text));
async function receiveFile(msg, forwarded = isForwarded(msg)) {
  const caption = forwarded ? "" : String(msg.body || msg._data?.caption || "").trim();
  const turn = downloading.then(() => downloadSent(msg));
  downloading = turn.catch(() => {});
  let media;
  try {
    media = await turn;
  } catch (e) {
    log(`Receiving a file failed (${sentLabel(msg)}): ${e?.message || e}`);
    return reportFailed(sentLabel(msg));
  }
  const name = mediaName(media, { filename: msg._data?.filename, type: msg.type, ts: msg.timestamp });
  const dir = path.join(store.DATA_DIR, "inbox");
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `${Date.now()}_${name}`);
  fs.writeFileSync(tmp, Buffer.from(media.data, "base64"));
  const state = store.loadState();
  addAttachment(state, { path: tmp, name, mimetype: media.mimetype, at: Date.now() }); // older ones keep waiting
  store.saveState(state);
  log(`Received a file from you: ${name}${caption ? ` (caption: ${caption})` : ""}`);
  core.emit("incoming", caption || `📎 ${name}`);
  if (!caption) {
    // Your last file of this kind went somewhere? Offer it: "same" puts it there (src/picks.js).
    const last = getPick("folder", extOf(name));
    // A document might be a syllabus or timetable: say how to turn its dates into tasks (src/deadlines.js).
    const dates = /^(?:pdf|docx|pptx|txt|md|csv)$/.test(extOf(name)) ? "\n_Syllabus or timetable? Say *add my deadlines* and I'll list its dates._" : "";
    if (last) return tellMe(`📥 Got *${name}*. Where should I save it? Say *same* for *${last.folder}* (where your last ${extOf(name).toUpperCase()} went), or name another folder.${dates}`);
    return tellMe(`📥 Got *${name}*. Where should I save it? e.g. *Desktop/mario*, *Documents/College* or *Downloads*${dates}`);
  }
  const item = track(`📎 ${name} — ${caption}`, "whatsapp");
  enqueue(async () => tellMe(await route(caption, "whatsapp", { item }))).finally(() => untrack(item));
}

// A voice note you recorded in your self-chat (classify: your own, never forwarded): turned into text on this PC and
// then handled like the same words typed (owner's choice, 2026-11-15). The audio file is deleted right after. A
// spoken yes/no never answers a waiting gate (voiceGate): the final yes must be typed (rule 1).
async function receiveVoice(msg) {
  if (!voiceOn()) return tellMe("🎙️ I got your voice note, but speech-to-text isn't set up on the laptop yet (it needs Python with *pip install faster-whisper*). Type it for now.");
  const turn = downloading.then(() => downloadSent(msg));
  downloading = turn.catch(() => {});
  let media;
  try {
    media = await turn;
  } catch (e) {
    log(`Receiving a voice note failed: ${e?.message || e}`);
    return reportFailed("your voice note");
  }
  const dir = path.join(store.DATA_DIR, "inbox");
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `voice_${Date.now()}.ogg`);
  fs.writeFileSync(tmp, Buffer.from(media.data, "base64"));
  let text;
  try {
    text = await transcribe(tmp);
  } catch (e) {
    log(`Transcribing failed: ${e?.message || e}`);
    return tellMe(`🎙️ I couldn't turn your voice note into text (${String(e?.message || e).slice(0, 120)}). Type it for now.`);
  } finally {
    deleteQuietly(tmp);
  }
  const gate = voiceGate(text, { confirmPending: store.isConfirm(store.getPending()) });
  if (gate.block) return tellMe(gate.block);
  log(`🎙️ Voice note: ${gate.run}`);
  core.emit("incoming", gate.run);
  const item = track(`🎙️ ${gate.run}`, "whatsapp");
  await tellMe(`🎙️ Heard: “${gate.run}”`);
  // voice: a message to someone you speak stays a draft until you type "send it" (speech can be misheard, rule 2b-3).
  enqueue(async () => tellMe(await route(gate.run, "whatsapp", { item, voice: true }))).finally(() => untrack(item));
}


// ---- reminders and daily summary: to your self-chat and the terminal ----

// A message from Pip on its own (a reminder, the morning message…): on the screen and in your self-chat.
async function notify(kind, text, opts) {
  store.addNotice(kind, text);
  core.emit("notice", text);
  return tellMe(text, opts);
}

// Minutes past a daily "HH:MM" time today (negative before it), or null when that time is switched off.
function minutesPast(time, now) {
  if (!/^\d{1,2}:\d{2}$/.test(time)) return null;
  const [h, m] = time.split(":").map(Number);
  return now.getHours() * 60 + now.getMinutes() - (h * 60 + m);
}

// A once-a-day message: true (and marked as done for today) only the first time it's claimed each day.
function claimToday(key, now) {
  const today = store.formatLocal(now, false);
  const state = store.loadState();
  if (state[key] === today) return false;
  state[key] = today;
  store.saveState(state);
  return true;
}

async function tick() {
  // A data file that was damaged and set aside (src/store/json.js): you hear about it once.
  for (const d of store.takeDamaged()) {
    await notify("warning", `⚠️ My file *${d.file}* was damaged, so I kept it aside as ${d.savedAs}${d.restoredFrom ? ` and put back the backup from ${d.restoredFrom}` : " and started it afresh (no good backup)"}. Anything since then may be missing.`);
  }
  // Anything that couldn't go out earlier (WhatsApp was reconnecting) goes first, marked late.
  await deliverKept().catch((e) => log("Outbox delivery failed:", e?.message || e));
  for (const t of store.takeDueReminders()) {
    const text = `⏰ *Reminder*\n${store.describeTask(t)}${t.notes ? `\n_${t.notes}_` : ""}\n${REMINDER_HINT}`;
    noteReminder([t.id]); // "10m", "tmrw" or "done" in the next hour act on this task (src/reminders.js)
    await notify("reminder", text, { keep: "reminder", meta: { taskIds: [t.id] } });
  }
  const now = new Date();
  const ready = status.whatsapp === "ready";
  // The morning message, every day, even with nothing on your list (src/morning.js): silence never looks like Pip
  // being broken. WhatsApp still connecting (e.g. the laptop just woke up)? It waits up to 30 minutes for it, so it
  // isn't built while it would only say "WhatsApp is starting"; after that it's made anyway and kept until it's back.
  const late = minutesPast(DIGEST_TIME, now);
  // Today's calendar events (src/calendar.js) are fetched in the background first; the message waits up to 5 minutes
  // for them (the tick never waits), then goes without them.
  const digestDue = late !== null && late >= 0 && (ready || late >= 30) && store.loadState().lastDigest !== store.formatLocal(now, false);
  const cal = digestDue ? todayForMorning(now) : null;
  if (digestDue && (cal.ready || late >= 5) && claimToday("lastDigest", now)) {
    // "No reply yet" lines: who hasn't answered a message you sent (src/followups.js), unless you said /quiet.
    const waitingOn = isQuiet() ? [] : waitingOnThem(now.getTime());
    // Pip's self-review of its answers since yesterday, and habit tips (src/review.js): by code, no AI.
    let review = null;
    let tips = [];
    try {
      review = reviewText(nightlyReview(now.getTime()));
      tips = dailyTips(now.getTime());
    } catch (e) {
      log("Self-review failed:", e?.message || e);
    }
    const text = buildMorning({ now, whatsapp: status.whatsapp, waParts: health.waParts || "", waitingOn, review, tips, calendar: cal.ready ? cal.text : null });
    await notify("digest", text, { keep: "digest" });
  }
  // /daily: read-only questions you asked Pip to answer every day at a set time (src/daily.js).
  if (ready) {
    for (const d of takeDueDaily(now)) {
      const reply = await fastPath(d.text, "daily").catch(() => null);
      await notify("daily", reply ? `🗓️ *Daily ${d.at}* · ${d.text}
${reply}` : `🗓️ *Daily ${d.at}* · ${d.text}
I couldn't answer that by myself today. */daily* lists your daily ones.`);
    }
  }
  // 9 pm: what's on tomorrow (only if something is), unless you said /quiet. Sent while WhatsApp is connected that
  // evening, not kept for later: by the next morning the morning message covers it.
  const pm = minutesPast(TOMORROW_TIME, now);
  if (pm !== null && pm >= 0 && ready && !isQuiet() && claimToday("lastTomorrow", now)) {
    const text = tomorrowText(now);
    if (text) await notify("tomorrow", text);
  }
  // 00:30–05:00: nightcrew on self-fixes too big for a quick fix (src/crew.js), only when Pip is idle.
  maybeCrew({ now, busy: status.inflight.length > 0 || Boolean(status.thinking) || jobsActive(), log });
  // 03:30: the Matrix practice run (docs/MATRIX.md), only when Pip is idle and no job runs; it runs in its own
  // process and its result comes as a notice. Never inside a Matrix child (ASSISTANT_MATRIX_CHILD).
  maybeNightly({ now, busy: status.inflight.length > 0 || Boolean(status.thinking) || jobsActive(), notify: (t) => notify("matrix", t) });
  changed();
}

// ---- start ----

// WhatsApp Web changed under Pip? Checked a minute after connecting and then daily; you hear about it once a day.
async function checkParts() {
  if (status.whatsapp !== "ready") return;
  const r = await checkWhatsAppParts();
  health.waParts = r.missing.length ? `changed: ${r.broken.join(", ")} may not work` : `all there (${new Date().toTimeString().slice(0, 5)})`;
  changed();
  if (!r.missing.length) return;
  log(`WhatsApp Web parts missing: ${r.missing.join(", ")}`);
  const st = store.loadState();
  const today = store.formatLocal(new Date(), false);
  if (st.waPartsWarned === today) return;
  st.waPartsWarned = today;
  store.saveState(st);
  await tellMe(`⚠️ WhatsApp Web changed something, so these may not work until I'm updated: ${r.broken.join(", ")}. Everything else still works.`);
}

// After a self-fix went live (src/dev.js afterStart, review 2026-11-13): more than "WhatsApp connected". The rule for
// which messages are instructions still holds, and a message to your self-chat comes back in as one. Not ready
// (WhatsApp went away mid-check) is "inconclusive": the next start checks again.
async function shipHealth() {
  const id = { id: "A".repeat(32), _serialized: "health" };
  const own = classify({ id, fromMe: true, type: "chat", body: "health check" }, { chatId: ctx.selfChatId, myIds, sentByBot, botMark: BOT_MARK });
  const other = classify({ id, fromMe: false, type: "chat", body: "health check" }, { chatId: "0@c.us", myIds, sentByBot, botMark: BOT_MARK });
  if (own.kind !== "instruction" || other.kind !== "data") return { ok: false, why: "my rule for which messages are yours doesn't hold" };
  for (let attempt = 0; attempt < 2; attempt++) {
    if (status.whatsapp !== "ready") return { inconclusive: true };
    await selfTest();
    for (let waited = 0; waited < 30_000 && health.selfTest === "running…"; waited += 500) await new Promise((r) => setTimeout(r, 500));
    if (/^passed/.test(health.selfTest)) return { ok: true };
  }
  if (status.whatsapp !== "ready") return { inconclusive: true };
  return { ok: false, why: `a message to your self-chat didn't come back in as yours (${health.selfTest})` };
}

// Was Pip off before this start? Then, once WhatsApp is ready, say for how long and list what you typed meanwhile.
async function tellDowntime(down, startedAt) {
  let missed = [];
  try {
    const raws = await readChatMessages(ctx.selfChatId || ctx.myId, 40);
    missed = raws
      .filter((r) => r.fromMe && r.type === "chat" && r.body && !r.body.startsWith(BOT_MARK) && !selfTests.has(r.body.trim()) && r.t * 1000 > down.from && r.t * 1000 < startedAt)
      .map((r) => r.body.trim());
  } catch (e) {
    log("Couldn't check what you sent while I was off:", e?.message || e);
  }
  log(`Was off ${Math.round((down.to - down.from) / 60000)} min (${down.why}); ${missed.length} message(s) from you meanwhile.`);
  await tellMe(describeDowntime(down, missed));
}

// Starting Pip: each step is its own function below (2026-12-03: this was one 354-line function).
export function start() {
  const startedAt = Date.now();
  watchActivity();
  const down = previousDowntime(startedAt);
  resumeJobLine();
  startHeartbeat(); // keepalive.ps1 restarts Pip if this stops (see src/uptime.js)
  checkSetup();
  createWhatsApp();
  startWatchdog(); // restarts Pip by itself if WhatsApp gets stuck (see src/watchdog.js)
  watchDelivery();
  warnWhenDown(startedAt);
  ctx.wa.on("ready", () => whenReady({ down, startedAt }));
  ctx.wa.on("message_create", onMessage);
  startTimers();
  watchRestartFlag(startedAt);
  cleanOldAttachments();
  launchWhenReachable();
}

function watchActivity() {
  // data/activity.csv: what's going on, rewritten (at most every 2 s) whenever something changes (src/activity.js).
  let activityTimer = null;
  core.on("update", () => {
    activityTimer ??= setTimeout(() => {
      activityTimer = null;
      writeActivity();
    }, 2000);
  });
}

function resumeJobLine() {
  // Jobs that were waiting in line when the last run ended (src/job-line.js): they carry on after a quick restart,
  // else they wait on hold for your "/line go". Read before the first heartbeat, like the line above.
  const aliveAt = lastSeenAlive();
  setTimeout(() => {
    try {
      resumeLine(aliveAt);
    } catch (e) {
      log("Couldn't bring back the job line:", e?.message || e);
    }
  }, 3000).unref?.();
}

function checkSetup() {
  // .env was an empty folder from 2026-11-09 to 11-13 (made by Codex's seal for a path that didn't exist), so every
  // setting in it was silently ignored. Say so if it ever happens again.
  try {
    if (fs.statSync(path.join(here, "..", ".env")).isDirectory()) log("⚠️ .env is a folder, not a file, so none of its settings are read. Delete the folder and create .env as a file (see .env.example).");
  } catch {}
  if (!useApi && !findClaude()) {
    log("Claude Code isn't installed. Run: npm install -g @anthropic-ai/claude-code  then: claude auth login");
  }
}

function createWhatsApp() {
  ctx.wa = new Client({
    authStrategy: new LocalAuth({ dataPath: path.join(here, "..", ".wwebjs_auth") }),
    // --disable-quic: from 2026-11-24 to 11-27 WhatsApp failed to start 141 times with net::ERR_QUIC_PROTOCOL_ERROR
    // (Chrome's QUIC/HTTP3 to web.whatsapp.com breaking on this network). Plain HTTPS over TCP works the same.
    puppeteer: { headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-quic"] },
  });

  ctx.wa.on("qr", (qr) => {
    status.whatsapp = "qr";
    qrcode.generate(qr, { small: true }, (text) => {
      status.qr = text;
      changed();
    });
  });
  ctx.wa.on("authenticated", () => {
    status.qr = null;
    log("Logged in to WhatsApp.");
    changed();
  });
  ctx.wa.on("auth_failure", (m) => log("WhatsApp login failed:", m));

  // Where WhatsApp Web gets to while it starts (for "logged in but never became ready", 2026-11-11).
  ctx.wa.on("loading_screen", (percent, message) => log(`WhatsApp loading: ${percent}% ${message || ""}`));
  ctx.wa.on("change_state", (state) => log(`WhatsApp state: ${state}`));

  ctx.wa.on("disconnected", (reason) => {
    status.whatsapp = "disconnected";
    log("WhatsApp disconnected:", reason);
    changed();
    core.emit("fatal", `WhatsApp disconnected (${reason})`);
  });
}

function watchDelivery() {
  // Proof a sent draft arrived (src/delivery.js): WhatsApp's own ticks, only read.
  initDelivery({
    tell: (text) => {
      store.addNotice("delivery", text);
      core.emit("notice", text);
      return tellMe(text);
    },
  });
  ctx.wa.on("message_ack", (msg, ack) => onAck(msg?.id?._serialized, ack));
}

function warnWhenDown(startedAt) {
  // WhatsApp down 15+ minutes (or never connected since Pip started): a pop-up on the laptop (src/popup.js),
  // because Pip can't tell you on WhatsApp. Once per outage, at most once an hour.
  const waDown = { downSince: startedAt, warnedThisOutage: false, lastWarnAt: 0 };
  setInterval(() => {
    if (status.whatsapp === "ready") {
      waDown.downSince = null;
      waDown.warnedThisOutage = false;
      return;
    }
    waDown.downSince ??= Date.now();
    if (!shouldWarnDown({ whatsapp: status.whatsapp, ...waDown })) return;
    waDown.warnedThisOutage = true;
    waDown.lastWarnAt = Date.now();
    const minutes = Math.round((Date.now() - waDown.downSince) / 60_000);
    log(`WhatsApp has been ${status.whatsapp} for ${minutes} min: showing a laptop notification.`);
    showPopup("Pip: WhatsApp is down", downText(status.whatsapp, minutes));
  }, 60_000);
}

async function whenReady({ down, startedAt }) {
  ctx.myId = normId(ctx.wa.info.wid._serialized);
  await learnMyIds();
  status.whatsapp = "ready";
  status.name = ctx.wa.info.pushname || ctx.myId;
  status.qr = null;
  log(`Connected to WhatsApp as ${status.name}. My ids: ${[...myIds].join(", ")}; self-chat: ${ctx.selfChatId}`);
  changed();
  // A /watch that was on before a restart carries on until its end time (src/watch.js).
  if (resumeWatch(store.loadState().watch)) log("Carrying on with /watch after the restart.");
  // Reminders, the morning summary or job results kept while WhatsApp was away go out now (every connect).
  setTimeout(() => deliverKept().catch((e) => log("Outbox delivery failed:", e?.message || e)), 2000);
  if (readyOnce) return; // reconnects: don't redo the welcome or indexing
  readyOnce = true;
  const state = store.loadState();
  if (!state.welcomed) {
    state.welcomed = true;
    store.saveState(state);
    await tellMe(`I'm connected!\n${HELP}`);
  }
  runTestFlags();
  // Jobs a restart cut off: tell you, so nothing is lost silently (/rerun N starts one again, after your yes).
  if (interruptedJobs.length) {
    const list = interruptedJobs.map((j) => `• #${j.id}: ${String(j.task).slice(0, 100)}`).join("\n");
    setTimeout(() => tellMe(`⚠️ Pip restarted while ${interruptedJobs.length === 1 ? "this job was" : "these jobs were"} running, so ${interruptedJobs.length === 1 ? "it" : "they"} stopped:\n${list}\nType */rerun N* to start one again.`, { keep: "job" }), 4000);
  }
  // First start after "ship N" (a self-fix, src/dev.js): WhatsApp connecting proves the new version works, so say so
  // (or that tools/ship-check.mjs had to undo it) and tidy up its copy.
  setTimeout(() => afterShip({ healthy: shipHealth }).then((t) => t && tellMe(t, { keep: "job" })).catch((e) => log("Self-fix check after start failed:", e?.message || e)), 3500);
  if (down) setTimeout(() => tellDowntime(down, startedAt).catch((e) => log("Downtime note failed:", e?.message || e)), 3000);
  setTimeout(() => checkParts().catch((e) => log("WhatsApp parts check failed:", e?.message || e)), 60_000);
  setInterval(() => checkParts().catch((e) => log("WhatsApp parts check failed:", e?.message || e)), 24 * 3600_000);
  backfill(); // background; never delays your messages
  docsearch.refresh(); // Python document index: updates in the background if it's older than 6 hours
  warmUp(); // a Claude waits ready for your next message (~1.5 s faster replies)
}

// One-time checks after an update, each started by a flag file in data/ (used while developing Pip).
function runTestFlags() {
  // One-time self-test after an update: data/selftest.flag → check that Pip can see your self-chat.
  const flag = path.join(store.DATA_DIR, "selftest.flag");
  if (fs.existsSync(flag)) {
    fs.rmSync(flag, { force: true });
    setTimeout(() => selfTest().catch((e) => log("Self-test failed:", e?.message || e)), 5000);
  }
  // One-time media test: data/mediatest.flag → take a screenshot and send it to your self-chat.
  const mediaFlag = path.join(store.DATA_DIR, "mediatest.flag");
  if (fs.existsSync(mediaFlag)) {
    fs.rmSync(mediaFlag, { force: true });
    setTimeout(async () => log(`Media test: ${(await runLaptop("screenshot")).split("\n")[0]}`), 8000);
  }
  // One-time save test: data/savetest.flag containing "query|folder" → download that chat file into that folder.
  const saveFlag = path.join(store.DATA_DIR, "savetest.flag");
  if (fs.existsSync(saveFlag)) {
    const [q, folder] = fs.readFileSync(saveFlag, "utf8").trim().split("|");
    fs.rmSync(saveFlag, { force: true });
    setTimeout(async () => log(`Save test: ${(await saveFile(q, folder)).replace(/\n/g, " ⏎ ")}`), 20000);
  }
  // One-time live-chat test: data/chattest.flag containing a chat name → read it live and log what came back.
  const chatFlag = path.join(store.DATA_DIR, "chattest.flag");
  if (fs.existsSync(chatFlag)) {
    const name = fs.readFileSync(chatFlag, "utf8").trim();
    fs.rmSync(chatFlag, { force: true });
    setTimeout(async () => {
      const t0 = Date.now();
      const out = forDisplay(await actions.readChat(name, 5));
      log(`Chat test (${Date.now() - t0} ms): ${out.replace(/\n/g, " ⏎ ").slice(0, 400)}`);
      const t1 = Date.now();
      const found = forDisplay(await actions.search(`${name} xyzzy-not-a-real-word`));
      log(`Deep-search test (${Date.now() - t1} ms): ${found.split("\n")[0]}`);
    }, 25000);
  }
}

async function onMessage(msg) {
  if (!ctx.myId) return;
  const chatId = chatIdOf(msg);
  health.lastAnyMessage = new Date().toISOString();
  if (msg.fromMe && selfTests.has((msg.body || "").trim())) {
    selfTests.delete(msg.body.trim());
    const ok = msg.fromMe && myIds.has(chatId);
    health.selfTest = ok ? `passed (${chatId})` : `FAILED: self-chat message arrived in ${chatId}`;
    log(`Self-test ${ok ? "passed" : "FAILED"}: message seen in chat ${chatId}`);
    changed();
    return;
  }
  // Only text YOU type in your own "Message yourself" chat is an instruction; every other chat is read-only data
  // (src/incoming.js, tested on its own).
  // A group where you are the ONLY member is another chat with yourself (owner's choice, 2026-11-11: "Yes, solo
  // groups"). Checked live for every message of yours in a group; any doubt means it's an ordinary group.
  const group = msg.fromMe && chatId.endsWith("@g.us") ? await soloGroup(ctx.wa, chatId) : { solo: false };
  // A job driving your Chrome or screen could type into WhatsApp Web as you: then a self-chat message from a computer
  // isn't followed (src/incoming.js, review 2026-11-13). Your phone and Pip's terminal still work.
  const typer = msg.fromMe ? agentCanType() : null;
  const c = classify(msg, { chatId, myIds, sentByBot, botMark: BOT_MARK, soloGroup: group.solo, agentTyping: typer !== null });
  if (c.kind === "pip") return;
  if (c.kind === "untrusted") {
    const said = String(c.body || msg._data?.caption || (msg.hasMedia ? "a file" : "")).replace(/\s+/g, " ").slice(0, 80);
    log(`Not followed: a self-chat message from WhatsApp Web/desktop while job #${typer} can use Chrome or the screen.`);
    tellMe(`🛑 I didn't follow “${said}”: it came from WhatsApp Web or the desktop app while job #${typer} can use your Chrome or screen, so it could have been the job typing as you. If it was you, send it from your phone or type it in Pip's window on the laptop (*/stop ${typer}* stops the job).`).catch((e) => log("Couldn't say so:", e?.message || e));
    return;
  }
  if (c.kind === "data") {
    index.add(
      {
        id: msg.id._serialized,
        body: msg.body || msg._data?.caption || "",
        t: msg.timestamp,
        fromMe: msg.fromMe,
        type: msg.type,
        filename: msg._data?.filename,
        mimetype: msg._data?.mimetype,
        notifyName: msg._data?.notifyName,
        author: msg.author,
        hasMedia: msg.hasMedia,
      },
      index.chatInfo(chatId),
    );
    status.indexed = index.count();
    changed();
    return;
  }

  health.lastSelfMessage = new Date().toISOString();
  if (c.kind === "voice") {
    // Your own voice note in your self-chat: text on this PC, then handled like typed words (src/voice.js).
    if (!group.solo) {
      ctx.selfChatId = chatId;
      registerSelfChat(chatId);
    }
    receiveVoice(msg).catch((e) => log("Voice note failed:", e?.stack || e));
    return;
  }
  if (c.kind === "file") {
    // (A file sent in a solo group is taken too; Pip's answer about it comes to your self-chat.)
    if (!group.solo) {
      ctx.selfChatId = chatId;
      registerSelfChat(chatId);
    }
    receiveFile(msg, c.forwarded).catch((e) => log("Receiving a file failed:", e?.stack || e));
    return;
  }
  if (c.kind === "ignore") return;
  const body = c.body;
  if (!group.solo) {
    ctx.selfChatId = chatId; // reply where you wrote
    registerSelfChat(chatId);
  }
  core.emit("incoming", body);
  // Forwarded messages are someone else's words: never run them as commands (e.g. a forwarded "send #3"),
  // and the AI treats them as data only.
  const forwarded = c.kind === "forwarded";
  if (!forwarded && !group.solo) store.addSessionMsg(msg.id._serialized); // your typed text: cleared from WhatsApp on /new
  // A solo group keeps its own conversation (a topic named after the group), so it always takes its turn in line.
  const topic = group.solo ? groupTopic(group.name) : null;
  if (group.solo) log(`From your solo group "${group.name}" (only you are in it)${topic ? `, conversation #${topic}` : ""}.`);
  const instant = !forwarded && !group.solo && skipsQueue(body); // commands and quick lookups don't wait behind Claude
  const item = instant ? null : track(forwarded ? `[forwarded] ${body}` : body, "whatsapp");
  const job = async () => {
    if (forwarded) working(item);
    const answer = () => (forwarded ? think(body, "whatsapp", { forwarded: true }) : route(body, "whatsapp", { item, quick: instant }));
    const reply = group.solo ? await inTopic(topic, answer) : await answer();
    // The answer goes back where you wrote: your self-chat, or the solo group (checked again right before sending).
    await (group.solo ? replyWhere(chatId, reply) : tellMe(reply));
  };
  if (instant) job().catch((e) => log("Error:", e?.stack || e)); // no waiting behind Claude
  else enqueue(job).finally(() => untrack(item));
}

function startTimers() {
  // Reminders, the morning message and /daily: every 30 s, on their own (review 2026-11-13: they used to wait in line
  // behind Claude's answers, and pile up while one was slow). Never two at once; one stuck for 5 minutes is left behind.
  // Gmail is never checked in the background.
  let ticking = 0;
  setInterval(() => {
    if (ticking && Date.now() - ticking < 5 * 60_000) return;
    if (ticking) log("The reminder check took over 5 minutes: starting a fresh one.");
    const started = (ticking = Date.now());
    tick()
      .catch((e) => log("Reminder check failed:", e?.stack || e))
      .finally(() => {
        if (ticking === started) ticking = 0;
      });
  }, 30_000);
  // Daily safety copy of your tasks, drafts, memory and chat index (backups/, last 14 days), checked hourly.
  const backup = () => {
    try {
      const dir = backupIfDue();
      if (dir) log(`Backed up Pip's data to ${dir}`);
    } catch (e) {
      log("Backup failed:", e?.message || e);
    }
  };
  setTimeout(backup, 60_000);
  setInterval(backup, 60 * 60_000);
  // Auto-update the chat search index: every 5 min, catch up on chats with new activity (read-only, no AI, free).
  setInterval(() => syncActiveChats().catch((e) => (log("Auto-update failed:", e?.message || e), noteWhatsAppError(e))), 5 * 60_000);
}

function watchRestartFlag(startedAt) {
  // Graceful restart for updates: data/restart.flag → restart only once Pip is idle (nothing being answered, no jobs).
  setInterval(() => {
    const flag = path.join(store.DATA_DIR, "restart.flag");
    if (!fs.existsSync(flag)) return;
    if (status.inflight.length || status.thinking || (status.jobsRunning || 0) || ctx.mailBusy) return; // wait — you're using it
    let why = "";
    try {
      why = fs.readFileSync(flag, "utf8");
    } catch {}
    // Not in the middle of WhatsApp starting up: restarting then broke the start ("Navigating frame was detached",
    // seen 3 times on 2026-11-10). Give it up to 3 minutes; the watchdog handles a start that never finishes, and its
    // own restart for a stuck start goes straight through (2026-11-30: a "never became ready" restart used to wait
    // here until 3 minutes after the start, though a real start is ready within 3 s of logging in).
    const watchdog = /^watchdog:/i.test(why);
    if (!watchdog && status.whatsapp === "starting" && Date.now() - (status.launchedAt || startedAt) < 180_000) return;
    // "new window" in the flag: close this window instead (exit code 0 ends start.bat), and the keep-alive opens Pip
    // again in a fresh one, in Windows Terminal. Used to move Pip out of the classic console window.
    const fresh = /new window/i.test(why);
    fs.rmSync(flag, { force: true });
    log(fresh ? "Restarting in a new window (Pip was idle)." : watchdog ? `Restarting (${why.trim()}).` : "Restarting to load an update (Pip was idle).");
    status.exitCode = fresh ? 0 : 3; // 3: start.bat restarts it straight away, without "stopped unexpectedly"
    core.emit("fatal", fresh ? "Moving to a new window…" : "Restarting for an update…"); // start.bat (or the keep-alive) brings Pip back
  }, 2000);
}

function cleanOldAttachments() {
  // Old files you sent but never placed: clean up after a day.
  try {
    const st = store.loadState();
    const all = [st.attachment, ...(st.moreAttachments || [])].filter(Boolean);
    const old = all.filter((a) => Date.now() - a.at > 24 * 3600 * 1000);
    if (old.length) {
      for (const a of old) fs.rmSync(a.path, { force: true });
      const keep = all.filter((a) => !old.includes(a));
      st.attachment = keep.pop();
      if (!st.attachment) delete st.attachment;
      if (keep.length) st.moreAttachments = keep;
      else delete st.moreAttachments;
      store.saveState(st);
    }
  } catch {}
}

function launchWhenReachable() {
  // Only start WhatsApp's browser once web.whatsapp.com answers. 2026-11-30: 43 starts hung for 3 minutes on
  // "Page.navigate timed out", mostly in streaks while the laptop had no internet (after waking up), each ending in an
  // exit and a fresh start that hung again. Offline, Pip now waits here (status "offline", the watchdog leaves it
  // alone) and checks every 15 s, so it starts within seconds of the network coming back.
  (async () => {
    let waited = false;
    while (!(await whatsappReachable())) {
      if (!waited) {
        waited = true;
        status.whatsapp = "offline";
        changed();
        log("WhatsApp Web isn't reachable (no internet?), so I'll wait before starting it, checking every 15 s.");
      }
      await new Promise((r) => setTimeout(r, OFFLINE_CHECK_MS));
    }
    if (waited) {
      log("WhatsApp Web is reachable again.");
      status.whatsapp = "starting";
      changed();
    }
    status.launchedAt = Date.now();
    log("Starting WhatsApp...");
    ctx.wa.initialize().catch((e) => {
      log("WhatsApp failed to start:", e?.stack || e);
      core.emit("fatal", `WhatsApp failed to start: ${e.message}`);
    });
  })();
}


// Does web.whatsapp.com answer at all? Plain HTTPS from Node (no browser, no QUIC), 10 s at most. Any answer counts.
const OFFLINE_CHECK_MS = 15_000;
// The Matrix (docs/MATRIX.md): Pip's practice world. Connects Pip to a fake WhatsApp client and hands back the real
// message handler and reminder check, so simulated days go through the same code and rules as real ones. Only on a
// data folder inside the system temp folder: it can never run on the owner's real data or WhatsApp.
export function enterMatrix(client) {
  const tmp = path.resolve(os.tmpdir()).toLowerCase();
  if (!path.resolve(store.DATA_DIR).toLowerCase().startsWith(tmp)) throw new Error("The Matrix only runs on a temporary data folder");
  ctx.wa = client;
  ctx.myId = normId(client.info.wid._serialized);
  myIds.clear();
  myIds.add(ctx.myId);
  ctx.selfChatId = ctx.myId;
  registerSelfChat(ctx.myId);
  index.hideChats([ctx.myId]);
  status.whatsapp = "ready";
  status.name = client.info.pushname || ctx.myId;
  return { onMessage, tick };
}

export async function whatsappReachable({ timeoutMs = 10_000, fetchFn = globalThis.fetch } = {}) {
  try {
    const r = await fetchFn("https://web.whatsapp.com/", { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
    return Number(r?.status) > 0;
  } catch {
    return false;
  }
}

export async function stop() {
  try {
    await ctx.wa?.destroy();
  } catch {}
}
