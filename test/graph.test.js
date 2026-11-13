// Pip's knowledge graph (src/graph.js, 2026-11-11): built from Pip's own data and your own words, only the matching
// bits go to Claude (by area), and you can see and fix it (/know, /unlearn, the Graph tab). Offline, made-up data.
// Run: node test/graph.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-graph-"));
process.env.PIP_DEMO = "1"; // no real project names from this laptop in a test
process.env.NODE_ENV = "production";
const store = await import("../src/store.js");
const g = await import("../src/graph.js");
const apps = await import("../src/apps.js");
const picks = await import("../src/picks.js");
const { contextFor } = await import("../src/brain.js");
const { command, isInstant } = await import("../src/commands.js");

// Made-up life: a task, an application, a pick, a sent draft, a memory, and links learned from your words.
store.addTasks([{ title: "Interview: Zomato (SDE intern)", due: "2026-11-13 10:00" }, { title: "OS assignment 3", due: "2026-11-20" }]);
apps.addApp({ company: "Zomato", role: "SDE intern" });
apps.applyUpdate(1, "interview", "2026-11-13 10:00");
picks.rememberPick("chat", "sam", { id: "sam1@c.us", name: "Sam Lee" });
const d = store.addDraft({ chatId: "ling@c.us", toName: "Ling", text: "see you in class" });
store.finishDraft(d.id, "sent");
store.remember("Ling is my lab partner");
assert.equal(g.learn([
  { from: "Ling", from_kind: "person", relation: "classmate in", to: "OS", to_kind: "course" },
  { from: "OS", from_kind: "course", relation: "taught by", to: "Prof Rao", to_kind: "person" },
  { from: "Ling", from_kind: "person", relation: "classmate in", to: "OS", to_kind: "course" }, // duplicate
  { from: "x", from_kind: "weird", relation: "", to: "y", to_kind: "thing" }, // junk
]), 2);

// 1. The graph joins things up by name.
const graph = g.buildGraph();
assert.ok(graph.nodes.get("zomato")?.kind === "company");
assert.ok(graph.nodes.get("sam lee")?.aliases.has("sam"), "your pick: 'sam' = Sam Lee");
assert.ok(graph.edges.some((e) => e.from === "zomato" && e.to === "interview: zomato (sde intern)"), "the task hangs off the company");
assert.ok(graph.edges.some((e) => e.from === "ling" && e.rel === "you said"), "the memory hangs off Ling");

// 2. Only the bits your message mentions go to Claude, and only from the areas loaded for it.
let c = g.contextFor("tell ling the OS notes are ready", ["whatsapp"]);
assert.match(c, /Ling —classmate in→ OS/);
assert.match(c, /OS —taught by→ Prof Rao/);
assert.match(c, /Ling —you said→ Ling is my lab partner/);
assert.doesNotMatch(c, /Zomato/, "nothing about things you didn't mention");
c = g.contextFor("how is the zomato interview going", ["tasks"]);
assert.match(c, /Zomato —interview on Fri 13 Nov 10:00→ interview/);
assert.match(g.contextFor("message sam", ["whatsapp"]), /“sam” = Sam Lee \(the user's earlier pick\)/);
assert.equal(g.contextFor("message sam", ["laptop"]), "", "a laptop prompt doesn't get your WhatsApp contacts");
assert.equal(g.contextFor("what's the weather", ["tasks"]), "");
// "her" = the chat you last looked at.
store.saveState({ ...store.loadState(), lastChat: { id: "ling@c.us", name: "Ling", at: Date.now() } });
assert.match(g.contextFor("remind her about the lab", ["whatsapp"]), /Ling/);

// 3. In the real prompt: <data name="what_pip_knows">, and never for forwarded content.
const p = contextFor("tell ling the OS notes are ready", { lanes: ["whatsapp"] });
assert.match(p, /<data name="what_pip_knows">\n[^<]*Ling —classmate in→ OS[^<]*<\/data>/);
assert.doesNotMatch(contextFor("tell ling the OS notes are ready", { lanes: ["whatsapp"], forwarded: true }), /what_pip_knows/);
assert.doesNotMatch(contextFor("hello there", { lanes: [] }), /what_pip_knows/);
// The summariser is asked for links, only from the user's own lines.
const brainSrc = fs.readFileSync(new URL("../src/brain.js", import.meta.url), "utf8");
assert.match(brainSrc, /taken ONLY from the user's own lines \(never from Pip's replies\)/);
assert.match(brainSrc, /required: \["notes", "links"\]/);

// 4. Seeing it and fixing it: /know, "what do you know about…", /know learned, /unlearn.
let r = await command("/know");
assert.match(r, /What Pip knows\*\n/);
assert.match(r, /2 learned from what you said/);
r = await command("what do you know about Ling?");
assert.match(r, /🧑 \*Ling\* \(person\)\n/);
assert.match(r, /├─ classmate in → 📚 OS {2}_#1_/);
assert.match(r, /│ {2}[├└]─ taught by → 🧑 Prof Rao/, "one step further out");
assert.match(r, /│ {2}[├└]─ task → ✅ OS assignment 3/, "the OS task joins in by name");
assert.match(await command("/know sam"), /Sam Lee/, "by your pick's name too");
assert.match(await command("/know nobody-here"), /don't know anything about “nobody-here”/);
assert.match(await command("/know learned"), /#1 Ling —classmate in→ OS\n#2 OS —taught by→ Prof Rao/);
assert.match(await command("/unlearn 2"), /Forgot: OS —taught by→ Prof Rao/);
assert.doesNotMatch(g.contextFor("the OS exam", ["tasks"]), /Prof Rao/);
assert.match(await command("/unlearn 9"), /No learned link #9/);
assert.ok(isInstant("/know") && isInstant("/know ling") && isInstant("/unlearn 3"));

// 5. /clear graph empties what was learned (after your yes); what comes from tasks and apps stays.
await command("/clear graph");
assert.match(store.getPending().prompt, /Knowledge graph: 1 link learned from what you said/);
assert.match(await command("yes"), /1 learned link/);
assert.equal(g.listLearned().length, 0);
assert.ok(g.buildGraph().nodes.has("zomato"));

// 6. The Graph tab in Pip's window: the overview, then a name to explore.
g.learn([{ from: "Ling", from_kind: "person", relation: "classmate in", to: "OS", to_kind: "course" }]);
const React = (await import("react")).default;
const { render } = await import("ink-testing-library");
const { App } = await import("../src/tui.js");
const wait = (ms) => new Promise((res) => setTimeout(res, ms));
const app = render(React.createElement(App));
app.stdout.rows = 44;
app.stdout.emit("resize");
await wait(300);
const frame = () => app.lastFrame().replace(/\x1b\[[0-9;]*m/g, "");
for (const ch of "/know") app.stdin.write(ch); // the Graph view: opened by command (it left the Tab row, 2026-11-12)
await wait(50);
app.stdin.write("\r");
await wait(300);
assert.match(frame(), /links · 1 learned from what you said · type a name to explore it/);
assert.match(frame(), /🏢 Zomato {2}company/);
for (const ch of "ling") app.stdin.write(ch);
app.stdin.write("\r");
await wait(300);
assert.match(frame(), /Exploring “ling”/);
assert.match(frame(), /🧑 Ling {2}person/);
assert.match(frame(), /classmate in → 📚 OS {2}#\d+/);
app.stdin.write("\x1b"); // Esc: back to the overview
await wait(200);
assert.doesNotMatch(frame(), /Exploring/);
app.unmount();

// 2026-11-14: facts from each message, kept only when you typed the names; one relation in other words is one link.
{
  assert.equal(g.relStem("studies"), g.relStem("studying"));
  assert.equal(g.relStem("works at"), g.relStem("working at"));
  assert.notEqual(g.relStem("teaches"), g.relStem("studies"));
  const typed = "btw shanvi is my girlfriend and I'm doing OS this sem";
  const facts = [
    { from: "Shanvi", from_kind: "person", relation: "girlfriend of", to: "You", to_kind: "person" },
    { from: "me", from_kind: "person", relation: "studies", to: "OS", to_kind: "course" },
    { from: "Rahul", from_kind: "person", relation: "brother of", to: "Sam", to_kind: "person" }, // not in your words
    { from: "you", from_kind: "person", relation: "is", to: "me", to_kind: "person" },
  ];
  const kept = g.groundFacts(facts, typed);
  assert.deepEqual(kept.map((f) => `${f.from}|${f.to}`), ["Shanvi|You", "You|OS"], "only names you typed; 'me' is You");
  assert.equal(g.groundFacts(facts, "").length, 0, "no words, no facts");
  const before = g.listLearned().length;
  const added = g.learnLinks(kept);
  assert.equal(added.length, 2);
  assert.ok(added.every((l) => Number.isInteger(l.id)), "ids for /unlearn");
  assert.equal(g.learnLinks([{ from: "You", from_kind: "person", relation: "studying", to: "OS", to_kind: "course" }]).length, 0, "studying = studies");
  assert.equal(g.listLearned().length, before + 2);
  // Through a real plan: the reply says what was noted; a forwarded message notes nothing.
  const { applyPlan, limitForwarded } = await import("../src/brain.js");
  const reply = await applyPlan({ facts: [{ from: "Priya", from_kind: "person", relation: "lab partner in", to: "DBMS", to_kind: "course" }] }, {}, "priya is my lab partner in DBMS");
  assert.match(reply, /🧠 Noted: Priya — lab partner in → DBMS _\(\/unlearn \d+\)_/);
  assert.deepEqual(limitForwarded({ facts: kept }).facts, []);
}

// 2026-11-14: the people and groups you talk to on WhatsApp, by code from the local index (names and counts only).
{
  const chat = (id, name, isGroup = false) => ({ id, name, isGroup });
  const stats = [
    { chat: chat("1@c.us", "Shanvi Dumbo ( Baby🫶)"), mine: 30, theirs: 40, authors: new Map() },
    { chat: chat("2@c.us", "Aditya Rai"), mine: 5, theirs: 9, authors: new Map() },
    { chat: chat("3@c.us", "Aditya Mausaji"), mine: 4, theirs: 2, authors: new Map() },
    { chat: chat("4@c.us", "+91 93119 12251"), mine: 9, theirs: 9, authors: new Map() },
    { chat: chat("5@c.us", "Barely talk"), mine: 1, theirs: 20, authors: new Map() },
    { chat: chat("9@g.us", "OS project group", true), mine: 6, theirs: 50, authors: new Map([["Aditya Rai", 10], ["Stranger", 3]]) },
    { chat: chat("8@g.us", "Muted group", true), mine: 0, theirs: 90, authors: new Map() },
  ];
  const G = { nodes: new Map(), edges: [] };
  const node = (label, kind, lane) => {
    const id = label.toLowerCase();
    if (!G.nodes.has(id)) G.nodes.set(id, { id, label, kind, lane, aliases: new Set() });
    return G.nodes.get(id);
  };
  const edge = (a, rel, b, lane) => G.edges.push({ from: a.id, to: b.id, rel, lane });
  g.whatsappPeople(node, edge, node("You", "you", "core"), stats);
  const names = [...G.nodes.values()].filter((n) => n.kind === "person").map((n) => n.label);
  assert.deepEqual(names.sort(), ["Aditya Mausaji", "Aditya Rai", "Shanvi Dumbo ( Baby🫶)"], "you wrote 3+; no phone numbers");
  assert.ok(G.nodes.get("shanvi dumbo ( baby🫶)").aliases.has("shanvi"), "a first name only one person has is an alias");
  assert.ok(!G.nodes.get("aditya rai").aliases.has("aditya"), "two Adityas: no first-name alias");
  assert.ok(G.nodes.has("os project group") && !G.nodes.has("muted group"), "groups you write in");
  assert.ok(G.edges.some((e) => e.from === "aditya rai" && e.rel === "in group" && e.to === "os project group"));
  assert.ok(!G.nodes.has("stranger"), "people you don't chat with aren't added");
  assert.ok(G.edges.every((e) => e.lane === "whatsapp"), "WhatsApp area only");
}

console.log("knowledge graph tests passed");
process.exit(0);
