// "who texts me the most?" (real miss, 2026-11-16: Pip said it doesn't keep a count). Answered instantly from Pip's
// own copy of your chats: counts and names only, never message text; your self-chat isn't counted. Laptop messages
// load the laptop skill first time (nightly reviews: "what my schedular does", "mute the volume" needed a second call).
// Offline: no AI, no WhatsApp. Run: node test/who-most.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-whomost-"));
const { parseFast } = await import("../src/fastpath.js");
const index = await import("../src/messages.js");
const { pickLanes } = await import("../src/skills.js");

// 1. Which messages it answers, and for what time.
const p = (t) => parseFast(t);
assert.deepEqual(p("okay who is the person who texts me the most on whatsapp"), { kind: "who_most", days: 30, mine: false });
assert.deepEqual(p("who texts me the most"), { kind: "who_most", days: 30, mine: false });
assert.deepEqual(p("who messages me most this week?"), { kind: "who_most", days: 7, mine: false });
assert.deepEqual(p("who do I text the most"), { kind: "who_most", days: 30, mine: true });
assert.deepEqual(p("who do i talk to most today"), { kind: "who_most", days: 1, mine: true });
assert.deepEqual(p("my top chats ever"), { kind: "who_most", days: null, mine: false });
assert.equal(p("busiest groups on whatsapp").kind, "who_most");
for (const t of ["who texted me", "who is Sam", "what did Ling say?", "tell Sam he texts me the most", "who texts me the most and what did they say about the exam"]) {
  assert.notEqual(p(t)?.kind, "who_most", t);
}

// 2. The answer: people by their messages (or yours), busiest groups, self-chat left out, no message text.
const now = Date.UTC(2026, 10, 30, 12) ;
const s = Math.floor(now / 1000);
const chat = (id, name, isGroup = false) => (index.rememberChat({ id, name, isGroup, t: s }), { id, name, isGroup });
const me = chat("me@c.us", "Me");
const ling = chat("ling@c.us", "Ling");
const sam = chat("sam@c.us", "Sam");
const grp = chat("1203@g.us", "CSE (AIML)", true);
let n = 0;
const msg = (c, fromMe, ago, author) => index.add({ id: `m${n++}`, body: "secret words here", t: s - ago, fromMe, type: "chat", notifyName: author }, c);
for (let i = 0; i < 5; i++) msg(ling, false, 3600);
msg(ling, true, 3600);
for (let i = 0; i < 2; i++) msg(sam, false, 3600);
for (let i = 0; i < 4; i++) msg(sam, true, 3600);
for (let i = 0; i < 9; i++) msg(me, false, 3600);
for (let i = 0; i < 3; i++) msg(grp, false, 3600, i ? "Arjun" : "Priya");
for (let i = 0; i < 7; i++) msg(sam, false, 40 * 86_400); // older than 30 days

const out = index.whoTalksMost({ now, skip: new Set(["me@c.us"]) });
assert.match(out, /Who texts you most\* \(the last 30 days\)\n1\. \*Ling\*: 5 messages from them · 1 from you\n2\. \*Sam\*: 2 messages from them · 4 from you/);
assert.match(out, /Busiest groups\*\n1\. \*CSE \(AIML\)\*: 3 messages \(most from Arjun\)/);
assert.doesNotMatch(out, /\bMe\b|secret/, "no self-chat, no message text");
assert.match(index.whoTalksMost({ now, mine: true, skip: new Set(["me@c.us"]) }), /Who you text most[\s\S]*1\. \*Sam\*/);
assert.match(index.whoTalksMost({ now, days: null, skip: new Set(["me@c.us"]) }), /1\. \*Sam\*: 9 messages/, "ever counts the old ones");
assert.match(index.whoTalksMost({ now: now + 400 * 86_400_000, days: 1 }), /haven't seen any WhatsApp messages in today/);

// 3. Through the real fast path: answered instantly, no AI.
const { fastPath } = await import("../src/commands.js");
assert.match(await fastPath("who texts me the most", "test"), /Who texts you most/);

// 4. Laptop messages load the laptop skill on the first call; plain chat doesn't.
for (const t of ["hey can you understand what my schedular does?", "play some music", "mute the volume", "turn on dark mode", "is my wifi connected", "minimise everything", "increase brightness", "what's my ip", "close chrome"]) {
  assert.ok(pickLanes(t).includes("laptop"), t);
}
for (const t of ["haha nice", "why is the sky blue?", "explain recursion", "i'm closing in on the deadline", "in other words", "thanks!"]) {
  assert.ok(!pickLanes(t).includes("laptop"), t);
}

console.log("who-most.test.js passed");
process.exit(0);
