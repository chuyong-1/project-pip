// Gmail, read-only and only when you ask.
import * as store from "./store.js";
import * as gmail from "./gmail.js";
import { privateBlock } from "./private.js";
import { ctx, status, changed, log } from "./ctx.js";

// ---- Gmail (read-only, ON DEMAND): Pip only looks when you ask. No background checks. ----

export function mailState() {
  const m = store.loadState().mail || {};
  return { lastCheck: Number(m.lastCheck) || 0, seen: Array.isArray(m.seen) ? m.seen : [] };
}

export function saveMail(patch) {
  const state = store.loadState();
  state.mail = { ...(state.mail || {}), ...patch };
  store.saveState(state);
}

// "/mail" or "anything new in my email?": important emails since you last asked (or the last 24 hours).
export async function mailCheck() {
  if (ctx.mailBusy) return "📧 Already checking your email…";
  ctx.mailBusy = true;
  const cfg = mailState();
  const now = Math.floor(Date.now() / 1000);
  const since = cfg.lastCheck || now - 24 * 3600;
  try {
    const emails = await gmail.checkNew(since);
    const fresh = emails.filter((e) => e.id && !cfg.seen.includes(e.id));
    saveMail({ lastCheck: now, seen: [...cfg.seen, ...fresh.map((e) => e.id)].slice(-400) });
    status.mail = `checked ${new Date().toTimeString().slice(0, 5)}`;
    const important = fresh.filter((e) => e.important);
    const others = fresh.length - important.length;
    const when = cfg.lastCheck ? "since you last asked" : "in the last 24 hours";
    if (!important.length) return `📧 No important new emails ${when}${others ? ` (${others} less important)` : ""}.`;
    // Email contents are shown to you but never kept in Claude's copy of the conversation.
    return privateBlock(`a list of ${important.length} new email(s)`, `📧 *New ${when}*\n${important
      .map((e) => `• *${e.from}*: ${e.subject}\n  ${e.summary}${e.action ? `\n  👉 ${e.action}` : ""}`)
      .join("\n")}${others ? `\n_(+${others} less important)_` : ""}`);
  } catch (e) {
    status.mail = gmail.state.needsAuth ? "needs sign-in" : `error: ${e.message}`;
    log("Mail check failed:", e?.message || e);
    return gmail.state.needsAuth ? gmail.SIGN_IN_HELP : `⚠️ Couldn't check Gmail: ${e.message}`;
  } finally {
    ctx.mailBusy = false;
    changed();
  }
}
