// Pip's screen, 2026-11-11: the Today and Inbox tabs, the command menu, and picking rows with ↑↓ + Enter.
// Offline: no AI, no WhatsApp. Run: node test/frontend.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-frontend-"));
delete process.env.ANTHROPIC_API_KEY;
process.env.PIP_CONFIRM_MINUTES = "0.03"; // an unanswered y/n gives up after ~2 s here (15 min for real)
const store = await import("../src/store.js");
const index = await import("../src/messages.js");
const { commandMenu, suggestCommand, COMMANDS } = await import("../src/command-list.js");
const { todayLines, inboxLines, taskOrder } = await import("../src/tui.js");

const text = (lines) => lines.map((l) => (l.parts ? l.parts.map((p) => p.text).join("") : l.text || "")).join("\n");
const at = (days, h, m = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(h, m, 0, 0);
  return store.formatLocal(d);
};

// 1. The command menu: what shows while you type, and typo fixes.
assert.deepEqual(commandMenu("/dr").map((c) => c.cmd), ["/drafts", "/drop"]);
assert.deepEqual(commandMenu("/dra").map((c) => c.cmd), ["/drafts"]);
assert.equal(commandMenu("/").length, 5, "just '/' shows the first few");
assert.ok(commandMenu("/s").every((c) => c.cmd.startsWith("/s")));
assert.deepEqual(commandMenu("/send 3"), [], "gone once you're typing the command's own words");
assert.deepEqual(commandMenu("hello"), []);
assert.equal(suggestCommand("/jbos"), "/jobs");
assert.equal(suggestCommand("/job"), "/jobs");
assert.equal(suggestCommand("/taks"), "/tasks");
assert.equal(suggestCommand("/zzzzzz"), null);
assert.equal(new Set(COMMANDS.map((c) => c.cmd)).size, COMMANDS.length, "no command listed twice");

// 2. Today: one screen of what needs you.
const now = new Date();
now.setHours(12, 0, 0, 0);
const empty = { tasks: [], drafts: [], apps: [], inbox: [], waiting: null, outbox: 0 };
assert.match(text(todayLines(empty, 90, now)), /All clear/);
store.addTasks([
  { title: "Submit ML assignment", due: at(0, 23, 59), remind_at: at(0, 20), priority: "high" },
  { title: "Return library book", due: at(-1, 10), priority: "normal" },
  { title: "Dentist", due: at(1, 15), priority: "normal" },
]);
store.addDraft({ chatId: "sam@c.us", toName: "Sam", text: "Running 10 min late, save me a seat!" });
const data = {
  tasks: store.loadTasks().tasks,
  drafts: store.loadDrafts().drafts,
  apps: [{ id: 1, company: "Zomato", status: "interview", when: at(3, 10), applied: at(-5, 9) }],
  inbox: [{ chat: { id: "g1", name: "Study group", isGroup: true }, count: 14, last: { ts: Math.floor(Date.now() / 1000), body: "deadline moved", from: "Priya" } }],
  waiting: { question: "Send draft #1 to Sam? (waiting for yes/no)", type: "confirm_send" },
  outbox: 2,
};
const today = text(todayLines(data, 90, now, [{ id: 7, progress: "▓▓░ 40% · writing snake.js" }]));
for (const want of [/Pip is waiting for your answer\n\s+Send draft #1 to Sam\?/, /Working on the laptop \(1\)\n\s+#7 ▓▓░ 40%/, /Overdue \(1\)\n.*Return library book/,
  /Today \(1\)\n.*Submit ML assignment {2}today 23:59 {2}⏰ 20:00/, /Next reminder: Submit ML assignment {2}in 8 h/, /Drafts waiting for your yes \(1\)\n.*→ Sam: “Running 10 min late/,
  /New on WhatsApp \(1 chat\)\n\s+Study group \(14\)/, /Coming up\n.*Zomato interview/, /Tomorrow \(1\)\n\s+Dentist/, /2 messages from Pip waiting for WhatsApp/]) {
  assert.match(today, want);
}
assert.doesNotMatch(today, /All clear/);
assert.doesNotMatch(today, /deadline moved/, "Today names the chats; the messages themselves are on the Inbox tab");

// 3. Inbox: other people's new messages, newest first, from the index on this PC.
const sec = Math.floor(Date.now() / 1000);
const mia = { id: "mia@c.us", name: "Mia", isGroup: false };
const grp = { id: "g1@g.us", name: "Study group", isGroup: true };
[mia, grp].forEach(index.rememberChat);
index.add({ id: "a", body: "are we still on for saturday?", t: sec - 600, type: "chat" }, mia);
index.add({ id: "b", body: "deadline moved to friday!!", t: sec - 60, type: "chat", notifyName: "Priya" }, grp);
index.add({ id: "c", body: "my own message", t: sec - 30, type: "chat", fromMe: true }, mia);
const items = index.recentActivity(sec - 24 * 3600, 12);
const inbox = text(inboxLines(items, 90, "mia@c.us"));
assert.ok(inbox.indexOf("Study group") < inbox.indexOf("Mia"), "newest chat first");
assert.match(inbox, /Priya: deadline moved to friday!!/);
assert.match(inbox, /▶ Mia {2}1 new · \d\d:\d\d {3}↵ open/);
assert.doesNotMatch(inbox, /my own message/);
assert.match(text(inboxLines([], 90)), /Nothing new/);
assert.match(text(inboxLines([], 90, null, false)), /isn't connected/);

// 4. On the real screen: ⇧Tab to Today, the menu, Tab completion, ↑↓ + Enter on Tasks, /undo.
{
  const React = (await import("react")).default;
  const { render } = await import("ink-testing-library");
  const { App } = await import("../src/tui.js");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const app = render(React.createElement(App));
  await wait(300);
  const frame = () => app.lastFrame().replace(/\x1b\[[0-9;]*m/g, "");
  const type = async (s, ms = 120) => {
    app.stdin.write(s);
    await wait(ms);
  };
  // The screen redraws on its own clock (more at night: stars, the night cap), so wait for what should appear, up to
  // 3 s, instead of checking once after a fixed pause (2026-12-04: failed after midnight on a busy laptop).
  const see = async (re, msg) => {
    for (let t = 0; t < 30 && !re.test(frame()); t++) await wait(100);
    assert.match(frame(), re, msg);
  };
  await see(/ Today {2}Chat {2}Tasks/, "Today, then Chat (owner's choice, 2026-11-12: Inbox left the Tab row)");
  assert.doesNotMatch(frame(), / Inbox \d/);

  await type("\x1b[Z"); // Shift+Tab: Chat → Today
  await see(/Overdue \(1\)[\s\S]*Return library book[\s\S]*Drafts waiting for your yes/);
  await type("/inbox");
  await type("\r", 250); // /inbox opens them
  await see(/Study group[\s\S]*Mia/);
  await type("\x1b"); // Esc → Chat

  await type("/dr");
  await see(/⇥ \/drafts\s+messages waiting for your yes/, "the menu shows while typing a command");
  await type("\t");
  await see(/› \/drafts/, "Tab finishes the command (it doesn't switch tabs)");
  await type("\x15"); // Ctrl+U
  await type("/sen");
  await type("\t");
  await see(/› \/send /, "a command that takes something gets a space");
  await type("\x15");

  await type("/jbos");
  await type("\r", 250);
  await see(/Did you mean \/jobs\?/);
  await see(/› \/jobs/, "the fixed command is in the box");
  await type("\x15");

  // The mouse wheel scrolls; it never brings back what you typed (owner, 2026-11-13: "when i scroll wheel up i cant
  // scroll up to the chat instead it just picks the last thing i typed"). Clicks are ignored, nothing is typed.
  await type("\x1b"); // Esc → Chat, empty box
  await type("\x1b[<64;10;5M\x1b[<64;10;5M"); // wheel up ×2
  assert.doesNotMatch(frame(), /› \/jbos|› \/jobs|› \/sen/, "the box stays empty: the wheel isn't ↑ history");
  await type("\x1b[<0;3;4M\x1b[<0;3;4m"); // a click
  assert.doesNotMatch(frame(), /\[<0;3;4/, "a click types nothing");
  await type("\x1b[<65;10;5M"); // wheel down
  assert.doesNotMatch(frame(), /\[<6[45];/);

  await type("/tasks");
  await type("\r", 200);
  // A key pressed before the Tasks tab is on screen went to the Chat tab and was lost (flaky until 2026-12-04).
  await see(/\d+ open · \d+ done/);
  const first = taskOrder(store.loadTasks().tasks)[0];
  assert.equal(first.title, "Return library book", "overdue comes first");
  await type("\x1b[B"); // ↓ picks the first row
  await see(/▶ #\d+ Return library book.*↵ done/);
  await type("\x1b[B"); // ↓ again
  await see(/▶ #\d+ Submit ML assignment/);
  await type("\x1b[A"); // ↑ back
  await see(/▶ #\d+ Return library book/);
  await type("\r", 250); // Enter: done
  assert.ok(store.loadTasks().tasks.find((t) => t.title === "Return library book").done, "Enter finished the picked task");
  await see(/Done: #\d+ Return library book/);
  await see(/▶ #\d+ Submit ML assignment/, "the next task is picked");
  await type("/undo");
  await type("\r", 250);
  assert.ok(!store.loadTasks().tasks.find((t) => t.title === "Return library book").done, "/undo opened it again");

  // Drafts: Enter asks y/n first; "n" sends nothing.
  await type("\t", 300); // Tasks → Drafts
  await type("\x1b[B");
  await see(/▶ #1 → Sam.*↵ send \(asks y\/n\)/);
  await type("\r", 300);
  await see(/Press y or n · Send draft #1 to Sam\?/, "your y is still needed (the key hint first, so a long line can't hide it)");
  await type("n", 300);
  assert.equal(store.loadDrafts().drafts[0].status, "pending", "nothing was sent");
  // Nobody answers: the question gives up as a no, so Pip isn't stuck on it (it once sat there for 9 hours).
  await type("\r", 300);
  await see(/Press y or n/);
  await new Promise((r) => setTimeout(r, 2600));
  assert.doesNotMatch(frame(), /Press y or n/, "the question went away by itself");
  assert.equal(store.loadDrafts().drafts[0].status, "pending", "and nothing was sent");
  await type("y", 300);
  assert.equal(store.loadDrafts().drafts[0].status, "pending", "a late y does nothing");
  app.unmount();
}

console.log("All frontend tests passed.");
process.exit(0);
