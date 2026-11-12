// /watch: a screenshot to your chat every N minutes (src/watch.js). Offline, with a fake clock and timers.
// Run: node test/watch.test.js
import assert from "assert";
import { parseWatch, watchCommand, startWatch, stopWatch, resumeWatch, isWatching, __setWatchDeps } from "../src/watch.js";

// 1. Reading what you asked.
assert.deepEqual(parseWatch("/watch"), { every: null, forMin: null });
assert.deepEqual(parseWatch("/watch 10m"), { every: 10, forMin: null });
assert.deepEqual(parseWatch("/watch 15"), { every: 15, forMin: null });
assert.deepEqual(parseWatch("/watch every 20 min for 2h"), { every: 20, forMin: 120 });
assert.deepEqual(parseWatch("/watch 1h for 6 hours"), { every: 60, forMin: 360 });
assert.deepEqual(parseWatch("send me a screenshot every 30 minutes for 3 hours"), { every: 30, forMin: 180 });
assert.deepEqual(parseWatch("watch my screen every 15 min"), { every: 15, forMin: null });
assert.deepEqual(parseWatch("Take screenshots every 10 mins please"), { every: 10, forMin: null });
for (const t of ["/watch off", "/unwatch", "stop watching", "stop the screenshots", "Stop watching my laptop."]) assert.deepEqual(parseWatch(t), { off: true }, t);
for (const t of ["take a screenshot", "watch the match with me", "/watch banana", "send me a screenshot of the report", "/watched"]) assert.equal(parseWatch(t), null, t);

// 2. Running it: the first screenshot now, then one each interval, until the end time; then you're told.
let now = Date.UTC(2026, 10, 12, 10, 0);
let timer = null;
const shots = [];
const told = [];
let saved = "untouched";
let ready = true;
__setWatchDeps({
  now: () => now,
  setInterval: (fn, ms) => (timer = { fn, ms }),
  clearInterval: () => (timer = null),
  shoot: async (caption) => shots.push(caption),
  tell: async (t) => told.push(t),
  ready: () => ready,
  save: (w) => (saved = w),
});
const advance = (min) => {
  now += min * 60_000;
  timer?.fn();
};
let r = watchCommand("/watch every 20 min for 1h");
assert.match(r, /every \*20 min\* until/);
assert.equal(timer.ms, 20 * 60_000);
assert.equal(shots.length, 1, "the first one straight away");
assert.match(shots[0], /^Screenshot \d\d:\d\d · watching every 20 min, 1 hour left · \/watch off to stop$/);
assert.deepEqual(saved, { every: 20, endsAt: now + 60 * 60_000 }, "saved, so a restart carries on");
advance(20);
ready = false;
advance(20); // WhatsApp away: skipped, not queued
ready = true;
assert.equal(shots.length, 2);
assert.match(watchCommand("/watch"), /every \*20 min\*.*\(2 sent so far\)/, "/watch while on: how it's going");
advance(20); // the end time: stops and tells you
assert.equal(isWatching(), false);
assert.equal(timer, null);
assert.match(told.at(-1), /Stopped watching the laptop \(2 screenshots sent\)\. That was the time you asked for/);
assert.equal(saved, null);

// 3. Limits: every 5–180 min, at most 12 hours; /watch on its own is every 30 min for 4 hours.
r = startWatch({ every: 1, forMin: 2000 });
assert.equal(timer.ms, 5 * 60_000);
assert.match(r, /until \*\d\d:\d\d\*.*\n\(Limits: every 5–180 min, for at most 12 hours\.\)/s);
assert.equal(saved.endsAt, now + 12 * 60 * 60_000);
assert.match(watchCommand("/watch off"), /Stopped watching the laptop \(1 screenshot sent\)\.$/);
assert.match(watchCommand("/watch off"), /I'm not watching the laptop/);
watchCommand("/watch");
assert.equal(timer.ms, 30 * 60_000);
assert.equal(saved.endsAt, now + 4 * 60 * 60_000);
stopWatch();

// 4. After a restart: carries on (no extra screenshot straight away); an old one that already ended is dropped.
shots.length = 0;
assert.equal(resumeWatch({ every: 15, endsAt: now + 90 * 60_000 }), true);
assert.equal(shots.length, 0);
assert.equal(timer.ms, 15 * 60_000);
assert.equal(resumeWatch({ every: 15, endsAt: now + 90 * 60_000 }), false, "already watching");
stopWatch();
saved = "untouched";
assert.equal(resumeWatch({ every: 15, endsAt: now - 1 }), false);
assert.equal(saved, null, "an ended one is cleared");
assert.equal(resumeWatch(null), false);

console.log("All watch tests passed.");
