// Is the ChatGPT extension installed in your Mc Argon Chrome profile? Codex's Chrome plugin drives Chrome only through
// that extension (CLAUDE.md 2b), so a Chrome job without it can't see a single tab. Found on 2026-11-15: job #20 ("list
// my open Chrome tabs") had Chrome but no extension, read one window title and asked you to "enable Chrome access for
// Computer Use", which sent you looking for a setting that doesn't exist (jobs #13 and #14 hit the same wall).
// Owner's choice that day ("Yes, add the check"): before a Chrome job starts, Pip checks and says plainly what's missing.
// Only READS Chrome's folder (manifest files); it never changes Chrome. PIP_CHROME_EXT_CHECK=0 turns the check off.
import fs from "fs";
import path from "path";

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
  if (process.env.PIP_CHROME_EXT_CHECK === "0") return null;
  const list = profileExtensions(opts);
  if (!list) return null;
  return list.some((e) => OPENAI.test(e.name));
}

export const CHROME_EXT_MISSING =
  "🧩 *I didn't start it: the ChatGPT extension isn't in your Mc Argon Chrome profile.* Codex can only use Chrome through that extension, so without it a Chrome job can't see any tab.\n" +
  "To fix: open Chrome as *Mc Argon*, install the ChatGPT extension there (only there, not in Weiling Kwok) and sign in. Then ask me again.";

// The reply when a Chrome job can't work, or null when it can (or Pip can't tell).
export const chromeBlock = (opts) => (chromeExtensionReady(opts) === false ? CHROME_EXT_MISSING : null);
