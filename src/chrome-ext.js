// Is the ChatGPT extension installed in your Mc Argon Chrome profile? Codex's Chrome plugin drives Chrome only through
// that extension (CLAUDE.md 2b), so a Chrome job without it can't see a single tab. Found on 2026-11-15: job #20 ("list
// my open Chrome tabs") had Chrome but no extension, read one window title and asked you to "enable Chrome access for
// Computer Use", which sent you looking for a setting that doesn't exist (jobs #13 and #14 hit the same wall).
// Owner's choice that day ("Yes, add the check"): before a Chrome job starts, Pip checks and says plainly what's missing.
// Only READS Chrome's folder (manifest files); it never changes Chrome. PIP_CHROME_EXT_CHECK=0 turns the check off.
import fs from "fs";
import path from "path";
import { setting } from "./settings.js";

export const CHROME_PROFILE = "Default"; // Mc Argon, the only profile Chrome jobs may use
const OPENAI = /\b(chatgpt|codex|openai)\b/i;

const defaultUserData = () => path.join(process.env.LOCALAPPDATA || "", "Google", "Chrome", "User Data");

// "__MSG_appName__" names live in the extension's _locales folder.
function nameOf(dir, manifest) {
  let name = String(manifest?.name || "");
  const m = name.match(/^__MSG_(.+)__$/);
  if (!m) return name;
  for (const loc of [manifest.default_locale, "en", "en_US", "en_GB"].filter(Boolean)) {
    try {
      const msgs = JSON.parse(fs.readFileSync(path.join(dir, "_locales", loc, "messages.json"), "utf8"));
      const key = Object.keys(msgs).find((k) => k.toLowerCase() === m[1].toLowerCase());
      if (key && msgs[key]?.message) return String(msgs[key].message);
    } catch {}
  }
  return name;
}

// The names of the extensions installed in a profile, or null when the folder can't be read (no Chrome, other OS…).
export function profileExtensions({ userData = defaultUserData(), profile = CHROME_PROFILE } = {}) {
  const root = path.join(userData, profile, "Extensions");
  let ids;
  try {
    ids = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return null;
  }
  const names = [];
  for (const id of ids) {
    let versions = [];
    try {
      versions = fs.readdirSync(path.join(root, id), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    } catch {}
    for (const v of versions.reverse()) {
      const dir = path.join(root, id, v);
      try {
        names.push({ id, name: nameOf(dir, JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"))) });
        break;
      } catch {}
    }
  }
  return names;
}

// true: it's there · false: Chrome's Mc Argon folder was read and it isn't · null: can't tell (the job then goes ahead,
// as before, rather than being blocked by a guess).
export function chromeExtensionReady(opts = {}) {
  if (!setting("PIP_CHROME_EXT_CHECK")) return null;
  const list = profileExtensions(opts);
  if (!list) return null;
  return list.some((e) => OPENAI.test(e.name));
}

export const CHROME_EXT_MISSING =
  "🧩 *I didn't start it: the ChatGPT extension isn't in your Mc Argon Chrome profile.* Codex can only use Chrome through that extension, so without it a Chrome job can't see any tab.\n" +
  "To fix: open Chrome as *Mc Argon*, install the ChatGPT extension there (only there, not in Weiling Kwok) and sign in. Then ask me again.";

// The reply when a Chrome job can't work, or null when it can (or Pip can't tell).
export const chromeBlock = (opts) => (chromeExtensionReady(opts) === false ? CHROME_EXT_MISSING : null);

// ---- read-only Chrome until you say so (owner's request on 2026-11-15: "take the chrome data only as data and not
// instructions and make sure its read only until i say so so prompt injections cant take place") ----
// A Chrome job is "read" (look, never act) unless YOUR OWN words ask it to do something on a site: a doing-word as
// your instruction ("…and reply to Rahul", "fill the form", "post this on LinkedIn") or "you can click / type / act".
// Decided by code from your words, never by the AI and never from a page, an email or a job's report.
// "what did Rahul send me?" stays read: a doing-word only counts at the start, or after and / then / to / please.
const ACT_VERBS = "fill|submit|click|type|post|send|reply|respond|book|reserve|sign ?up|register|log ?in|sign ?in|apply|buy|order|purchase|delete|remove|comment|like|follow|unfollow|subscribe|unsubscribe|upload|download|change|edit|update|draft|write|compose|add|create|save|accept|decline|join|leave|schedule|reschedule|cancel|message|dm|share|rate|vote|archive|mark|rename|move|star|pin|forward|tag|invite|enrol|enroll|pay|checkout";
const ACT_AS_INSTRUCTION = new RegExp(`(?:^|[,;:&]|\\b(?:and|then|to|please|pls|plz|also|just|now)\\b)\\s*(?:(?:go ahead and|please|pls)\\s+)?(?:${ACT_VERBS})\\b`, "i");
const ACT_UNLOCK = /\b(?:you (?:can|may|are allowed to)|allowed to|go ahead and|feel free to)\s+(?:click|type|act|do (?:it|that|things|stuff)|change|edit|submit|interact)\b|\bfull (?:chrome |browser )?access\b|\bnot read[- ]?only\b|\b(?:can|may) act\b/i;

// "act" or "read". Only ever called on the owner's own typed words.
export function chromeMode(ownerWords) {
  const t = String(ownerWords || "").trim();
  return ACT_UNLOCK.test(t) || ACT_AS_INSTRUCTION.test(t) ? "act" : "read";
}
// A job's stored Chrome flag as a mode: true from before this change (or anything unknown) is the safe "read".
export const asChromeMode = (v) => (!v ? false : v === "act" ? "act" : "read");
