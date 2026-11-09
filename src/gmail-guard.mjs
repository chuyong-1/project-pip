// Claude Code "PreToolUse" hook for Pip's Gmail reader (see src/gmail.js).
// Runs before EVERY Gmail tool call and blocks it unless it stays inside Primary + Updates.
//  - Searches/lists must include in:inbox and category:primary and/or category:updates,
//    and must not mention any other category, folder or label (social, promotions, forums, spam, sent, …).
//  - Reading one message/thread/attachment by id is allowed (those ids come from the allowed searches).
// Exit code 2 = blocked (Claude Code shows the reason to the model).
let raw = "";
process.stdin.on("data", (d) => (raw += d));
process.stdin.on("end", () => {
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    return block("could not read the tool call");
  }
  const tool = String(input.tool_name || "");
  if (!/Gmail/i.test(tool)) return process.exit(0);
  const name = tool.split("__").pop().toLowerCase();

  // Reading a single item by id: allowed.
  if (/^get_/.test(name)) return process.exit(0);

  // Everything else (search/list) must carry a query limited to Primary + Updates.
  const strings = [];
  (function collect(v) {
    if (typeof v === "string") strings.push(v);
    else if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === "object") Object.values(v).forEach(collect);
  })(input.tool_input || {});
  const q = strings.join(" ").toLowerCase();

  const okCategory = /category:(primary|updates)\b/.test(q);
  const inInbox = /\bin:inbox\b/.test(q);
  const other = /category:(social|promotions|forums|personal|reservations|purchases)\b|\bin:(spam|trash|sent|drafts|anywhere|chats)\b|\blabel:|\bis:(sent|draft)\b/.test(q);
  if (inInbox && okCategory && !other) return process.exit(0);
  return block(`Only Primary and Updates are allowed. Use a query like: in:inbox (category:primary OR category:updates) … (got: "${q.slice(0, 120)}")`);
});

function block(reason) {
  process.stderr.write(`Blocked by Pip's Gmail guard: ${reason}`);
  process.exit(2);
}
