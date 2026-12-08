// Your answers to Pip's questions, read by code (never by the AI), so only your own typed words can approve
// anything: yes/no to a send, a laptop action, deadlines or application updates; "2" / "Sam Lee" to "which one?";
// and "send it", "send #N", "discard #N" for drafts. One question is asked at a time; once you answer it, the next one
// waiting its turn is asked (store.askPending). A question too old has already been dropped by store.getPending, so
// a late "yes" never triggers anything.
import * as store from "./store.js";
import * as index from "./messages.js";
import { changed } from "./ctx.js";
import { actions, sendDraftNow } from "./actions.js";
import { runLaptop, projectAction } from "./laptop-control.js";
import { choose, rememberPick, savedNote, getPick, extOf, SAME_FOLDER } from "./picks.js";
import { saveFile } from "./files.js";
import { parseDeadlinesAnswer, addDeadlines } from "./deadlines.js";
import { applyUpdate } from "./apps.js";
import { doClear } from "./clear.js";
import * as cal from "./calendar.js";

// Plain yes words, alone or up to three together ("yeah sure", "ok go ahead", "haan kar do"). Real miss, 2026-11-13:
// "Yea" to "Open os in VS Code?" wasn't a yes, so the folder never opened and the next "run the file" guessed wrong.
const YES_WORD = "(?:y|yes+|yea+h*|ya+|yah|yep|yup|ok+|okay|k|sure|alright|confirm|go|go ahead|do it|please|pls|haa+n?|han|ji|kar do|chalo|theek hai|thik hai|👍|✅)";
export const YES = new RegExp(`^(?:${YES_WORD}[\\s,.!]*){1,3}$`, "u");
export const YES_SEND = new RegExp(`^(?:(?:${YES_WORD}|send|send it|yes send it)[\\s,.!]*){1,3}$`, "u");
export const NO = /^(?:n|no+|nope|nah|nahi|nahin|cancel|stop|don'?t|no thanks|mat karo)[\s.!]*$/;
export const NO_SEND = /^(?:n|no+|nope|nah|nahi|nahin|cancel|stop|don'?t|dont send|no thanks|mat bhejo)[\s.!]*$/;
// "send it", "yes send", "ok send the message"…
const SEND_IT = /^(?:(?:ok(?:ay)?|yes|yeah|yep|sure|go ahead|alright)[\s,.!]*)*(?:(?:pls|please)\s+)?(?:send|sent)(?:\s+(?:it|this|that|now|the\s+(?:draft|message|msg|text)))*(?:\s+(?:pls|please|now))*[\s.!]*$/;

// Adds the question that moved up after an answer, if it's still the one being asked.
const withPromoted = (text, promoted) => (promoted && store.getPending()?.question === promoted.question ? `${text}\n\n${promoted.prompt || promoted.question}` : text);
const thenNext = (text) => withPromoted(text, store.nextPending());

// Your answer to a "which one?" question Pip asked (current question only), matched by code: "2", "the second one",
// "Sam Lee". Finishes what you asked and keeps your pick for next time. Null when it isn't an answer to it.
export async function answerPick(text, { confirmSend } = {}) {
  const q = store.getPending();
  const p = q?.pick;
  if (!p || store.isConfirm(q)) return null;
  const i = choose(text, p.options.map((o) => o.name));
  if (i < 0) return null;
  const chosen = p.options[i];
  const promoted = store.nextPending();
  rememberPick(p.kind, p.query, p.kind === "chat" ? { id: chosen.id, name: chosen.name } : { name: chosen.name, cwd: chosen.cwd });
  const saved = savedNote(p.query, chosen.name);
  let out;
  if (p.kind === "chat") {
    const chat = index.knownChats().find((c) => c.id === chosen.id) || { id: chosen.id, name: chosen.name };
    out = p.then?.do === "draft" ? await actions.draftTo(chat, p.then.text, saved, { send: Boolean(p.then.send) }) : await actions.readChatOf(chat, p.then?.count, saved);
  } else {
    out = `${await projectAction({ ...p.then, query: chosen.name, cwd: chosen.cwd }, { confirmSend })}\n${saved}`;
  }
  return promoted && store.getPending()?.question === promoted.question ? `${out}\n\n${promoted.prompt || promoted.question}` : out;
}

// Your yes/no (or "yes 1 3") to the question Pip is waiting on. Null when the message isn't an answer to it.
export async function answerWaiting(text, { confirmSend } = {}) {
  const lower = text.trim().toLowerCase();
  const waiting = store.getPending();
  if (waiting?.type === "confirm_laptop") {
    if (YES.test(lower)) {
      const promoted = store.nextPending(); // before running, so a question a job asks waits behind it
      const items = waiting.items || [waiting];
      const results = [];
      for (const i of items) results.push(await runLaptop(i.action, i.target, { planner: i.planner, builder: i.builder, chrome: i.chrome, screen: i.screen, project: i.project, screenshot: i.screenshot, study: i.study, updateEvery: i.updateEvery, dev: i.dev, team: i.team }));
      return withPromoted(results.join("\n\n"), promoted);
    }
    if (NO.test(lower)) return thenNext("Okay, I didn't do that.");
  }
  if (waiting?.type === "confirm_apps") {
    const picks = parseDeadlinesAnswer(text, waiting.items.length);
    if (picks && !picks.length) return thenNext("Okay, I left your applications as they were.");
    if (picks) {
      const promoted = store.nextPending();
      const lines = picks.map((i) => waiting.items[i]).map((p) => applyUpdate(p.id, p.status, p.when)).filter(Boolean);
      changed();
      return withPromoted(lines.join("\n"), promoted);
    }
  }
  if (waiting?.type === "confirm_deadlines") {
    const picks = parseDeadlinesAnswer(text, waiting.items.length);
    if (picks && !picks.length) return thenNext("Okay, I didn't add them.");
    if (picks) {
      const promoted = store.nextPending();
      const added = addDeadlines(picks.map((i) => waiting.items[i]));
      changed();
      return withPromoted(`✅ Added ${added.length} task${added.length === 1 ? "" : "s"}:\n${added.map((t) => store.describeTask(t)).join("\n")}\n*/week* shows what's coming up.`, promoted);
    }
  }
  // "📅 Add to your calendar?": only your typed yes adds exactly the event shown (src/calendar.js; a spoken yes never
  // reaches here, voiceGate in src/voice.js).
  if (waiting?.type === "confirm_calendar") {
    if (YES.test(lower)) {
      const promoted = store.nextPending();
      let out;
      try {
        out = await cal.addEvent(waiting.event);
      } catch (e) {
        out = cal.errorText(e);
      }
      return withPromoted(out, promoted);
    }
    if (NO.test(lower)) return thenNext("Okay, I didn't add it to your calendar.");
  }
  if (waiting?.type === "confirm_clear") {
    if (YES.test(lower)) {
      const promoted = store.nextPending();
      return withPromoted(doClear(waiting.keys || []), promoted);
    }
    if (NO.test(lower)) return thenNext("Okay, I kept everything.");
  }
  if (waiting?.type === "confirm_send") {
    if (YES_SEND.test(lower)) {
      const promoted = store.nextPending(); // before sending, so the next question is up even if this send fails
      return withPromoted((await sendDraftNow(waiting.draftId, { shown: waiting.text ?? null })).text, promoted);
    }
    if (NO_SEND.test(lower)) return thenNext(`Okay, draft #${waiting.draftId} was not sent.`);
  }
  return null;
}

// "send it" / "send #N" / "discard #N", typed by you. Null when it isn't one of these.
// voice: a spoken "send it" doesn't send (speech can be misheard, rule 2b-3): it has to be typed.
export async function draftCommand(text, { voice = false } = {}) {
  const lower = text.trim().toLowerCase();
  let m;
  if (voice && (SEND_IT.test(lower) || /^\/?send\s+(?:draft\s+)?#?\d+$/.test(lower))) {
    return "🎙️ I heard you say send, but sending a message to someone has to be *typed*, since voice can be misheard. Type *send it* (or *send #N*).";
  }
  if (SEND_IT.test(lower)) {
    const pending = store.loadDrafts().drafts.filter((d) => d.status === "pending");
    if (!pending.length) return "There's no draft waiting to be sent.";
    if (pending.length > 1) {
      return `Which one? ${pending.map((d) => `*send #${d.id}* (to ${d.toName}: “${d.text.slice(0, 40)}${d.text.length > 40 ? "…" : ""}”)`).join(" or ")}`;
    }
    // "send it" typed by you is your yes (owner's choice on 2026-11-30: "Send without asking"): no second question.
    return (await sendDraftNow(pending[0].id)).text;
  }
  if ((m = lower.match(/^\/?send\s+(?:draft\s+)?#?(\d+)$/))) return (await sendDraftNow(Number(m[1]))).text;
  if ((m = lower.match(/^\/?discard\s+(?:draft\s+)?#?(\d+)$/))) {
    const ok = store.finishDraft(Number(m[1]), "discarded");
    changed();
    return ok ? `🗑️ Discarded draft #${m[1]}.` : `⚠️ No draft #${m[1]}.`;
  }
  // "clear drafts" / "discard all (the) drafts" / "discard all" (mistake #2, 2026-11-13: Pip answered "I can't"):
  // every draft still waiting for your yes is discarded. Nothing is sent; your messages and chats are untouched.
  // The slash form "/clear drafts" keeps its old meaning (sweep finished drafts only, src/clear.js).
  if (/^(?:discard|clear|delete|remove|throw away)\s+(?:all\s+)?(?:the\s+|my\s+)?drafts?$|^discard\s+all$/.test(lower)) {
    const pending = store.loadDrafts().drafts.filter((d) => d.status === "pending");
    for (const d of pending) store.finishDraft(d.id, "discarded");
    changed();
    return pending.length
      ? `🗑️ Discarded ${pending.length === 1 ? "the waiting draft" : `all ${pending.length} waiting drafts`} (${pending.map((d) => `#${d.id} to ${d.toName}`).join(", ")}). Nothing was sent.`
      : "There are no drafts waiting — nothing to discard.";
  }
  return null;
}

// "same" to "Where should I save it?": the file you just sent goes where your last file of that kind went (saving
// only adds a file). Null when there's no such file or no earlier folder for its kind.
export function sameFolder(text) {
  if (!SAME_FOLDER.test(text.trim().toLowerCase())) return null;
  const att = store.loadState().attachment;
  const where = att && getPick("folder", extOf(att.name));
  return where ? saveFile("ATTACHED", where.folder) : null;
}
