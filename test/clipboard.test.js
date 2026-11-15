// /copy on Pip's screen (src/clipboard.js). The clipboard itself is faked; nothing real is copied.
// Run: node test/clipboard.test.js
import assert from "assert";
import { EventEmitter } from "events";

const C = await import("../src/clipboard.js");

const history = [
  { you: "remind me at 6", reply: "⏰ *Reminder set* for 6 pm.", ts: 1000 },
  { you: "what's 2+2", assistant: "It's _4_.", ts: 3000 },
];
const local = [{ you: "/jobs", reply: "No jobs running.", ts: 2000 }];
const tl = C.chatTimeline(history, local);
assert.deepEqual(tl.map((e) => e.you), ["remind me at 6", "/jobs", "what's 2+2"], "oldest first, commands included");

// 1. /copy: the newest reply, with WhatsApp's *bold* / _italic_ marks taken out.
assert.deepEqual(C.pickCopy("", tl), { text: "It's 4.", what: "Pip's last reply" });
assert.equal(C.pickCopy("2", tl).text, "No jobs running.");
assert.equal(C.pickCopy("3", tl).text, "⏰ Reminder set for 6 pm.");
assert.match(C.pickCopy("4", tl).error, /only 3 replies/);

// 2. /copy me and /copy all.
assert.equal(C.pickCopy("me", tl).text, "what's 2+2");
const all = C.pickCopy("all", tl);
assert.match(all.text, /You \(\d\d:\d\d\): remind me at 6\nPip: ⏰ Reminder set for 6 pm\./);
assert.match(all.what, /3 messages/);

// 3. Nonsense and an empty chat get a clear answer, never a crash.
assert.match(C.pickCopy("banana", tl).error, /Try \/copy/);
assert.match(C.pickCopy("", []).error, /hasn't replied/);
assert.match(C.pickCopy("all", []).error, /empty/);

// 4. The text goes to PowerShell on stdin (never on the command line), as UTF-8, emoji intact.
const fake = (code) => {
  const calls = [];
  const run = (cmd, args) => {
    const child = new EventEmitter();
    let got = "";
    child.stdin = { end: (s) => ((got = s), setImmediate(() => child.emit("close", code))) };
    calls.push({ cmd, args, get text() { return got; } });
    return child;
  };
  return { run, calls };
};
const ok = fake(0);
assert.equal(await C.toClipboard("hi 📋 नमस्ते", { run: ok.run }), true);
assert.equal(ok.calls[0].cmd, "powershell.exe");
assert.equal(ok.calls[0].text, "hi 📋 नमस्ते");
assert.ok(!ok.calls[0].args.join(" ").includes("नमस्ते"), "the text is not on the command line");
assert.equal(await C.toClipboard("x", { run: fake(1).run }), false, "a failed clipboard is reported");
assert.equal(await C.toClipboard("x", { run: () => { throw new Error("no powershell"); } }), false);

console.log("clipboard: all checks passed");
