// Out of Claude usage in a chat (src/chat-limit.js): when it's back, what still works, and the "it's back" message
// that lists what you asked without running it. Offline, fake clock. Run: node test/chat-limit.test.js
import assert from "assert";
import { limitEndsAt, limitReply, __setLimitDeps, __outage } from "../src/chat-limit.js";

const now = new Date(2026, 10, 12, 14, 0).getTime();
let timer = null;
const told = [];
__setLimitDeps({ now: () => now, setTimeout: (fn, ms) => (timer = { fn, ms }), clearTimeout: () => (timer = null), tell: async (t) => told.push(t) });

// 1. When it's back, from Claude's own words.
assert.equal(new Date(limitEndsAt("You've hit your limit · resets 4:30pm", now)).getHours(), 16);
assert.equal(limitEndsAt("try again in 20 minutes", now), now + 20 * 60_000);
assert.equal(limitEndsAt("Claude AI usage limit reached|1794470400", now), 1794470400 * 1000);
assert.equal(new Date(limitEndsAt("resets 9am", now)).getDate(), 13, "a time already past is tomorrow");
assert.equal(limitEndsAt("usage limit", now), 0, "it doesn't say");

// 2. The reply: when, and what still works; the questions are kept; one "it's back" message is scheduled.
let r = limitReply("You've hit your limit · resets 4:30pm", "hey open google and search for amazon");
assert.match(r, /usage limit, so I can't answer that right now\. It should be back at about \*16:30\*; I'll message you then\./);
assert.match(r, /Still working without Claude: \*screenshot\*.*\/watch.*Laptop jobs \(\*\/run …\*\) carry on with Codex\./s);
assert.equal(timer.ms, 2.5 * 3_600_000 + 60_000);
r = limitReply("usage limit", "what's on today?"); // a second one, no time given: the known time stays
assert.match(r, /about \*16:30\*/);
limitReply("usage limit", "what's on today?"); // asked twice: listed once
assert.deepEqual(__outage().asked, ["hey open google and search for amazon", "what's on today?"]);
timer.fn();
assert.equal(told.length, 1);
assert.match(told[0], /^✅ Claude's usage should be back now\. While it was out you asked:\n• hey open google and search for amazon\n• what's on today\?\nSend any of them again when you're ready \(I didn't run them by myself\)\.$/);
assert.equal(__outage().until, 0);

// 3. No time at all: says so, nothing scheduled. Forwarded content isn't kept (null).
timer = null;
r = limitReply("usage limit", null);
assert.match(r, /Claude didn't say when it's back\./);
assert.equal(timer, null);
assert.deepEqual(__outage().asked, []);

console.log("All chat-limit tests passed.");
