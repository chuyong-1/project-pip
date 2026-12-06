// Offline. Run: node test/matrix-cast.test.js
import assert from "node:assert/strict";
import { CAST, GROUPS, SOLO_GROUP, writeDay } from "../src/matrix/cast.js";

const ids = new Set(CAST.map((p) => p.id));
assert.equal(CAST.length, 12);
assert.equal(ids.size, 12);
for (const p of CAST) {
  assert.match(p.id, /^[a-z-]+@c\.us$/);
  assert.ok(p.name && p.relation && p.style);
}
const names = CAST.map((p) => p.name);
for (const name of ["Riya", "Arjun", "Kabir", "Dev", "Mom"]) assert.ok(names.includes(name));
assert.equal(new Set(names.filter((name) => name.split(" ")[0] === "Sam")).size, 2);
assert.deepEqual(GROUPS.map((g) => g.name), ["Family", "College friends", "Project team"]);
assert.equal(new Set([...GROUPS, SOLO_GROUP].map((g) => g.id)).size, 4);
assert.deepEqual(SOLO_GROUP.members, ["me@c.us"]);
for (const g of GROUPS) {
  assert.match(g.id, /^[a-z-]+@g\.us$/);
  assert.ok(g.members.includes("me@c.us"));
  assert.ok(g.members.length > 2 && g.members.every((id) => id === "me@c.us" || ids.has(id)));
}

const dm = { from: "riya@c.us", chat: "riya@c.us", body: "Meet by the blue gate?" };
const groupMessage = { from: "tuli@c.us", chat: "family@g.us", body: "Pass this kite along!", forwarded: true };
let calls = 0;
let prompt, schema;
const messages = await writeDay({
  day: 7, cast: [...CAST, { id: "private-contact", name: "private-name" }],
  threads: [{ chat: dm.chat, body: "private-history" }, "private-thread"],
  claude: async (...args) => {
    calls++;
    [prompt, schema] = args;
    return { messages: [
      null, { ...dm, from: "private-contact" }, { ...dm, chat: "stranger@c.us" },
      { ...dm, chat: SOLO_GROUP.id }, { ...dm, chat: "arjun@c.us" }, { ...dm, chat: "family@g.us" },
      { ...dm, body: 7 }, { ...dm, body: "  " }, { ...dm, forwarded: "true" },
      dm, groupMessage,
    ] };
  },
});
assert.deepEqual(messages, [dm, groupMessage]);
assert.equal(calls, 1);
assert.match(prompt, /day 7/);
assert.ok(prompt.includes(CAST[0].style));
assert.doesNotMatch(prompt, /private-/);
assert.deepEqual(schema.properties.messages.items.required, ["from", "chat", "body"]);

const offline = await writeDay({ day: 7, claude: null });
assert.ok(offline.length);
assert.notDeepEqual(await writeDay({ day: 8 }), offline);
for (const m of offline) {
  assert.ok(ids.has(m.from) && m.body.trim());
  assert.ok(m.chat === m.from || GROUPS.some((g) => g.id === m.chat && g.members.includes(m.from)));
}
assert.ok(offline.some((m) => m.from === "tuli@c.us" && m.forwarded === true));
for (const result of [null, "junk", { messages: {} }, { messages: [] }, { messages: [{ ...dm, body: null }] }, new Error("out of usage")]) {
  let attempts = 0;
  const lines = await writeDay({ day: 7, claude: async () => {
    attempts++;
    if (result instanceof Error) throw result;
    return result;
  } });
  assert.equal(attempts, 1);
  assert.deepEqual(lines, offline);
}

const riyaOnly = await writeDay({ day: 7, cast: CAST.filter((p) => p.name === "Riya"), claude: async () => ({ messages: [groupMessage] }) });
assert.deepEqual(riyaOnly.map((m) => m.from), [dm.from]);
console.log("matrix-cast.test.js passed");
