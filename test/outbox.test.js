// Reminders, the morning summary and job results are never silently lost when WhatsApp is away (src/outbox.js).
// Offline: a fake "send" stands in for WhatsApp. Run: node test/outbox.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-outbox-"));
const store = await import("../src/store.js");
const { flushOutbox, lateLabel } = await import("../src/outbox.js");

const at = (s) => store.parseLocal(s).getTime();
const NOW = at("2026-11-10 09:30");

// 1. The late note: none under a minute, the time on the same day, the date on another day.
assert.equal(lateLabel(NOW - 30_000, NOW), "");
assert.match(lateLabel(at("2026-11-10 09:00"), NOW), /due at 09:00/);
assert.match(lateLabel(at("2026-11-09 21:00"), NOW), /due on 2026-11-09 21:00/);

// 2. Kept messages go out oldest first, marked late, and the outbox is emptied.
store.addOutbox("reminder", "⏰ Reminder: call the dentist", at("2026-11-10 09:00"));
store.addOutbox("digest", "☀️ Good morning!", at("2026-11-10 09:01"));
let sent = [];
assert.equal(await flushOutbox(async (t) => (sent.push(t), true), NOW), 2);
assert.equal(sent.length, 2);
assert.match(sent[0], /^🕒 _Late: this was due at 09:00.*\n⏰ Reminder: call the dentist$/s);
assert.match(sent[1], /Good morning/);
assert.deepEqual(store.loadOutbox(), []);

// 3. If WhatsApp drops again halfway, what didn't go out stays, in order, ahead of anything kept meanwhile.
store.addOutbox("reminder", "one", at("2026-11-10 09:00"));
store.addOutbox("reminder", "two", at("2026-11-10 09:05"));
store.addOutbox("job", "three", at("2026-11-10 09:10"));
sent = [];
let calls = 0;
const flaky = async (t) => {
  if (++calls === 2) {
    store.addOutbox("reminder", "kept meanwhile", at("2026-11-10 09:29"));
    return false;
  }
  sent.push(t);
  return true;
};
assert.equal(await flushOutbox(flaky, NOW), 1);
assert.deepEqual(store.loadOutbox().map((i) => i.text), ["two", "three", "kept meanwhile"]);

// A send that throws counts as not sent; nothing is lost.
assert.equal(await flushOutbox(async () => { throw new Error("detached Frame"); }, NOW), 0);
assert.deepEqual(store.loadOutbox().map((i) => i.text), ["two", "three", "kept meanwhile"]);

// Back online: all of it goes out.
sent = [];
assert.equal(await flushOutbox(async (t) => (sent.push(t), true), NOW), 3);
assert.deepEqual(store.loadOutbox(), []);

// 4. Older than 3 days is dropped, not sent.
store.addOutbox("reminder", "ancient", NOW - 4 * 24 * 3600_000);
sent = [];
assert.equal(await flushOutbox(async (t) => (sent.push(t), true), NOW), 0);
assert.deepEqual(sent, []);

// 5. The outbox never grows without limit.
for (let i = 0; i < 40; i++) store.addOutbox("reminder", `r${i}`, NOW);
assert.equal(store.loadOutbox().length, 30);
assert.equal(store.loadOutbox().at(-1).text, "r39");
store.takeOutbox();

// 6. Wiring: reminders, the summary and job results are kept; the outbox is emptied on connect and every tick.
const src = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
const core = src("core.js");
assert.match(core, /notify\("reminder", text, \{ keep: "reminder"/);
assert.match(core, /notify\("digest", text, \{ keep: "digest" \}\)/);
assert.match(core, /async function notify\(kind, text, opts\) \{[\s\S]*?return tellMe\(text, opts\);/);
assert.match(core, /async function tick\(\) \{[\s\S]*?deliverKept\(\)/);
assert.match(core, /on\("ready"[\s\S]*?deliverKept\(\)[\s\S]*?if \(readyOnce\) return/);
assert.match(src("laptop-control.js"), /tellMe\(text, \{ keep: "job" \}\)/);
// It only ever writes to your self-chat: the outbox sends through tellMe (sendToSelf), nothing else.
assert.doesNotMatch(src("outbox.js"), /sendMessage|sendApprovedDraft|whatsapp-guard/);

console.log("outbox tests passed");
