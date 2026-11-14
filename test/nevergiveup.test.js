// Never gives up (src/brain.js, owner's choice 2026-11-15): an "I can't / not sure" answer that did nothing gets ONE
// more try with every skill loaded. No AI calls (the ask is injected). Run: node test/nevergiveup.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-ngu-"));
delete process.env.ANTHROPIC_API_KEY;
const brain = await import("../src/brain.js");

const actions = new Proxy({}, { get: () => () => "" });

// 1. The phrases that count as giving up — and the ones that don't.
for (const s of ["I can't do that from here.", "I'm not sure what you mean by that.", "Sorry, I cannot clear drafts.", "I don't know how to do this yet.", "I'm unable to open that."]) assert.ok(brain.GIVES_UP.test(s), s);
for (const s of ["Sure, just confirm below.", "Done! 🎉", "Can't wait to see it.", "That can't be Ling — she's offline."]) assert.ok(!brain.GIVES_UP.test(s), s);

// 2. First answer gives up with no action → one retry, with every skill and the push; the better answer wins.
let systems = [];
brain.__setAsk(async (system) => {
  systems.push(system);
  return systems.length === 1 ? { message: "I can't do that from here." } : { message: "Do you want me to discard draft #1 (to Ling) or #2 (to Rahul)?" };
});
let reply = await brain.handleMessage("clear drafts", actions);
assert.equal(systems.length, 2, "exactly one retry");
assert.match(systems[1], /One more try/, "the retry says why");
assert.match(reply, /draft #1/, "the second answer is used");
assert.equal(brain.handleMessage.lastTrace.retried, true, "/why shows the retry");

// 3. Still giving up on the second try: the first answer stands (no loop, no third call).
systems = [];
brain.__setAsk(async (system) => (systems.push(system), { message: "I can't do that from here." }));
reply = await brain.handleMessage("do the impossible thing", actions);
assert.equal(systems.length, 2);
assert.match(reply, /can't/);

// 4. An answer that DID something is never retried, even if it says "can't" ("I can't send without your yes").
systems = [];
brain.__setAsk(async (system) => (systems.push(system), { message: "Drafted — I can't send it without your yes.", drafts: [{ to: "Ling", text: "hi" }] }));
await brain.handleMessage("tell ling hi", actions);
assert.equal(systems.length, 1, "no retry when the plan acted");

console.log("All never-gives-up tests passed.");
process.exit(0);
