// "No reply yet" lines in the morning message, and /quiet (plan step 10, 2026-11-11). Offline, made-up chats.
// Run: node test/followups.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-followups-"));
const store = await import("../src/store.js");
const index = await import("../src/messages.js");
const { waitingOnThem, isQuiet } = await import("../src/followups.js");
const { morningText } = await import("../src/morning.js");
const { command, isInstant } = await import("../src/commands.js");

const H = 3600_000;
const now = store.parseLocal("2026-11-11 08:00").getTime();
const at = (hoursAgo) => store.formatLocal(new Date(now - hoursAgo * H));
const sent = (id, chatId, toName, hoursAgo, status = "sent") => ({ id, chatId, toName, text: "x", status, finished: at(hoursAgo) });

// 1. Who hasn't answered: sent 20 h to 4 days ago, one-to-one chats only, your newest message per chat, at most 3.
const drafts = [
  sent(1, "sam@c.us", "Sam", 30), // no reply → listed
  sent(2, "ling@c.us", "Ling", 30), // replied → not listed
  sent(3, "mia@c.us", "Mia", 5), // too soon
  sent(4, "raj@c.us", "Raj", 6 * 24), // too old
  sent(5, "group@g.us", "CSE group", 30), // groups: never
  sent(6, "ana@c.us", "Ana", 40, "pending"), // not sent
  sent(7, "sam@c.us", "Sam", 26), // Sam again: only the newest counts
];
const replied = (chatId) => chatId === "ling@c.us";
const w = waitingOnThem(now, { drafts, replied });
assert.deepEqual(w.map((x) => [x.name, x.id]), [["Sam", 7]]);
assert.equal(waitingOnThem(now, { drafts: Array.from({ length: 6 }, (_, i) => sent(i, `p${i}@c.us`, `P${i}`, 30)), replied: () => false }).length, 3, "at most 3");

// 2. The real check against the chat index: a message from them after yours counts as a reply; your own doesn't.
index.rememberChat({ id: "kai@c.us", name: "Kai", isGroup: false, t: 1 });
const sentAt = Math.floor((now - 30 * H) / 1000);
index.add({ id: "k1", body: "my own follow-up", t: sentAt + 60, fromMe: true, type: "chat" }, index.chatInfo("kai@c.us"));
assert.equal(index.repliedSince("kai@c.us", sentAt), false, "your own messages aren't a reply");
index.add({ id: "k2", body: "ok!", t: sentAt + 120, fromMe: false, type: "chat" }, index.chatInfo("kai@c.us"));
assert.equal(index.repliedSince("kai@c.us", sentAt), true);
assert.equal(index.repliedSince("kai@c.us", sentAt + 600), false, "a reply from before doesn't count");

// 3. In the morning message: names only (never what anyone wrote), and how to follow up or stop these.
let t = morningText({ now: new Date(now), waitingOn: w, backupDay: "2026-11-11" });
assert.match(t, /⏳ \*No reply yet\*\n• Sam \(your message on \w{3}\)\nSay \*follow up with Sam\* for a polite nudge to approve, or \*\/quiet\* to stop these\./);
assert.doesNotMatch(morningText({ now: new Date(now), backupDay: "2026-11-11" }), /No reply yet/);

// 4. /quiet and /quiet off (instant).
assert.equal(isQuiet(), false);
assert.match(await command("/quiet"), /Quiet: no “no reply yet” lines and no 9 pm list/);
assert.equal(isQuiet(), true);
assert.match(await command("/quiet off"), /Back on/);
assert.equal(isQuiet(), false);
assert.ok(isInstant("/quiet") && isInstant("/quiet off"));

// 5. Wiring: the morning message gets the list unless quiet; the 9 pm list respects quiet; nothing is sent to anyone.
const core = fs.readFileSync(new URL("../src/core.js", import.meta.url), "utf8");
assert.match(core, /const waitingOn = isQuiet\(\) \? \[\] : waitingOnThem\(now\.getTime\(\)\)/);
assert.match(core, /pm >= 0 && ready && !isQuiet\(\) && claimToday\("lastTomorrow", now\)/);
const src = fs.readFileSync(new URL("../src/followups.js", import.meta.url), "utf8");
assert.doesNotMatch(src, /sendMessage|sendApprovedDraft|tellMe|\.body/, "only whether they replied, never what; never sends");

console.log("follow-up tests passed");
