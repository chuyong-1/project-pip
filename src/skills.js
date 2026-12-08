// Pip's skills (skills/<name>/SKILL.md): each area — tasks, WhatsApp, Gmail, laptop — has its own instructions,
// its own data and its own plan fields. Code (not the AI) picks which skills a message needs, BEFORE Claude is called,
// so a prompt only carries what that message needs: fewer tokens, and WhatsApp / Gmail / laptop context never mix.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "skills");
const list = (s) => String(s || "").split(",").map((x) => x.trim()).filter(Boolean);

function parse(file) {
  const raw = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const m = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) throw new Error(`${file}: missing --- frontmatter ---`);
  const meta = {};
  for (const line of m[1].split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  if (!meta.name || !meta.description) throw new Error(`${file}: needs name and description`);
  return {
    name: meta.name,
    description: meta.description,
    always: meta.always === "true",
    triggers: meta.triggers ? new RegExp(meta.triggers, "iu") : null,
    fields: list(meta.fields),
    data: list(meta.data),
    body: m[2].trim(),
  };
}

export const SKILLS = Object.fromEntries(
  fs.readdirSync(DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(DIR, d.name, "SKILL.md")))
    .map((d) => {
      const s = parse(path.join(DIR, d.name, "SKILL.md"));
      return [s.name, s];
    }),
);
export const LANES = Object.values(SKILLS).filter((s) => !s.always).map((s) => s.name); // tasks, whatsapp, gmail, calendar, laptop, projects

// Words that point back at the last thing discussed ("make it shorter", "send that", "run it again").
const REFERS_BACK = /\b(?:it|that|this|those|them|her|him|she|he|again|also|same|instead|actually|yes|yeah|yep|ok|okay|no|nope|sure|first|second|third|last one|wala|wali|usko|isko)\b/i;

const POINTS_AT_THING = /\b(?:it|that|this|there|the (?:same )?(?:session|project|folder|app|game|file|code|repo|site|page|one))\b/i;

// Asking for a file: "send me…", "pull up…", "get me…", "find my…", "where is my…", Hinglish "bhejo", "nikalo".
// Not "send it" / "send #3" (those are drafts) and not "send Ling…" (a message to someone).
const FILE_ASK = /\b(?:send me|sned me|snd me|pull(?:\s+up)?|get me|fetch(?: me)?|find(?: me)? (?:my|the)|give me (?:my|the)|where(?:'s| is| are) (?:my|the)|(?:open|show me) (?:my|the) \S+ (?:pdf|file|doc|notes|handout|ppt)|bhej(?:o|do)|nikalo|dhoond?o)\b/i;

// Which skills does this message need?
//   hints.chatNamed — the message names one of the user's WhatsApp chats
//   hints.pendingLane — the skill of the question Pip is waiting on ("Send draft #3?" → whatsapp)
//   hints.lastLanes — skills used for the previous message (for "it", "make it shorter", "yes")
//   hints.replyTo / hints.attachment — WhatsApp context is in play
export function pickLanes(text, hints = {}) {
  const t = String(text || "");
  const lanes = new Set(LANES.filter((n) => SKILLS[n].triggers?.test(t)));
  if (hints.chatNamed || hints.replyTo || hints.attachment) lanes.add("whatsapp");
  // "send me my rrsume" / "pull up machine learning": a file that could be on the laptop OR in a chat. Load both at
  // once: when only one was loaded, Claude asked for the other and a second call added ~4-5 s (traces, 2026-11-10).
  // "from whatsapp" / "from my laptop" says which.
  if (FILE_ASK.test(t)) {
    const fromWa = /\b(?:from|in|on)\s+(?:my\s+)?(?:whats\s?app|wa|chats?|the group)\b/i.test(t);
    const fromPc = /\b(?:from|in|on)\s+(?:my\s+|the\s+)?(?:laptop|pc|computer|desktop|downloads|documents)\b/i.test(t);
    if (!fromPc) lanes.add("whatsapp");
    if (!fromWa) lanes.add("laptop");
  }
  // A follow-up with no topic of its own ("make it shorter", "send that", "yes", "run it again") stays in the area
  // that just did something. A message with its own topic never drags in the last one (no snowballing).
  const words = t.trim().split(/\s+/).filter(Boolean).length;
  if (!lanes.size && hints.lastLanes?.length && (words <= 6 || REFERS_BACK.test(t))) for (const l of hints.lastLanes) lanes.add(l);
  // A short follow-up that points at the THING just discussed ("open the session in vscode", "run it on my laptop")
  // keeps that area too, even though it also names another one (real miss, 2026-11-10: the projects area was dropped,
  // so Pip didn't know which folder "the session" was). People words ("her", "him") don't count: no snowballing.
  else if (lanes.size && hints.lastLanes?.length && words <= 12 && POINTS_AT_THING.test(t)) for (const l of hints.lastLanes) lanes.add(l);
  if (hints.pendingLane) lanes.add(hints.pendingLane);
  // Nothing matched: core only. If Claude then finds it needs a skill, it says so in "need_skills" and the app asks
  // once more with that skill loaded (see handleMessage), like a skill being opened on demand.
  return LANES.filter((l) => lanes.has(l));
}

// The system prompt for these lanes: core + the chosen skills, plus one line about each skill left out.
export function systemFor(lanes) {
  const others = LANES.filter((l) => !lanes.includes(l));
  return [
    SKILLS.core.body,
    ...lanes.map((l) => `## Skill: ${l}\n${SKILLS[l].body}`),
    others.length ? `## Other skills (not loaded for this message)\n${others.map((l) => `- ${l}: ${SKILLS[l].description}`).join("\n")}` : "",
  ].filter(Boolean).join("\n\n");
}

export const fieldsFor = (lanes) => new Set([...SKILLS.core.fields, ...lanes.flatMap((l) => SKILLS[l].fields)]);
export const dataFor = (lanes) => new Set([...SKILLS.core.data, ...lanes.flatMap((l) => SKILLS[l].data)]);
