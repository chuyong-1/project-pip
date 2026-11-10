// Proof a message went, and the laptop pop-up when WhatsApp is down (plan step 6, 2026-11-10). Offline: a fake
// "tell" stands in for your self-chat and timings are shortened. Run: node test/delivery.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-delivery-"));
const store = await import("../src/store.js");
const dv = await import("../src/delivery.js");
const { shouldWarnDown, downText, DOWN_WARN_MS } = await import("../src/popup.js");

const told = [];
dv.initDelivery({ tell: async (t) => told.push(t), waitMs: 60, warnAfterMs: 150, watchForMs: 400 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const draft = (to) => store.addDraft({ chatId: `${to}@c.us`, toName: to, text: "hi" });

// 1. ✓✓ within a few seconds: said in the "Sent" reply itself, no extra message; the draft notes when.
let d = draft("Sam");
let p = dv.watchDelivery("m1", { draftId: d.id, toName: "Sam", ack: 1 });
dv.onAck("m1", 2);
assert.equal(await p, true);
assert.deepEqual(told, []);
assert.match(store.getDraft(d.id).delivered, /^\d{4}-\d\d-\d\d \d\d:\d\d$/);

// 2. ✓✓ later: a short "Delivered" message when it arrives.
d = draft("Ling");
p = dv.watchDelivery("m2", { draftId: d.id, toName: "Ling", ack: 1 });
assert.equal(await p, false);
dv.onAck("m2", 2);
assert.match(told.pop(), new RegExp(`^✓✓ Delivered to \\*Ling\\* at \\d\\d:\\d\\d \\(draft #${d.id}\\)\\.$`));

// 3. Not delivered after the wait: one warning that says why; then the ✓✓ if it comes later.
d = draft("Mia");
dv.watchDelivery("m3", { draftId: d.id, toName: "Mia", ack: 1 });
await sleep(200);
assert.match(told.pop(), /hasn't reached their phone after .*WhatsApp has it \(✓\), but their phone may be off/);
dv.onAck("m3", 3); // read counts as delivered too
assert.match(told.pop(), /Delivered to \*Mia\*/);
d = draft("Raj");
dv.watchDelivery("m4", { draftId: d.id, toName: "Raj", ack: 0 });
await sleep(200);
assert.match(told.pop(), /hasn't left your phone yet\. Check that your phone has internet/);

// 4. An error tick is reported; old or unknown messages are ignored; watching stops after a while.
d = draft("Ana");
p = dv.watchDelivery("m5", { draftId: d.id, toName: "Ana", ack: 1 });
dv.onAck("m5", -1);
assert.match(told.pop(), /couldn't deliver draft #\d+ to \*Ana\*/);
assert.equal(await p, false, "the Sent reply isn't left waiting");
const before = told.length;
dv.onAck("not-ours", 2);
dv.onAck("m1", 2); // already done
assert.equal(told.length, before);
await sleep(450);
assert.equal(dv.watchedCount(), 0, "nothing watched forever");
assert.equal(await dv.watchDelivery(null, { draftId: 1, toName: "x" }), false, "no message id: nothing to watch");

// 5. The laptop pop-up: only after 15 minutes down, once per outage, at most once an hour.
const now = Date.now();
const w = (o) => shouldWarnDown({ whatsapp: "disconnected", downSince: now - DOWN_WARN_MS - 1000, warnedThisOutage: false, lastWarnAt: 0, ...o }, now);
assert.equal(w({}), true);
assert.equal(w({ whatsapp: "ready" }), false);
assert.equal(w({ downSince: now - 5 * 60_000 }), false, "5 minutes is too soon");
assert.equal(w({ warnedThisOutage: true }), false, "once per outage");
assert.equal(w({ lastWarnAt: now - 20 * 60_000 }), false, "at most once an hour");
assert.equal(w({ lastWarnAt: now - 61 * 60_000 }), true);
assert.match(downText("qr", 16), /waiting to be linked \(scan the code in Pip's window\) for 16 minutes/);
assert.match(downText("disconnected", 20), /Reminders are kept and will be sent when it's back/);

// 6. Wiring and the rules: delivery is only read (the ack event), nothing is marked read or sent to anyone else,
// and the "Sent" reply repeats the exact text.
const src = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
assert.doesNotMatch(src("delivery.js"), /sendMessage|sendSeen|markSeen|sendApprovedDraft|whatsapp-guard/);
assert.match(src("core.js"), /ctx\.wa\.on\("message_ack", \(msg, ack\) => onAck\(/);
assert.match(src("commands.js"), /watchDelivery\(msg\?\.id\?\._serialized/);
assert.match(src("commands.js"), /Sent draft #\$\{id\} to \*\$\{approved\.toName\}\* \(\$\{tick\}\):\\n“\$\{approved\.text\}”/);

console.log("delivery tests passed");
