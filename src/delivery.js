// Proof a message went (plan step 6, 2026-11-10). After a draft you approved is sent, Pip watches WhatsApp's own
// delivery ticks (only reading them: nothing is marked read and nothing else is sent to anyone) and tells you in your
// self-chat: "✓✓ delivered 14:02", or, after 2 minutes without it, that it hasn't reached their phone yet.
// WhatsApp's ticks: 0 = still on your phone, 1 = WhatsApp has it (✓), 2 = on their phone (✓✓), 3 = read, -1 = error.
import * as store from "./store.js";

const opts = { tell: async () => {}, now: () => Date.now(), waitMs: 4000, warnAfterMs: 2 * 60_000, watchForMs: 6 * 3600_000 };
const watching = new Map(); // message id → { draftId, toName, at, ack, warned, inline, timers, resolve }

export function initDelivery(o = {}) {
  Object.assign(opts, o);
}

const clock = (ms) => store.formatLocal(new Date(ms)).slice(11);

function stop(id) {
  const w = watching.get(id);
  if (!w) return;
  w.timers.forEach(clearTimeout);
  watching.delete(id);
  w.resolve(false); // never leave the "Sent" reply waiting (no effect if it already has its answer)
}

// Starts watching one sent message. Resolves within waitMs: true if it reached their phone by then (so the
// "Sent" reply can say so at once), false if not (you're told later, when it arrives or after 2 minutes).
export function watchDelivery(id, { draftId, toName, ack = 0 }) {
  if (!id) return Promise.resolve(false);
  return new Promise((resolve) => {
    const w = { draftId, toName, at: opts.now(), ack, warned: false, inline: true, timers: [], resolve };
    watching.set(id, w);
    w.timers.push(setTimeout(() => {
      w.inline = false;
      resolve(false);
    }, opts.waitMs));
    w.timers.push(setTimeout(() => warn(id), opts.warnAfterMs));
    w.timers.push(setTimeout(() => stop(id), opts.watchForMs)); // after that, stop watching quietly
    if (ack >= 2) onAck(id, ack);
  });
}

// WhatsApp says a message's tick changed (the client's "message_ack" event).
export function onAck(id, ack) {
  const w = watching.get(id);
  if (!w || (ack !== -1 && ack <= w.ack)) return;
  w.ack = ack;
  if (ack >= 2) {
    const when = opts.now();
    store.markDelivered(w.draftId, store.formatLocal(new Date(when)));
    const inline = w.inline;
    if (inline) w.resolve(true); // said in the "Sent" reply itself
    stop(id);
    if (inline) return;
    opts.tell(`✓✓ Delivered to *${w.toName}* at ${clock(when)} (draft #${w.draftId}).`);
  } else if (ack === -1) {
    stop(id);
    opts.tell(`⚠️ WhatsApp couldn't deliver draft #${w.draftId} to *${w.toName}*. Open WhatsApp on your phone to check it.`);
  }
}

function warn(id) {
  const w = watching.get(id);
  if (!w || w.warned) return;
  w.warned = true;
  const why = w.ack >= 1
    ? "WhatsApp has it (✓), but their phone may be off or offline. It will arrive when they're back, and I'll tell you."
    : "it hasn't left your phone yet. Check that your phone has internet; I'll tell you when it goes.";
  opts.tell(`⏳ Draft #${w.draftId} to *${w.toName}* hasn't reached their phone after ${Math.round(opts.warnAfterMs / 60_000)} minutes: ${why}`);
}

export const watchedCount = () => watching.size;
