// What a message wants, worked out by code from the owner's own words, never by the AI (2026-12-03: these lists
// lived in src/brain.js, src/danger.js and the skill triggers, and disagreed: "check my instagram" counted as needing
// Chrome but didn't load the laptop skill). Pure apart from reading the skill files: no AI, no network, no state.
// A safety file (src/dev.js): it decides when a job gets Chrome or the screen, and when Sonnet reads a message.
//
// readIntent(text, hints) is the whole picture for one message; the lists below are also used on their own.
import { pickLanes, LANES } from "./skills.js";
import { wantsSendNow, needsYes } from "./danger.js";
import { chromeMode } from "./chrome-ext.js";
import { setting } from "./settings.js";

// A laptop job gets your Chrome only when your own message is about something online (owner's request, 2026-11-09).
// "my calendar" alone is the calendar helper (src/calendar.js, 2026-12-08), not Chrome; "google calendar" still is.
export const WANTS_CHROME = /\b(?:chrome|browser|gmail|e-?mails?|inbox|online|on the (?:web|internet)|internet|google (?:docs?|sheets?|drive|calendar|forms?)|drive|log ?in|sign ?in|my account|linkedin|youtube|instagram|twitter|reddit|amazon|flipkart|swiggy|zomato|google|googl(?:e|ing)|search (?:the )?(?:web|online)|look (?:it |this |that |him |her |them )?up|website (?:called|named)|book(?:ing)?|urls?|(?:go|went) (?:on|to) (?:the )?(?:web|site)|(?:go to|open|visit|check|on|in) (?:the )?(?:claude(?![\s.-]*code)|chatgpt|github|notion|canva|leetcode|outlook|figma|coursera|udemy|netflix|discord|slack|perplexity)(?:\.(?:ai|com))?|claude(?![\s.-]*code)(?:'s|\s+app)?\s+(?:chats?|conversations?|history|threads?|projects?)|(?:chats?|conversations?|history|threads?)\s+(?:on|in|with|from)\s+(?:the\s+)?claude(?![\s.-]*code))\b|\b[a-z0-9-]+\.(?:com|ai|in|org|io|net|dev|app|co|edu|gov|me)\b/i;
// Real miss, 2026-11-13: "go to claude and go the scheduled what do you see there" had none of the web words, so job
// #13 ran without Chrome and couldn't reach claude.ai. Web addresses, "website/url" and "go to/open <known site>" count.

// Screen control for a job (owner's choice on 2026-11-13: "the desktop claude, give codex the access to it", then
// "Full control, when I ask"): only when YOUR message names a desktop app or the screen, decided by code like Chrome.
// Never for anything about WhatsApp, payments or banking (those stay out of reach whatever the words).
export const WANTS_SCREEN = /\b(?:(?:claude|chatgpt|codex|spotify|discord|slack|notion|teams|zoom|obs|steam|vlc|figma|word|excel|powerpoint|outlook|file explorer|settings|calculator|notepad|paint|photos)\s+(?:desktop\s+)?app|desktop\s+(?:claude|app|version)|claude\s+desktop|the\s+app\s+on\s+my\s+(?:laptop|pc|computer)|(?:on|from)\s+my\s+screen|use\s+(?:my\s+)?(?:mouse|screen|keyboard)|screen\s+control|control\s+(?:my\s+)?(?:screen|laptop|pc))\b/i;
const SCREEN_NEVER = /\b(?:whats\s?app|wa\s+web|bank(?:ing)?|upi|paytm|phonepe|gpay|google\s+pay|card\s+details|payment|pay\s+(?:for|the|my)|checkout|password\s+manager|bitwarden|1password)\b/i;
export const wantsScreen = (text) => WANTS_SCREEN.test(String(text || "")) && !SCREEN_NEVER.test(String(text || ""));
// "on cmd type claude", "open powershell and type npm test": typing into a terminal window. A job can never do that
// (terminals are in NEVER_APPS, src/seals.js: typing there could run any command), so Pip says so straight away
// instead of starting a job that is bound to fail (real miss, 2026-12-04: job #30 promised "I'll type claude" and
// failed 25 s later). Only ever stops a job, never starts or widens one.
const TERMINAL = String.raw`(?:cmd|command\s*prompt|power\s*shell|(?:windows\s+)?terminal|console|git\s*bash|bash|shell)`;
const TYPE_WORD = String.raw`(?:type|typing|typed|enter|write|paste|put|press|hit)`;
const TYPE_IN_TERMINAL = new RegExp(String.raw`\b${TYPE_WORD}\b[^.!?\n]{0,60}?\b(?:in|into|on|inside)\s+(?:the\s+|my\s+|a\s+|that\s+|this\s+)?(?:open\s+|existing\s+)?${TERMINAL}\b|\b(?:in|into|on|inside)\s+(?:the\s+|my\s+|a\s+|that\s+|this\s+)?(?:open\s+|existing\s+)?${TERMINAL}\b[^.!?\n]{0,40}?\b${TYPE_WORD}\b|\b(?:open|start|launch)\s+(?:a\s+|the\s+|my\s+)?(?:new\s+)?${TERMINAL}\b[^.!?\n]{0,30}?\band\s+${TYPE_WORD}\b|\b${TERMINAL}\s+(?:window\s+)?and\s+${TYPE_WORD}\b`, "i");
export const wantsTerminalTyping = (text) => TYPE_IN_TERMINAL.test(String(text || ""));
// The job text Claude writes gets a wider check, because it words its way around the owner's (real misses,
// 2026-12-04: "open cmd and press claude" became "open a new Command Prompt window that runs the Claude CLI", and
// "and type yes after it shows up" became "focus that window and type 'yes' … SendKeys"). Sealed jobs can neither
// type into nor open a visible window, so these would only fail. Only ever stops a job.
const JOB_KEYS = /\b(?:send\s*keys|appactivate|keystrokes?|keybd_event|sendinput)\b/i;
const JOB_TERMINAL_RUNS = new RegExp(String.raw`\b${TERMINAL}(?:\.exe)?\s+(?:window\s+)?(?:that|which)\s+(?:runs?|starts?|launch(?:es)?|opens?)\b|\bcmd(?:\.exe)?\s+\/k\b`, "i");
const JOB_FOCUS_TYPE = new RegExp(String.raw`\b(?:focus|switch\s+to|activate|bring\s+up)\b[^.!?\n]{0,40}\bwindow\b[^!?\n]{0,60}?\b${TYPE_WORD}\b`, "i");
// screen: the owner's words gave the job screen control for an app they named, where focusing and typing is the point.
export const jobTypesInTerminal = (target, { screen = false } = {}) => {
  const t = String(target || "");
  return wantsTerminalTyping(t) || JOB_KEYS.test(t) || JOB_TERMINAL_RUNS.test(t) || (!screen && JOB_FOCUS_TYPE.test(t));
};
export const TERMINAL_TYPING_REPLY = "⌨️ I can't type into a terminal window (cmd, PowerShell, Terminal): that's one of your safety rules, because typing there could run any command. I can open one for you (*open cmd*); then type in it yourself. Or tell me the end result you want and I'll do it as a sealed job (or */dev …* / *continue <project>* for Claude Code work).";

// Which apps YOUR words named ("the claude desktop app", "desktop claude", "spotify app"): Pip lets computer use into
// only these (screenAppDecision in src/laptop.js). Empty = you asked for the screen without naming an app.
const APP_WORDS = "claude|chatgpt|spotify|discord|slack|notion|teams|zoom|obs|steam|vlc|figma|word|excel|powerpoint|outlook|file explorer|calculator|notepad|paint|photos";
export function screenApps(text) {
  const t = String(text || "").toLowerCase();
  const found = [
    ...[...t.matchAll(new RegExp(`\\b(${APP_WORDS})\\s+(?:desktop\\s+)?app\\b`, "g"))].map((m) => m[1]),
    ...[...t.matchAll(new RegExp(`\\bdesktop\\s+(${APP_WORDS})\\b|\\b(${APP_WORDS})\\s+desktop\\b`, "g"))].map((m) => m[1] || m[2]),
  ];
  return [...new Set(found.map((a) => (a === "file explorer" ? "explorer" : a)))];
}

// "Think harder" (owner's choice, 2026-11-12: "Think harder when asked"): "/smart …", "/think …", or "think hard /
// carefully / deeply / it through" in your own message → that one message is answered by Claude Sonnet instead of
// Haiku. Decided by code from your words, never by the AI, and never for forwarded content (CLAUDE.md rule 3).
const THINK_CMD = /^\/(?:smart|think)\b[\s:,-]*/i;
const THINK_WORDS = /\bthink (?:hard(?:er)?|carefully|deeply|properly|it through)\b/i;
export function thinkHarder(text) {
  const t = String(text || "");
  if (THINK_CMD.test(t)) return { on: true, text: t.replace(THINK_CMD, "").trim() };
  return { on: THINK_WORDS.test(t), text: t };
}
export const SMART_MODEL = "sonnet";

// Auto think-harder (owner's choice on 2026-11-12, answering "Which smarter-Pip upgrades should I build?": "Auto
// think-harder"). Also decided by code, never by the AI, never for forwarded content: Sonnet answers when
//  - you just corrected Pip or tried again after an answer that failed (retry: from likelyMistake in src/learning.js),
//  - you ask for a decision or a plan ("should I…", "help me decide", "which is better", "compare", "plan my week"),
//  - the message is long (40+ words).
// At most AUTO_SMART_PER_DAY a day (Sonnet uses more of your plan); "/smart auto off" turns it off, "on" back on.
export const AUTO_SMART_PER_DAY = 15;
const DECIDE = /\b(?:should i|shall i|help me (?:decide|choose|pick|plan|figure out)|which (?:one )?(?:is|would be|will be) better|which (?:one )?should i|pros and cons|compare|plan (?:my|out|a|the)\b|make (?:me )?a plan|strategy for|step[- ]by[- ]step|explain (?:why|how)|how should i|what would you do)\b/i;
export function autoThink(text, { retry = null } = {}) {
  const t = String(text || "").trim();
  if (!t || t.startsWith("/")) return null;
  if (retry) return retry === "you corrected it" ? "you corrected me" : "my last answer didn't work";
  if (DECIDE.test(t)) return "it's a decision or a plan";
  if (t.split(/\s+/).length >= 40) return "it's a long one";
  return null;
}
// A message that may act (Sonnet for actions, 2026-11-30): the laptop or projects skill was picked for it, or it's
// about WhatsApp and your words ask to send someone a message.
// A short reply with no doing-word ("haha nice", "ok thanks") keeps the last area for context but isn't an action:
// it stays on Haiku. "open it", "do it", "try again" are actions.
export const ACTION_LANES = ["laptop", "projects"];
const DOING = /\b(?:open|close|run|start|stop|make|build|create|fix|add|remove|play|pause|go|check|find|send|show|read|carry|continue|do|redo|try|use|launch|install|delete|move|turn|set|change|write|update|look|search|take|get|give|copy|save|download|upload|edit|rename|test|debug|deploy|push|mute|unmute|lock|restart|shut|sleep|kholo|chalao|banao|dikhao|bhejo|karo)\b/i;
export function actionMessage(lanes, text) {
  if (!setting("PIP_ACTION_SONNET")) return false;
  const t = String(text || "").trim();
  if (t.split(/\s+/).length <= 3 && !DOING.test(t)) return false;
  return (lanes || []).some((l) => ACTION_LANES.includes(l)) || ((lanes || []).includes("whatsapp") && wantsSendNow(t));
}

// Which skills a message needs: the skill triggers (src/skills.js), plus the laptop skill whenever the message needs
// Chrome or the screen (those are laptop jobs, and the laptop skill is where Claude learns how to start one).
export function lanesFor(text, hints = {}) {
  const lanes = pickLanes(text, hints);
  if (!lanes.includes("laptop") && (WANTS_CHROME.test(String(text || "")) || wantsScreen(text))) return LANES.filter((l) => l === "laptop" || lanes.includes(l));
  return lanes;
}

// Everything code decides about one message from the owner's own words. forwarded: other people's words, which can
// never act, send or get Chrome / the screen (rule 2), so all of those are off.
export function readIntent(text, hints = {}, { forwarded = false } = {}) {
  const t = String(text || "");
  const think = thinkHarder(t);
  const lanes = lanesFor(think.text || t, hints);
  if (forwarded) return { lanes, action: false, sendNow: false, chrome: false, screen: false, think: false, autoThink: null, danger: null };
  const chrome = WANTS_CHROME.test(t) ? chromeMode(t) : false;
  const screen = wantsScreen(t) ? screenApps(t) : false;
  return {
    lanes,
    action: actionMessage(lanes, t),
    sendNow: wantsSendNow(t),
    chrome,
    screen,
    think: think.on,
    autoThink: autoThink(t),
    danger: needsYes("task", t),
  };
}
