// What a typed line means in Pip's terminal, how keys edit the box, and the plain pieces of the screen
// (src/tui-input.js, src/views/layout.js). Offline, no screen. Run: node test/tui-input.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pip-tui-input-"));
const { routeCommand, editKey, nextTab, scrollTo } = await import("../src/tui-input.js");
const layout = await import("../src/views/layout.js");

// ---- routeCommand ----
const kind = (t, view) => routeCommand(t, view).kind;
assert.equal(kind("   "), "empty");
assert.equal(kind("/quit"), "quit");
assert.equal(kind("/EXIT"), "quit");
for (const t of ["/new", "new chat", "clear the screen", "start fresh"]) assert.equal(kind(t), "fresh", t);
assert.equal(kind("/pet"), "pet");
assert.deepEqual(routeCommand("/scene night"), { kind: "scene", text: "/scene night", scene: "night", ok: true });
assert.equal(routeCommand("/scene").scene, "auto");
assert.equal(routeCommand("/scene purple").ok, false, "an unknown scene is reported, not saved");
assert.equal(routeCommand("/copy 2").arg, "2");
assert.equal(routeCommand("/tasks").view, "tasks");
assert.equal(routeCommand("/log").view, "log");
assert.deepEqual([kind("/know"), routeCommand("/know Sam").focus], ["know", "Sam"]);
assert.equal(kind("/know learned"), "engine", "/know learned is the engine's list, not the Graph tab");
assert.equal(routeCommand("Ling", "graph").kind, "graph-focus", "on the Graph tab a name explores it");
assert.equal(routeCommand("#study", "graph").kind, "engine", "a #topic is never a graph name");
assert.equal(routeCommand("? lease pdf").query, "lease pdf");
assert.equal(routeCommand("/search lease").query, "lease");
assert.equal(routeCommand("lease", "search").query, "lease", "on the Search tab plain words search");
assert.equal(routeCommand("/file resume").query, "resume");
assert.equal(routeCommand("/get 3").n, 3);

// Plain words go to the core and show the chat; quick commands only flash a note; laptop commands show the chat.
assert.deepEqual(routeCommand("remind me to call mom"), { kind: "engine", text: "remind me to call mom", command: false, showChat: true });
assert.deepEqual([routeCommand("/done 3").command, routeCommand("/done 3").showChat], [true, false]);
assert.equal(routeCommand("/screenshot").showChat, true);
assert.equal(routeCommand("/usage").showChat, true);
assert.equal(routeCommand("/haiku").showChat, true);

// On the Dev tab /clean and /clear mean the Dev tab (owner's request, 2026-11-12); elsewhere the chat.
assert.equal(routeCommand("/clean", "dev").text, "/clear dev");
assert.equal(routeCommand("/clear", "chat").text, "/clear");

// A typo: the closest real command, with what came after it, goes back into the box.
const typo = routeCommand("/jbos now");
assert.equal(typo.kind, "unknown");
assert.equal(typo.typo, "/jobs");
assert.equal(typo.fixed, "/jobs now");
assert.equal(routeCommand("/zzzzzzzz").typo, null);

// ---- editKey ----
const k = (over = {}) => ({ ...over });
const e = (text, pos = [...text].length) => ({ text, pos });
assert.deepEqual(editKey("i", k(), e("h")), [e("hi"), true]);
assert.deepEqual(editKey("x", k(), e("ac", 1)), [e("axc", 2), true], "types at the cursor");
assert.deepEqual(editKey("a\r\nb", k(), e("")), [e("a b"), true], "a pasted line break becomes a space");
assert.equal(editKey("\x07", k(), e("")), null, "control characters alone do nothing");
assert.deepEqual(editKey("", k({ leftArrow: true }), e("ab")), [e("ab", 1), false]);
assert.deepEqual(editKey("", k({ leftArrow: true }), e("ab", 0)), [e("ab", 0), false]);
assert.deepEqual(editKey("", k({ rightArrow: true }), e("ab")), [e("ab", 2), false]);
assert.deepEqual(editKey("a", k({ ctrl: true }), e("abc")), [e("abc", 0), false]);
assert.deepEqual(editKey("e", k({ ctrl: true }), e("abc", 0)), [e("abc", 3), false]);
assert.deepEqual(editKey("u", k({ ctrl: true }), e("abc")), [e("", 0), false]);
assert.deepEqual(editKey("w", k({ ctrl: true }), e("tell sam  ")), [e("tell ", 5), false], "Ctrl+W deletes a word and the spaces after it");
assert.deepEqual(editKey("", k({ backspace: true }), e("ab")), [e("a"), false]);
assert.deepEqual(editKey("", k({ backspace: true }), e("ab", 0)), [e("ab", 0), false]);
assert.deepEqual(editKey("", k({ backspace: true }), e("a😀b", 2)), [e("ab", 1), false], "an emoji is one character");
assert.equal(editKey("x", k({ ctrl: true }), e("ab")), null);
assert.equal(editKey("x", k({ meta: true }), e("ab")), null);

// ---- tabs and scrolling ----
const V = layout.VIEWS;
assert.equal(nextTab("chat", V), "tasks");
assert.equal(nextTab("dev", V), "today", "Tab wraps round");
assert.equal(nextTab("today", V, true), "dev", "Shift+Tab goes back");
assert.equal(nextTab("apps", V), "chat", "from a view opened by command, Tab goes to Chat");
assert.equal(scrollTo(0, { up: true, step: 8, view: "chat", max: 20 }), 8, "PgUp in Chat goes back in time");
assert.equal(scrollTo(16, { up: true, step: 8, view: "chat", max: 20 }), 20, "and stops at the top");
assert.equal(scrollTo(3, { up: false, step: 8, view: "chat", max: 20 }), 0);
assert.equal(scrollTo(0, { up: false, step: 8, view: "tasks", max: 20 }), 8, "PgDn on Tasks goes on down");

// ---- the screen's plain pieces ----
const lines = Array.from({ length: 30 }, (_, i) => ({ text: String(i), sel: i === 25 }));
const bottom = layout.visibleLines(lines, { view: "chat", height: 10, scroll: 0, follow: false });
assert.deepEqual([bottom.visible[0].text, bottom.visible.at(-1).text, bottom.maxScroll], ["20", "29", 20], "Chat shows the newest lines");
const top = layout.visibleLines(lines, { view: "tasks", height: 10, scroll: 0, follow: false });
assert.equal(top.visible[0].text, "0", "other tabs start at the top");
const follow = layout.visibleLines(lines, { view: "tasks", height: 10, scroll: 0, follow: true });
assert.ok(follow.visible.some((l) => l.sel), "the picked row is kept in sight");
assert.equal(layout.visibleLines(lines, { view: "tasks", height: 10, scroll: 99, follow: false }).shown, 20, "scrolling stops at the end");

const data = { tasks: [{ done: false }, { done: true }], drafts: [{ status: "pending" }, { status: "sent" }], apps: [{ status: "applied" }, { status: "offer" }], inbox: [1, 2, 3], dev: { items: [{ state: "ready to ship" }, { state: "shipped" }] } };
assert.deepEqual(layout.badges(data), { tasks: 1, drafts: 1, apps: 1, inbox: 3, dev: 1 });

const P = { bubble: null, mode: "idle", play: 0 };
assert.equal(layout.bubbleText(P, { whatsapp: "qr" }), "Scan the QR code to link WhatsApp!");
assert.equal(layout.bubbleText({ ...P, bubble: "hi" }, { whatsapp: "qr" }), "hi", "what Pip is saying comes first");
assert.equal(layout.bubbleText(P, { whatsapp: "ready" }), null);
assert.match(layout.placeholderFor("drafts", false), /asks y\/n/, "the Drafts tab says Enter still asks");
assert.match(layout.placeholderFor("chat", true), /Haiku/);
assert.match(layout.placeholderFor("chat", false, 0), /^Tell Pip what you need/);
assert.equal(layout.waitingRow(null), null);
assert.deepEqual(layout.hudRows({ rows: 20, cols: 120, topic: null }), [], "a short window drops the bots row");

console.log("tui-input.test.js passed");
process.exit(0);
