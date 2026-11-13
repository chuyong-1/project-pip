// Gmail stays read-only and inside Primary + Updates (CLAUDE.md 2c), checked offline: the tool filter (src/gmail.js
// splitTools, moved here from the live test/mail.test.js) and the search hook (src/gmail-guard.mjs) as a real process.
// Run: node test/gmail-filter.test.js
import assert from "assert";
import { spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-gmailfilter-"));
const gmail = await import("../src/gmail.js");

// 1. Only tools that look things up.
const P = "mcp__claude_ai_Gmail__";
const names = ["search_threads", "get_thread", "get_message", "list_messages", "create_draft", "send_message", "forward", "create_filter", "create_label", "delete_label", "apply_sensitive_message_label", "modify_labels", "trash_message", "list_drafts", "get_attachment"].map((n) => P + n);
const t = gmail.splitTools(names);
for (const bad of ["create_draft", "send_message", "forward", "create_filter", "create_label", "delete_label", "trash_message", "modify_labels", "apply_sensitive_message_label", "list_drafts"]) {
  assert.ok(!t.readOnly.includes(P + bad), `${bad} must be blocked`);
  assert.ok(t.blocked.includes(P + bad));
}
for (const ok of ["search_threads", "get_thread", "get_message", "list_messages"]) assert.ok(t.readOnly.includes(P + ok), `${ok} should be allowed`);

// 2. Every search stays inside Primary + Updates (exit code 2 = blocked).
const hook = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "gmail-guard.mjs");
const run = (input) => spawnSync(process.execPath, [hook], { input: typeof input === "string" ? input : JSON.stringify(input), encoding: "utf8" }).status;
const search = (query) => ({ tool_name: `${P}search_threads`, tool_input: { query } });
assert.equal(run(search("in:inbox (category:primary OR category:updates) from:rahul")), 0);
assert.equal(run(search("in:inbox category:updates internship")), 0);
for (const q of ["from:rahul", "in:inbox from:rahul", "in:inbox category:primary category:social", "in:inbox category:primary in:sent", "in:inbox category:primary label:work", "in:inbox category:primary is:draft", "in:anywhere category:primary"]) {
  assert.equal(run(search(q)), 2, `blocked: ${q}`);
}
assert.equal(run({ tool_name: `${P}get_thread`, tool_input: { id: "abc" } }), 0, "reading one thread by id");
assert.equal(run({ tool_name: "Read", tool_input: { file_path: "x" } }), 0, "not a Gmail tool: not its business");
assert.equal(run("not json"), 2, "fails closed");

console.log("All Gmail filter tests passed.");
