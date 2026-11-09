// Gmail watcher checks. Run: node test/mail.test.js (one tiny Haiku call)
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-mail-"));
delete process.env.ANTHROPIC_API_KEY;
const gmail = await import("../src/gmail.js");
const core = await import("../src/core.js");

// Read-only filter
const P = "mcp__claude_ai_Gmail__";
const names = ["search_threads", "get_thread", "get_message", "list_messages", "create_draft", "send_message", "forward", "create_filter", "create_label", "delete_label", "apply_sensitive_message_label", "modify_labels", "trash_message", "list_drafts", "get_attachment"].map((n) => P + n);
const t = gmail.splitTools(names);
console.log("allowed:", t.readOnly.map((n) => n.replace(P, "")).join(", "));
for (const bad of ["create_draft", "send_message", "forward", "create_filter", "delete_label", "trash_message", "modify_labels", "apply_sensitive_message_label", "list_drafts"]) {
  assert.ok(!t.readOnly.includes(P + bad), `${bad} must be blocked`);
}
for (const ok of ["search_threads", "get_thread", "get_message", "list_messages"]) assert.ok(t.readOnly.includes(P + ok), `${ok} should be allowed`);

// Routing (answers "no" to any laptop confirmation, so nothing runs)
const asked = [];
const no = async (item) => (asked.push(item.title), false);
console.log("\n> any emails from Rahul today?\n" + (await core.ask("any emails from Rahul today?", { confirmSend: no })).split("\n").slice(0, 3).join("\n"));
await core.ask("create a text file on my desktop called shopping with eggs and milk in it", { confirmSend: no });
await core.ask("can you clean up my downloads folder, delete the installers older than a month", { confirmSend: no });
console.log("\nLaptop confirmations you'd be asked:\n - " + asked.join("\n - "));
assert.equal(asked.length, 2, "both laptop instructions should become jobs");
console.log("\nAll mail/laptop routing checks passed.");
process.exit(0);
