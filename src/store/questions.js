// The question Pip is waiting on ("Send draft #3?", "Which Sam?"), and the ones waiting their turn behind it.
import { parseLocal, formatLocal } from "./json.js";
import { loadState, saveState } from "./state.js";

// An open question Pip asked (e.g. "which Sam?"), so your next message can answer it.
// One question is asked at a time; others asked in the same answer wait their turn in `then` (askPending).
// Questions run out: a yes/no after 10 minutes (a late "yes" must not trigger anything), "which one?" after 30.
export const CONFIRM_MAX_AGE = 10 * 60_000;
export const OPEN_MAX_AGE = 30 * 60_000;
export const isConfirm = (p) => String(p?.type || "").startsWith("confirm_");

export function getPending(now = Date.now()) {
  const state = loadState();
  const p = state.pending;
  if (!p) return null;
  const age = now - (parseLocal(p.at)?.getTime() ?? 0);
  if (age > (isConfirm(p) ? CONFIRM_MAX_AGE : OPEN_MAX_AGE)) {
    state.pending = null; // too old: dropped together with anything waiting behind it
    saveState(state);
    return null;
  }
  return p;
}

export function setPending(pending) {
  const state = loadState();
  state.pending = pending ? { ...pending, at: formatLocal(new Date()) } : null;
  saveState(state);
}

// Asks a question without overwriting one already waiting (before 2026-11-10, a second "Send draft?" in the same
// answer replaced the first, so only the last draft could be approved). Yes/no questions go before "which one?"
// questions; otherwise first asked, first answered. `replace`: a question of that type already waiting is updated in
// its place (several laptop actions share one yes). Returns true if this question is the one being asked now.
export function askPending(p, { replace = null } = {}) {
  const cur = getPending();
  if (!cur) {
    setPending(p);
    return true;
  }
  const { then = [], ...first } = cur;
  const list = [first, ...then];
  const at = replace ? list.findIndex((q) => q.type === replace) : -1;
  if (at >= 0) list[at] = { ...p, at: list[at].at };
  else if (isConfirm(p)) list.splice(list.filter(isConfirm).length, 0, p);
  else list.push(p);
  const [head, ...rest] = list;
  const state = loadState();
  // The question being asked keeps its own clock; one that just moved to the front starts a fresh one.
  state.pending = { ...head, at: head.at || formatLocal(new Date()), then: rest.map(({ at: _at, ...q }) => q) };
  saveState(state);
  return head === p || (at === 0 && replace === p.type);
}

// The waiting question of this type (the one being asked, or one waiting its turn).
export function pendingOfType(type) {
  const cur = getPending();
  if (!cur) return null;
  return [cur, ...(cur.then || [])].find((q) => q.type === type) || null;
}

// The current question was answered: the next one waiting (if any) is asked now. Returns it, or null.
export function nextPending() {
  const state = loadState();
  const [next, ...rest] = state.pending?.then || [];
  state.pending = next ? { ...next, then: rest, at: formatLocal(new Date()) } : null;
  saveState(state);
  return state.pending;
}
