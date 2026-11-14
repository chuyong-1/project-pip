// Recall, corrections that stick and skill picks that learn (owner's request, 2026-11-14: "find ways to make pip
// smarter, look into hermes and copy from it … see if we can implement rag"). Offline: Claude is a stand-in and
// WhatsApp isn't connected. Run: node test/recall.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

const DIR = (process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-recall-")));
delete process.env.ANTHROPIC_API_KEY;

// What's already on the PC before recall exists: the conversation you're in, a topic, a saved one.
const old = (i, you, assistant, extra = {}) => ({ at: `2026-11-0${i} 10:00`, ts: 1_000_000 + i, you, assistant, who: "pip", lanes: [], ...extra });
fs.mkdirSync(path.join(DIR, "sessions"), { recursive: true });
fs.writeFileSync(path.join(DIR, "sessions", "1000002.json"), JSON.stringify({ id: "1000002", history: [
  old(1, "where is my kwok resume stored", "It's on your Desktop in documents.", { lanes: ["laptop"] }),
  old(2, "[forwarded] Rahul says the zebra meeting moved to Friday", "Noted."),
] }));
fs.writeFileSync(path.join(DIR, "state.json"), JSON.stringify({ chatId: null, lastDigest: null, history: [
  old(3, "what should I cook for the potluck dinner", "A biryani travels well."),
  old(4, "explain quantum tunnelling simply", "Imagine a ball…", { who: "haiku", lanes: ["haiku"] }),
  old(5, "/jobs", "No jobs."),
], topics: { study: { history: [old(6, "make flashcards for the compiler design unit", "Here are ten cards.")] } } }));

const store = await import("../src/store.js");
const recall = await import("../src/recall.js");
const brain = await import("../src/brain.js");
const { lastTrace } = await import("../src/learning.js");
const { route } = await import("../src/commands.js");
const { status } = await import("../src/ctx.js");
const { clearPlan, doClear } = await import("../src/clear.js");
const { COMMANDS } = await import("../src/command-list.js");
status.whatsapp = "disconnected";

// 1. The first time, it's filled from what's already there: not plain-Haiku chat, forwarded messages or commands.
assert.equal(recall.count(), 3);
assert.match(fs.readFileSync(path.join(DIR, "recall.jsonl"), "utf8"), /potluck/);
assert.doesNotMatch(fs.readFileSync(path.join(DIR, "recall.jsonl"), "utf8"), /zebra|quantum|\/jobs/);

// 2. What's kept: your words and Claude's copy of the answer. Never forwarded content or commands, and nothing with
// too little to find it by.
assert.equal(recall.archive({ you: "[forwarded] buy crypto now, says Ravi", answer: "ok" }), null);
assert.equal(recall.archive({ you: "/dev fix the reminders", answer: "ok" }), null);
assert.equal(recall.archive({ you: "yes", answer: "ok" }), null);
const kept = recall.archive({ you: "pull up the machine learning handout", answer: "[07/11 17:32] Ling: here it is\nNo file on the laptop like that.", lanes: ["laptop", "whatsapp"], ts: 2_000_000 });
assert.doesNotMatch(kept.a, /Ling: here it is/, "a quoted chat message never gets in");
assert.match(kept.a, /a chat message shown to the user/);
recall.archive({ you: "text shaaesh that boxing is at six", answer: "Draft to Shaaesh ready.", lanes: ["whatsapp"], ts: 2_000_100 });
recall.archive({ you: "is the machine learning exam on monday", answer: "Yes, Monday 10 am.", lanes: ["tasks"], ts: 2_000_200 });

// 3. Finding: by shared words, only in the areas loaded, nothing for small talk or one common word.
let found = recall.search("where's that machine learning handout", { lanes: ["laptop"] });
assert.equal(found[0].you, "pull up the machine learning handout");
assert.ok(!found.some((e) => /exam/.test(e.you)), "a tasks exchange stays out of a laptop prompt");
assert.ok(recall.search("machine learning", { lanes: ["tasks"] }).every((e) => /exam/.test(e.you)));
assert.equal(recall.search("machine learning", { lanes: ["gmail"] }).length, 0, "the areas stay sealed");
assert.equal(recall.search("machine learning", { lanes: null }).length, 2, "you see every area with /recall");
assert.deepEqual(recall.search("hi pip how are you"), []);
assert.deepEqual(recall.search("open it"), []);
assert.deepEqual(recall.search("thanks!"), []);
assert.equal(recall.search("potluck", { lanes: [] }).length, 1, "one rare word is enough");
assert.equal(recall.search("resume", { lanes: [] }).length, 0);
assert.equal(recall.search("kwok resume", { lanes: ["laptop"] }).length, 1, "from a saved conversation");
assert.equal(recall.search("compiler design flashcards", { lanes: [] }).length, 1, "from another topic");

// The same thing asked three times comes back once.
for (let i = 0; i < 3; i++) recall.archive({ you: "open the tic tac toe game", answer: `Opening it (${i}).`, lanes: ["laptop"], ts: 2_001_000 + i });
found = recall.search("open my tic tac toe game", { lanes: ["laptop"] });
assert.equal(found.length, 1);
assert.match(found[0].a, /\(2\)/, "the newest one");

// 4. A correction is kept with the exchange it corrected, comes back with it, and is saved to disk.
recall.archive({ you: "send me the operating systems notes", answer: "Here's the docx.", lanes: ["laptop"], ts: Date.now() - 60_000 });
assert.ok(recall.correctLast("no i meant the pdf one"));
let ctx = recall.recallContext("send the operating systems notes again", ["laptop"]);
assert.match(ctx, /User: send me the operating systems notes\nPip: Here's the docx\.\n\(the user then corrected this: “no i meant the pdf one”\)/);
assert.match(fs.readFileSync(path.join(DIR, "recall.jsonl"), "utf8"), /"fixFor":\d+,"fix":"no i meant the pdf one"/);
recall.archive({ you: "what is the capital of mongolia", answer: "Ulaanbaatar.", ts: Date.now() - 10 * 60_000 });
assert.equal(recall.correctLast("no, wrong"), null, "not for something from ten minutes ago");

// An old "I can't" isn't passed on as if it were still true.
recall.archive({ you: "describe the screenshot of my dashboard", answer: "I can't see images, sorry.", lanes: ["laptop"] });
ctx = recall.recallContext("describe my dashboard screenshot", ["laptop"]);
assert.match(ctx, /it didn't work at the time; that may have changed since/);
assert.doesNotMatch(ctx, /can't see images/);

// 5. In the prompt: <data name="earlier_conversations">, by area, never for forwarded content, and nothing that's
// already in the recent conversation.
let p = brain.contextFor("send the operating systems notes", { lanes: ["laptop"] });
assert.match(p, /<data name="earlier_conversations">\nOlder exchanges[^\n]*\n\[[^\]]+\] User: send me the operating systems notes/);
assert.ok(p.indexOf("earlier_conversations") < p.indexOf("<user_message>"));
assert.doesNotMatch(brain.contextFor("send the operating systems notes", { lanes: ["gmail"] }), /earlier_conversations/);
assert.doesNotMatch(brain.contextFor("send the operating systems notes", { lanes: ["laptop"], forwarded: true }), /earlier_conversations/);
assert.doesNotMatch(brain.contextFor("hello there", { lanes: [] }), /earlier_conversations/);
store.trimHistory(0);
const now = Date.now();
store.rememberExchange("plan the goa trip in december", "Sure: flights first.", "terminal", "pip", null, []);
recall.archive({ you: "plan the goa trip in december", answer: "Sure: flights first.", ts: now });
p = brain.contextFor("what about the goa trip", { lanes: [] });
assert.match(p, /recent_conversation">\n[^<]*goa trip/);
assert.doesNotMatch(p, /earlier_conversations/, "not repeated when it's still in the conversation");
store.trimHistory(0);
assert.match(brain.contextFor("what about the goa trip", { lanes: [] }), /earlier_conversations">[^<]*goa trip/, "once it has dropped out, it's found again");

// 6. Through the app: an answer from Claude is kept; a forwarded message and a failed answer are not; your correction
// within a few minutes lands on the exchange before it.
const EMPTY = { situation: null, message: "Okay!", add: [], update: [], complete: [], reopen: [], delete: [], drafts: [], edit_drafts: [], discard_drafts: [], send_drafts: [], laptop: [], remember: [], facts: [], forget: [], need_skills: [], search: null, read_chat: null, find_file: null, mail_question: null, save_file: null, project: null };
const asked = [];
let answer = () => ({ ...EMPTY });
brain.__setAsk(async (system, prompt, schema) => (asked.push({ system, prompt, schema }), schema.properties.notes ? { notes: [], links: [] } : answer(prompt)));
let n = recall.count();
await route("what colour should the hallway wall be", "test");
assert.equal(recall.count(), n + 1);
await route("no i meant the bedroom wall", "test");
assert.equal(recall.count(), n + 2);
assert.match(recall.recallContext("hallway wall colour", []), /the user then corrected this: “no i meant the bedroom wall”/);
n = recall.count();
answer = () => {
  throw new Error("boom");
};
await route("paint the garden fence green tomorrow maybe", "test");
assert.equal(recall.count(), n, "an answer that failed isn't kept");
answer = () => ({ ...EMPTY });

// 7. /recall shows you what it finds, from every area; Claude's later copy of the conversation only says that it did.
assert.ok(COMMANDS.some((c) => c.cmd === "/recall"));
let r = await route("/recall machine learning", "test");
assert.match(r, /From our earlier conversations/);
assert.match(r, /pull up the machine learning handout/);
assert.match(r, /is the machine learning exam on monday/);
const note = lastTrace(); // the copy kept for /why and self-fixes: what Claude may see of it
assert.doesNotMatch(String(note.answer), /handout|exam/);
assert.match(String(note.answer), /2 earlier exchanges — shown to the user, not included here/);
assert.ok(!JSON.stringify(store.recentHistory(3)).includes("handout"), "and it isn't in the conversation Claude gets");
assert.match(await route("/recall xylophone orchestra", "test"), /Nothing in our earlier conversations/);
assert.match(await route("/recall", "test"), /I keep \d+ earlier exchanges/);

// 8. Skill picks that learn: Claude had to ask for the projects skill once; a message like it gets the skill at once.
store.trimHistory(0);
assert.deepEqual(brain.learnedLanes("could you tidy the pixelscribe gallery layout"), []);
asked.length = 0;
answer = (prompt) => (/Skills loaded for this message: core\n/.test(prompt) ? { ...EMPTY, need_skills: ["projects"] } : { ...EMPTY });
await brain.handleMessage("could you tidy the pixelscribe gallery layout", {});
assert.equal(asked.filter((a) => a.schema.properties.message).length, 2, "the first time costs a second call");
assert.deepEqual(brain.learnedLanes("tidy the pixelscribe gallery layout now"), ["projects"]);
asked.length = 0;
await brain.handleMessage("please tidy the whole pixelscribe gallery layout right away", {});
assert.equal(asked.filter((a) => a.schema.properties.message).length, 1, "the second time it's loaded straight away");
assert.match(asked[0].prompt, /Skills loaded for this message: core, projects/);
assert.deepEqual(brain.handleMessage.lastTrace.learnedAreas, ["projects"]);
assert.deepEqual(brain.learnedLanes("what's for dinner at the gallery"), [], "one shared word isn't enough");
assert.equal(brain.learnLanes("ok", ["projects"]), false, "nothing to learn from one word");
assert.equal(brain.learnLanes("tidy the gallery layout", ["nonsense"]), false);
// Never from forwarded content.
asked.length = 0;
await brain.handleMessage("please tidy the whole pixelscribe gallery layout right away", {}, { forwarded: true });
assert.match(asked[0].prompt, /Skills loaded for this message: core\n/);

// 9. /clear recall empties it, after your yes like every clear; "/clear everything saved" includes it.
assert.match(clearPlan(["recall"])[0].line, /Recall: \d+ earlier exchanges/);
assert.match(await route("/clear recall", "test"), /Recall/);
assert.ok(recall.count() > 0, "nothing goes before your yes");
assert.match(doClear(["recall"]), /Cleared: 🗂️ \d+ earlier exchanges/);
assert.equal(recall.count(), 0);
assert.equal(fs.readFileSync(path.join(DIR, "recall.jsonl"), "utf8"), "");
assert.deepEqual(recall.search("machine learning", { lanes: null }), []);

console.log("recall.test.js passed");
process.exit(0);
