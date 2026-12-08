// Claude Code "PreToolUse" hook for Pip's Google Calendar helper (see src/calendar.js). A safety file.
// Runs before EVERY Google Calendar tool call:
//  - Looking things up (get_/list_/search_/suggest_ tools) is allowed.
//  - create_event is allowed ONLY when Pip passed the event the owner said yes to (argv[2], base64 JSON) and the call
//    is exactly that event: same title, start, end, all-day and location, on the main calendar, with no guests,
//    no Meet link, no attachments, no repeats, not public. And only once per run (argv[3]: a marker file).
//  - Everything else (update, delete, respond to an invitation, …) is blocked.
// Exit code 2 = blocked (Claude Code shows the reason to the model).
import fs from "fs";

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
  if (!/Google_Calendar/i.test(tool)) return process.exit(0);
  const name = tool.split("__").pop().toLowerCase();
  if (/^(?:get|list|search|suggest)_/.test(name)) return process.exit(0);
  if (name !== "create_event") return block(`${name} isn't allowed: Pip only reads your calendar, and adds an event you said yes to`);
  const why = createProblem(input.tool_input || {}, process.argv[2], process.argv[3]);
  if (why) return block(why);
  try {
    fs.writeFileSync(process.argv[3], "created");
  } catch {
    return block("couldn't note the event as added");
  }
  return process.exit(0);
});

// Why this create_event call isn't the approved one, or null.
function createProblem(args, approvedB64, marker) {
  let ok;
  try {
    ok = JSON.parse(Buffer.from(String(approvedB64 || ""), "base64").toString("utf8"));
  } catch {
    ok = null;
  }
  if (!ok?.title || !ok.start || !ok.end) return "no event was approved, so nothing can be added";
  if (!marker || fs.existsSync(marker)) return "the approved event was already added once";
  const allowed = new Set(["summary", "startTime", "endTime", "allDay", "location", "calendarId", "useDefaultReminders", "eventType", "availability"]);
  const extra = Object.keys(args).filter((k) => !allowed.has(k) && args[k] != null && !(Array.isArray(args[k]) && !args[k].length) && args[k] !== false && args[k] !== "");
  if (extra.length) return `only the approved title, times and place may be set (not ${extra.join(", ")}): no guests, links, attachments or repeats`;
  if (args.calendarId && args.calendarId !== "primary") return "only the main calendar";
  if (args.eventType && !["DEFAULT", "EVENT_TYPE_UNSPECIFIED"].includes(args.eventType)) return "only an ordinary event";
  const same = (a, b) => String(a ?? "").trim() === String(b ?? "").trim();
  const time = (s) => String(s || "").replace(/(?:Z|[+-]\d{2}:?\d{2})$/, "").replace(/(T\d{2}:\d{2})$/, "$1:00");
  if (!same(args.summary, ok.title)) return `the title must be exactly "${ok.title}"`;
  if (time(args.startTime) !== time(ok.start)) return `the start must be exactly ${ok.start}`;
  if (time(args.endTime) !== time(ok.end)) return `the end must be exactly ${ok.end}`;
  if (Boolean(args.allDay) !== Boolean(ok.allDay)) return `allDay must be ${Boolean(ok.allDay)}`;
  if (!same(args.location, ok.location)) return ok.location ? `the location must be exactly "${ok.location}"` : "no location was approved";
  return null;
}

function block(reason) {
  process.stderr.write(`Blocked by Pip's calendar guard: ${reason}`);
  process.exit(2);
}
