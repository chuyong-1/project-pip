// Private blocks: results that contain other people's words (chat messages, emails, document text) are shown to the
// owner in full, but the copy of the conversation that goes to Claude later only says what they were, e.g.
// "[8 messages from Ling — shown to the user, not included here]". (CLAUDE.md rule 3, and the context lanes.)
const P_START = "";
const P_MID = "";
const P_END = "";
export const privateBlock = (summary, text) => `${P_START}${summary}${P_MID}${text}${P_END}`;
const PRIVATE_RE = new RegExp(`${P_START}([^${P_MID}]*)${P_MID}([\\s\\S]*?)${P_END}`, "g");
export const forDisplay = (s) => String(s ?? "").replace(PRIVATE_RE, "$2");
// Lines that quote a chat message ("[07/11 17:32] Ling: …") in an older reply: dropped from Claude's copy too.
const QUOTED_MSG = /^\s*(?:•\s*)?\[(?:\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}) \d{2}:\d{2}\][^\n]*$/gm;
export const stripQuoted = (s) => String(s ?? "").replace(QUOTED_MSG, "[a chat message shown to the user]");
export const forAi = (s) => String(s ?? "").replace(PRIVATE_RE, "[$1 — shown to the user, not included here]");

