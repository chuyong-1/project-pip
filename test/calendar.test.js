// Google Calendar (src/calendar.js, src/calendar-guard.mjs; owner's choice 2026-12-08). Offline: the guard runs as a
// real process; the Claude Code calls are a fake runner, so nothing reaches the real calendar.
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "child_process";
import { fileURLToPath } from "url";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-cal-"));
delete process.env.ANTHROPIC_API_KEY;
const cal = await import("../src/calendar.js");
const store = await import("../src/store.js");
const { actions } = await import("../src/actions.js");
const { answerWaiting } = await import("../src/answers.js");
const brain = await import("../src/brain.js");
const { voiceGate } = await import("../src/voice.js");
const { morningText } = await import("../src/morning.js");
const { calCommand } = await import("../src/calendar.js");
const { readIntent, WANTS_CHROME } = await import("../src/intent.js");
const { pickLanes } = await import("../src/skills.js");
const { safetyFiles } = await import("../src/dev.js");

const P = "mcp__claude_ai_Google_Calendar__";
const NAMES = ["list_events", "search_events", "get_event", "list_calendars", "suggest_time", "create_event", "update_event", "delete_event", "respond_to_event"].map((n) => P + n);

// 1. Which tools: look-ups only; create apart; the rest blocked.
const t = cal.splitTools(NAMES);
assert.deepEqual(t.readOnly.map((n) => n.replace(P, "")).sort(), ["get_event", "list_calendars", "list_events", "search_events", "suggest_time"]);
assert.deepEqual(t.create, [P + "create_event"]);
for (const bad of ["create_event", "update_event", "delete_event", "respond_to_event"]) assert.ok(t.blocked.includes(P + bad), `${bad} is blocked for look-ups`);

// 2. The guard, as Claude Code runs it (exit 2 = blocked).
const hook = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "calendar-guard.mjs");
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64");
const marker = path.join(os.tmpdir(), `pip-cal-test-${process.pid}.added`).replace(/\\/g, "/");
fs.rmSync(marker, { force: true });
const guard = (tool, input, approved = null, mk = marker) => spawnSync(process.execPath, [hook, approved ? b64(approved) : "-", mk], { input: JSON.stringify({ tool_name: P + tool, tool_input: input }), encoding: "utf8" });
const ok = { title: "OS quiz", start: "2030-01-11T10:00:00", end: "2030-01-11T11:00:00", allDay: false, location: null };
const exact = { summary: "OS quiz", startTime: "2030-01-11T10:00:00", endTime: "2030-01-11T11:00:00", allDay: false };
assert.equal(guard("list_events", { startTime: "2030-01-11T00:00:00" }).status, 0, "looking up is fine");
assert.equal(guard("get_event", { eventId: "x" }).status, 0);
for (const bad of ["update_event", "delete_event", "respond_to_event"]) {
  const r = guard(bad, { eventId: "x" }, ok);
  assert.equal(r.status, 2, `${bad} is never allowed`);
  assert.match(r.stderr, /calendar guard/);
}
assert.equal(guard("create_event", exact).status, 2, "no approved event: nothing can be added");
assert.equal(guard("create_event", { ...exact, summary: "Pay ₹500 to Dev" }, ok).status, 2, "a different title");
assert.equal(guard("create_event", { ...exact, startTime: "2030-01-11T09:00:00" }, ok).status, 2, "a different time");
assert.equal(guard("create_event", { ...exact, attendees: [{ email: "someone@example.com" }] }, ok).status, 2, "no guests: an invite would write to other people");
assert.equal(guard("create_event", { ...exact, addGoogleMeetUrl: true }, ok).status, 2, "no Meet link");
assert.equal(guard("create_event", { ...exact, recurrenceData: ["RRULE:FREQ=DAILY"] }, ok).status, 2, "no repeats");
assert.equal(guard("create_event", { ...exact, visibility: "public" }, ok).status, 2, "never public");
assert.equal(guard("create_event", { ...exact, calendarId: "team@group.calendar.google.com" }, ok).status, 2, "main calendar only");
assert.equal(guard("create_event", { ...exact, location: "LT-3" }, ok).status, 2, "no place that wasn't approved");
assert.ok(!fs.existsSync(marker), "nothing blocked counts as added");
assert.equal(guard("create_event", { ...exact, startTime: "2030-01-11T10:00", endTime: "2030-01-11T11:00:00Z", attendees: [] }, ok).status, 0, "exactly the approved event (seconds and Z aside, empty lists fine)");
assert.ok(fs.existsSync(marker));
assert.equal(guard("create_event", exact, ok).status, 2, "only once per run");
fs.rmSync(marker, { force: true });
assert.equal(spawnSync(process.execPath, [hook, b64(ok), marker], { input: "not json", encoding: "utf8" }).status, 2, "fails closed");
assert.equal(spawnSync(process.execPath, [hook, "-", "-"], { input: JSON.stringify({ tool_name: "Read", tool_input: {} }), encoding: "utf8" }).status, 0, "not a calendar tool: not its business");

// 3. The event from the plan, checked by code.
const now = new Date("2030-01-08T12:00:00"); // a Tuesday
assert.deepEqual(cal.normalizeEvent({ title: "OS quiz", start: "2030-01-11T10:00", end: null, all_day: false, location: null }, now), { title: "OS quiz", start: "2030-01-11T10:00", end: "2030-01-11T11:00", allDay: false, location: null }, "no end: an hour");
assert.deepEqual(cal.normalizeEvent({ title: "Study day", start: "2030-01-13", end: null, all_day: true, location: null }, now), { title: "Study day", start: "2030-01-13", end: "2030-01-14", allDay: true, location: null }, "all day: ends the day after");
assert.equal(cal.normalizeEvent({ title: "Trip", start: "2030-01-13", end: "2030-01-15", all_day: true }, now).end, "2030-01-16", "a few days: ends the day after the last");
assert.equal(cal.normalizeEvent({ title: "Gym", start: "2030-01-08T19:00", end: "2030-01-08T18:00" }, now).end, "2030-01-08T20:00", "an end before the start becomes an hour");
assert.ok(cal.normalizeEvent({ title: "Old", start: "2030-01-01T10:00" }, now).error, "the past is asked about");
assert.ok(cal.normalizeEvent({ title: "", start: "2030-01-11T10:00" }, now).error);
assert.ok(cal.normalizeEvent({ title: "OS quiz", start: "friday" }, now).error, "a time code can't read is asked about");
assert.equal(cal.whenText({ start: "2030-01-11T10:00", end: "2030-01-11T11:00", allDay: false }), "Fri 11 Jan, 10:00–11:00");
assert.equal(cal.whenText({ start: "2030-01-13", end: "2030-01-14", allDay: true }), "Sun 13 Jan (all day)");
assert.match(cal.addQuestion({ title: "OS quiz", start: "2030-01-11T10:00", end: "2030-01-11T11:00", allDay: false, location: "LT-3" }), /Add to your calendar\?[\s\S]*OS quiz[\s\S]*Fri 11 Jan, 10:00–11:00[\s\S]*LT-3[\s\S]*yes/);

// 4. The whole add: the plan → a yes/no → only a typed yes adds exactly that event.
const calls = [];
cal.__setRunner(async (prompt, o) => {
  calls.push({ prompt, ...o });
  if (o.allowed.length === 1 && o.allowed[0] === "ToolSearch") return { result: { result: "done" }, toolNames: NAMES };
  if (o.approved) {
    fs.writeFileSync(o.marker, "created"); // what the guard does when it lets the call through
    return { result: { structured_output: { added: true, problem: null } }, toolNames: [] };
  }
  if (o.schema) return { result: { structured_output: { events: [{ title: "OS lecture", start: "2030-01-08T09:30", end: "2030-01-08T10:30", allDay: false, location: "LT-3" }, { title: "Riya's birthday", start: "2030-01-08", end: null, allDay: true, location: null }] } }, toolNames: [] };
  return { result: { result: "You're free Thursday at 4." }, toolNames: [] };
});
const future = { title: "OS quiz", start: "2031-03-14T10:00", end: null, all_day: false, location: null };
const q = actions.calendarAdd(future);
assert.match(q, /Add to your calendar\?/);
assert.equal(store.getPending()?.type, "confirm_calendar");
assert.equal(calls.length, 0, "asking adds nothing");
assert.ok(voiceGate("yes", { confirmPending: store.isConfirm(store.getPending()) }).block, "a spoken yes never adds it");
const added = await answerWaiting("yes");
assert.match(added, /Added to your calendar: \*OS quiz\*, Fri 14 Mar, 10:00–11:00/);
const addCall = calls.find((c) => c.approved);
assert.deepEqual(addCall.approved, { title: "OS quiz", start: "2031-03-14T10:00:00", end: "2031-03-14T11:00:00", allDay: false, location: null }, "the guard gets exactly the event shown");
assert.deepEqual(addCall.allowed, ["ToolSearch", P + "create_event"], "only the add tool");
assert.ok(addCall.disallowed.includes(P + "delete_event") && addCall.disallowed.includes(P + "update_event"));
assert.ok(!fs.existsSync(addCall.marker), "the marker is cleaned up");
assert.equal(store.getPending(), null);
actions.calendarAdd(future);
calls.length = 0;
assert.match(await answerWaiting("no"), /didn't add/);
assert.equal(calls.length, 0, "no adds nothing");
assert.match(actions.calendarAdd({ title: "OS quiz", start: "" }), /^🤔/, "no time: asked, not guessed");

// 5. The plan: an event only when your own words are about the calendar, never from forwarded content.
const asked = [];
const fakeActions = { calendarAdd: (ev) => (asked.push(ev), "📅 asked"), calendar: async (qq) => `📅 answer to ${qq}` };
const plan = (extra) => ({ ...brain.limitForwarded({ message: "ok", add: [] }), add: [], ...extra });
await brain.applyPlan(plan({ calendar_add: future }), fakeActions, "add the OS quiz on friday 10am to my calendar");
assert.equal(asked.length, 1);
await brain.applyPlan(plan({ calendar_add: future }), fakeActions, "OS quiz friday 10am");
assert.equal(asked.length, 1, "no calendar words: the plan can't add an event");
await brain.applyPlan(plan({ calendar_add: future }), fakeActions, "add this to my calendar", { forwarded: true });
assert.equal(asked.length, 1, "forwarded: never");
assert.equal(brain.limitForwarded({ calendar_add: future, calendar_question: "x" }).calendar_add, null);
assert.match(await brain.applyPlan(plan({ calendar_question: "what's on tomorrow?" }), fakeActions, "what's on tomorrow?"), /answer to what's on tomorrow/);
// "make it 11 instead" while the yes/no waits: asked again with the change.
store.askPending({ type: "confirm_calendar", question: "Add?", prompt: "Add?", event: {} });
await brain.applyPlan(plan({ calendar_add: { ...future, start: "2031-03-14T11:00" } }), fakeActions, "make it 11 instead");
assert.equal(asked.length, 2);
store.setPending(null);

// 6. Lanes: calendar words load the calendar skill and no longer mean Chrome; "google calendar" still does.
for (const m of ["what's on my calendar tomorrow?", "am I free thursday at 4?", "add the OS quiz to my calendar"]) {
  assert.ok(pickLanes(m).includes("calendar"), m);
  assert.ok(!readIntent(m).chrome, `${m}: not Chrome`);
}
assert.ok(WANTS_CHROME.test("open google calendar in chrome"));
assert.deepEqual(brain.schemaFor(["calendar"]).required.filter((k) => k.startsWith("calendar")), ["calendar_question", "calendar_add"]);
assert.equal(brain.laneOfPending({ type: "confirm_calendar" }), "calendar");
assert.deepEqual(safetyFiles(["src/calendar.js", "src/calendar-guard.mjs"]), ["src/calendar.js", "src/calendar-guard.mjs"]);

// 7. The morning message: fetched in the background, then a section; the tick never waits.
const early = new Date("2030-01-08T08:00:00"); // the morning message's time
cal.__resetMorning();
const first = cal.todayForMorning(early);
assert.equal(first.ready, false, "the first call only starts the fetch");
await new Promise((r) => setTimeout(r, 20));
const second = cal.todayForMorning(early);
assert.equal(second.ready, true);
assert.match(second.text, /📅 \*Calendar\*\n• All day Riya's birthday\n• 09:30–10:30 OS lecture \(LT-3\)/, "all-day ones first");
const text = morningText({ now: early, calendar: second.text });
// Only what hasn't ended, and at most 10 lines (a busy day can hold 20 events).
const many = Array.from({ length: 19 }, (_, i) => ({ title: `Block ${i}`, start: `2030-01-08T${String(6 + i).padStart(2, "0")}:00`, end: `2030-01-08T${String(6 + i).padStart(2, "0")}:50`, allDay: false, location: null }));
const capped = cal.calendarText(many, { now: early });
assert.doesNotMatch(capped, /Block [01]\b/, "06:00 and 07:00 ended before 08:00");
assert.equal(capped.split("\n").filter((l) => l.startsWith("•")).length, 10);
assert.match(capped, /…and 7 more \(\*\/cal today\*\)/);
assert.equal(cal.calendarText(many.slice(0, 2), { now: early }), null, "all ended: nothing to say");
assert.ok(text.indexOf("📅 *Calendar*") > 0 && text.indexOf("📅 *Calendar*") < text.indexOf("Nothing on your list"), "right after the greeting");
assert.doesNotMatch(morningText({ now }), /Calendar/);
cal.__setRunner(async () => ({ result: { is_error: true, subtype: "error_max_budget_usd" }, toolNames: [] }));
cal.__resetMorning();
cal.todayForMorning(now);
await new Promise((r) => setTimeout(r, 20));
assert.match(cal.todayForMorning(now).text, /couldn't read your calendar/, "a failure says so, briefly");
process.env.PIP_CAL_MORNING = "0";
cal.__resetMorning();
assert.deepEqual(cal.todayForMorning(now), { ready: true, text: null }, "PIP_CAL_MORNING=0: not in the morning");
delete process.env.PIP_CAL_MORNING;
cal.__setRunner(null);
cal.__resetMorning();
assert.deepEqual(cal.todayForMorning(now), { ready: true, text: null }, "a temporary data folder (tests) never reads the real calendar");

// 8. /cal, and the Matrix never reaches the real calendar.
cal.__setRunner(async (prompt, o) => (o.schema ? { result: { structured_output: { events: [{ title: "Gym", start: "2030-01-09T18:00", end: "2030-01-09T19:00", allDay: false, location: null }] } } } : { result: { result: "Yes, you're free." } }));
const shown = await calCommand("/cal", now);
assert.match(shown, /Tomorrow\*\n• 18:00–19:00 Gym/);
assert.match(await calCommand("/cal am I free thu at 4", now), /free/);
assert.equal(await calCommand("/calc 2+2", now), null);
process.env.PIP_CALENDAR = "0";
assert.match(await calCommand("/cal", now), /off/);
delete process.env.PIP_CALENDAR;
cal.__setRunner(null);
process.env.ASSISTANT_MATRIX_CHILD = "1";
await assert.rejects(cal.events("2030-01-08"), /not in the Matrix/);
delete process.env.ASSISTANT_MATRIX_CHILD;

console.log("calendar tests passed");
