// /watch: a screenshot of the laptop to your chat every few minutes, for a while (owner's request, 2026-11-12:
// "improve the usage and control from whatsapp"; real use on 2026-11-11: 14 screenshots asked for by hand, about every
// 30 minutes from 16:30 to 21:00, to keep an eye on the laptop while away).
//   /watch                  every 30 min for 4 hours (the first one now)
//   /watch 10m · /watch 15 · /watch every 20 min for 2h · "send me a screenshot every 30 minutes for 3 hours"
//   /watch off · /unwatch · "stop watching" · "stop the screenshots"
// A screenshot is one of the safe laptop actions (CLAUDE.md 2b): it only reads the screen, goes only to your
// self-chat, and is deleted from disk right after. Limits: every 5 to 180 minutes, for at most 12 hours. It's saved
// (state.watch), so a restart of Pip carries on with it (resumeWatch) until its end time.
const MIN_EVERY = 5;
const MAX_EVERY = 180;
const MAX_FOR = 12 * 60;

let watch = null; // { every, endsAt, sent, timer, started }
let deps = {
  shoot: async () => "",
  tell: async () => {},
  ready: () => true,
  now: () => Date.now(),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (t) => clearInterval(t),
  save: () => {}, // (watch or null) → kept in Pip's state
};
export const __setWatchDeps = (d) => (deps = { ...deps, ...d }); // tests and core.js
export const isWatching = () => Boolean(watch);

const hhmm = (ms) => new Date(ms).toTimeString().slice(0, 5);
const minutesText = (m) => (m % 60 === 0 ? `${m / 60} hour${m === 60 ? "" : "s"}` : m > 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`);

// "10m" / "15" / "1h" / "90 min" / "2 hours" → minutes, or null.
function toMinutes(s) {
  const m = String(s || "").match(/^(\d{1,3})\s*(m|min|mins|minutes?|h|hr|hrs|hours?)?$/i);
  if (!m) return null;
  return Number(m[1]) * (/^h/i.test(m[2] || "") ? 60 : 1);
}

// What a message asks of /watch, or null when it's not about it. → { off: true } | { every, forMin }
export function parseWatch(text) {
  const t = String(text || "").trim().replace(/[.!?]+$/, "");
  if (/^(?:\/watch\s+(?:off|stop|end)|\/unwatch|stop\s+(?:the\s+)?(?:watching|watch|screenshots)(?:\s+(?:my\s+)?(?:screen|laptop))?)$/i.test(t)) return { off: true };
  if (/^\/watch(?:\s+(?:status|\?))?$/i.test(t)) return { every: null, forMin: null };
  let m = t.match(/^\/watch\s+(?:every\s+)?(\d{1,3}\s*[a-z]*)(?:\s+for\s+(\d{1,3}\s*[a-z]*))?$/i);
  if (!m) {
    m = t.match(/^(?:(?:pls|please)\s+)?(?:watch\s+(?:my\s+)?(?:screen|laptop)|(?:send|take)\s+(?:me\s+)?(?:a\s+)?(?:screenshot|screen ?shot|ss)s?)\s+every\s+(\d{1,3}\s*[a-z]*)(?:\s+for\s+(?:the\s+next\s+)?(\d{1,3}\s*[a-z]*))?(?:\s+(?:please|pls))?$/i);
  }
  if (!m) return null;
  const every = toMinutes(m[1]);
  const forMin = m[2] ? toMinutes(m[2]) : null;
  if (every === null || (m[2] && forMin === null)) return null;
  return { every, forMin };
}

function tick() {
  if (!watch) return;
  if (deps.now() >= watch.endsAt) return void stopWatch("done");
  if (!deps.ready()) return; // WhatsApp away: skip this one, try at the next
  watch.sent++;
  const left = Math.max(0, Math.round((watch.endsAt - deps.now()) / 60_000));
  deps.shoot(`Screenshot ${hhmm(deps.now())} · watching every ${minutesText(watch.every)}, ${minutesText(left)} left · /watch off to stop`).catch((e) => console.log("/watch screenshot failed:", e?.message || e));
}

export function startWatch({ every, forMin } = {}) {
  const e = Math.min(MAX_EVERY, Math.max(MIN_EVERY, every || 30));
  const f = Math.min(MAX_FOR, Math.max(e, forMin || 4 * 60));
  if (watch) deps.clearInterval(watch.timer);
  watch = { every: e, endsAt: deps.now() + f * 60_000, sent: 0, started: deps.now(), timer: deps.setInterval(tick, e * 60_000) };
  deps.save({ every: e, endsAt: watch.endsAt });
  tick(); // the first one now
  const capped = (every && every !== e) || (forMin && forMin !== f) ? `\n(Limits: every ${MIN_EVERY}–${MAX_EVERY} min, for at most ${MAX_FOR / 60} hours.)` : "";
  return `👀 Watching the laptop: a screenshot every *${minutesText(e)}* until *${hhmm(watch.endsAt)}* (the first one now). */watch off* stops it.${capped}`;
}

export function stopWatch(why = "you") {
  if (!watch) return "👀 I'm not watching the laptop. */watch* starts it (a screenshot every 30 min for 4 hours).";
  deps.clearInterval(watch.timer);
  const sent = watch.sent;
  watch = null;
  deps.save(null);
  const text = `👀 Stopped watching the laptop (${sent} screenshot${sent === 1 ? "" : "s"} sent).${why === "done" ? " That was the time you asked for. */watch* starts it again." : ""}`;
  if (why === "done") deps.tell(text).catch((e) => console.log("Couldn't say /watch ended:", e?.message || e));
  return text;
}

export function describeWatch() {
  if (!watch) return stopWatch();
  return `👀 Watching the laptop: every *${minutesText(watch.every)}* until *${hhmm(watch.endsAt)}* (${watch.sent} sent so far). */watch off* stops it.`;
}

// After a restart: carries on with a saved watch until its end time (no screenshot straight away). → true if resumed
export function resumeWatch(saved) {
  if (watch || !saved?.every || !(saved.endsAt > deps.now() + 60_000)) {
    if (saved && !watch) deps.save(null);
    return false;
  }
  watch = { every: saved.every, endsAt: saved.endsAt, sent: 0, started: deps.now(), timer: deps.setInterval(tick, saved.every * 60_000) };
  return true;
}

// The command handler: null when the message isn't about /watch.
export function watchCommand(text) {
  const w = parseWatch(text);
  if (!w) return null;
  if (w.off) return stopWatch();
  if (w.every === null) return watch ? describeWatch() : startWatch({});
  return startWatch(w);
}
