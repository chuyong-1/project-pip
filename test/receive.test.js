// Files you send to your self-chat: retried, none dropped, failures named to you. Offline, made-up messages.
// Run: node test/receive.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-receive-"));
const { downloadSent, sentLabel, failureReporter, addAttachment, promoteWaiting } = await import("../src/files.js");

const msg = (over = {}) => ({ id: { _serialized: "m1" }, type: "image", timestamp: 1762886640, _data: {}, downloadMedia: async () => ({ data: "QQ==", mimetype: "image/jpeg" }), ...over });

// 1. A download that throws "r: r" twice works on the third try.
let calls = 0;
const flaky = msg({ downloadMedia: async () => { if (++calls < 3) throw new Error("r: r"); return { data: "QQ==", mimetype: "image/jpeg" }; } });
const got = await downloadSent(flaky, { tries: 4, waitMs: 1, download: async () => { throw new Error("nope"); } });
assert.equal(got.data, "QQ==");
assert.equal(calls, 3);

// 2. The library failing every time falls back to Pip's own download.
const fallback = await downloadSent(msg({ downloadMedia: async () => { throw new Error("r: r"); } }), { tries: 2, waitMs: 1, download: async () => ({ data: "Qg==", mimetype: "image/png" }) });
assert.equal(fallback.data, "Qg==");

// 3. Every try failing throws the last error, after exactly `tries` tries.
let n = 0;
await assert.rejects(downloadSent(msg({ downloadMedia: async () => { n++; throw new Error("r: r"); } }), { tries: 3, waitMs: 1, download: async () => { throw new Error("gone"); } }), /gone/);
assert.equal(n, 3);

// 4. Labels name the file, or its kind and the time.
assert.equal(sentLabel(msg({ _data: { filename: "a.pdf" } })), "*a.pdf*");
assert.match(sentLabel(msg()), /^the photo you sent at \d\d:\d\d$/);

// 5. Many failures together come as ONE message naming each file.
const told = [];
const report = failureReporter((t) => told.push(t), 20);
for (const l of ["the photo 1", "the photo 2", "the photo 3"]) report(l);
await new Promise((r) => setTimeout(r, 60));
assert.equal(told.length, 1);
assert.ok(/3 files/.test(told[0]) && /photo 1/.test(told[0]) && /photo 3/.test(told[0]) && /send them again/i.test(told[0]));
report("*a.pdf*");
await new Promise((r) => setTimeout(r, 60));
assert.equal(told.length, 2);
assert.match(told[1], /\*a\.pdf\*.*send it again/i);

// 6. Files sent together all wait; saving one brings up the next.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-receive-files-"));
const file = (name) => { const p = path.join(dir, name); fs.writeFileSync(p, "x"); return { path: p, name, at: Date.now() }; };
const state = {};
for (const f of ["1.jpg", "2.jpg", "3.jpg"]) addAttachment(state, file(f));
assert.equal(state.attachment.name, "3.jpg");
assert.equal(state.moreAttachments.length, 2);
delete state.attachment;
promoteWaiting(state);
assert.equal(state.attachment.name, "2.jpg");
delete state.attachment;
promoteWaiting(state);
assert.equal(state.attachment.name, "1.jpg");
assert.equal(state.moreAttachments, undefined);
delete state.attachment;
promoteWaiting(state);
assert.equal(state.attachment, undefined);

console.log("receive tests passed");
