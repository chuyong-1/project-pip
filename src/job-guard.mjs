// Claude Code "PreToolUse" hook for Pip's laptop jobs, project jobs and self-fixes (review 2026-11-13, CLAUDE.md 2b).
// Claude Code has no file seal on Windows like Codex's, and its deny rules only match text ("Bash(*my personal*data*)"
// is beaten by a glob, a variable or a script). This hook runs before every file or shell step and blocks:
//   - any access to Pip's secrets: data/, backups/, .wwebjs_auth/, .wwebjs_cache/, .env, and ~/.ssh, ~/.claude,
//     ~/.codex, ~/.gemini;
//   - any write to Pip's own folder, the self-fix copies (~/.pip-dev, except for a self-fix), the Startup folder,
//     PowerShell profiles and shell/git start-up files (things that would run later as the owner);
//   - shell commands that name those places in any spelling (quotes, escapes, %USERPROFILE%, $HOME, ~, /c/…, short
//     8.3 names), reach them with a wildcard, or search/copy recursively from a folder that contains them;
//   - scripts the job runs or writes that name them, and PowerShell's -EncodedCommand.
// It can't see through deliberately obfuscated code (that needs an OS seal, which only Codex has: CLAUDE.md 2f). So a
// home-folder job that started on Codex waits for Codex rather than moving to Claude.
// Exit code 2 = blocked (Claude Code shows the reason to the model). Anything it can't read is blocked too.
//   node src/job-guard.mjs job   (laptop and project jobs)
//   node src/job-guard.mjs dev   (self-fixes: their own copy in ~/.pip-dev is allowed)
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const slash = (p) => String(p || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

export function places({ home = os.homedir(), own = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), dev = false } = {}) {
  const h = slash(home);
  const o = slash(own);
  const secret = [`${o}/data`, `${o}/backups`, `${o}/.wwebjs_auth`, `${o}/.wwebjs_cache`, `${o}/.env`, `${h}/.ssh`, `${h}/.claude`, `${h}/.codex`, `${h}/.gemini`];
  const noWrite = [
    o,
    ...(dev ? [] : [`${h}/.pip-dev`]),
    `${h}/appdata/roaming/microsoft/windows/start menu`,
    ...["documents", "onedrive/documents"].flatMap((d) => [`${h}/${d}/windowspowershell`, `${h}/${d}/powershell`]),
    `${h}/.bashrc`, `${h}/.bash_profile`, `${h}/.profile`, `${h}/.gitconfig`, `${h}/.config/git`,
  ];
  return { home: h, own: o, secret, noWrite, dev };
}

const inside = (p, dir) => p === dir || p.startsWith(dir + "/");

// An absolute, lower-case, forward-slash path; junctions, symlinks and short 8.3 names resolved where they exist.
export function realish(p, cwd, home) {
  let s = String(p || "").trim().replace(/^["']|["']$/g, "");
  if (!s) return "";
  s = s.replace(/^~(?=$|[\\/])/, home);
  s = s.replace(/^\/\/?([a-z])\//i, "$1:/"); // /c/Users… and //c/Users… (Git Bash, Claude's own rules)
  let full = path.resolve(cwd || home, s);
  // realpath of the longest part that exists, then the rest as written
  const rest = [];
  for (let cur = full; cur && cur !== path.dirname(cur); cur = path.dirname(cur)) {
    try {
      full = path.join(fs.realpathSync.native(cur), ...rest.reverse());
      break;
    } catch {
      rest.push(path.basename(cur));
    }
  }
  return slash(full);
}

// ---- file tools ----

export function checkPath(p, { write = false, search = false }, P, cwd) {
  const full = realish(p, cwd, P.home);
  if (!full) return null;
  if (P.secret.some((d) => inside(full, d))) return `${p} is Pip's private data or a login folder: jobs never touch it`;
  if (write && P.noWrite.some((d) => inside(full, d))) return `${p} is protected (Pip's own folder, a self-fix copy, or something that runs at start-up): jobs can't change it`;
  // Searching a folder that contains Pip's data (your home folder, Desktop) would read it too.
  if (search && P.secret.some((d) => inside(d, full))) return `searching ${p} would reach Pip's private data: search a narrower folder (e.g. the project's own folder)`;
  return null;
}

// ---- shell commands and scripts ----

// The command as the shell would see the paths: lower case, forward slashes, home and app-data variables expanded,
// quotes, escapes and carets removed, Git Bash drive paths turned into c:/…
export function normalize(cmd, P) {
  let s = String(cmd || "").toLowerCase();
  s = s.replace(/\\ /g, " ").replace(/\\/g, "/").replace(/[\^`"']/g, "");
  const appdata = `${P.home}/appdata/roaming`;
  const local = `${P.home}/appdata/local`;
  s = s
    .replace(/%(?:userprofile|homedrive%%homepath)%/g, P.home)
    .replace(/%appdata%/g, appdata)
    .replace(/%localappdata%/g, local)
    .replace(/\$env:(?:userprofile|home)\b/g, P.home)
    .replace(/\$env:appdata\b/g, appdata)
    .replace(/\$env:localappdata\b/g, local)
    .replace(/\$\{?home\}?(?![a-z0-9_])/g, P.home)
    .replace(/(^|[\s=:;|&(])~(?=$|[/\s;|&)])/g, `$1${P.home}`)
    .replace(/(^|[\s=;|&(])\/([a-z])\//g, "$1$2:/")
    .replace(/\/{2,}/g, "/");
  return s;
}

const NAMED = [
  [/my\s*personal/, "Pip's own folder"],
  [/mypers~\d/, "Pip's own folder (short name)"],
  [/wwebjs/, "Pip's WhatsApp login"],
  [/(?:^|[\s/=])\.(?:ssh|codex|gemini)(?:$|[\s/;|&)])/, "a login folder"],
  [/start menu|programs\/startup|shell:startup/, "the Startup folder"],
  [/windowspowershell|powershell\/[^\s]*profile|powershell_profile|\$profile\b/, "a PowerShell profile"],
  [/\.bashrc|\.bash_profile|\.gitconfig|git\s+config\s+(?:--global|--system)/, "a start-up or git settings file"],
  [/-e(?:nc(?:odedcommand)?|c)\s+[a-z0-9+/=]{16,}|frombase64string/, "an encoded command"],
];

// A glob ("my*/data", "c:/users/*/desktop/*/data/*", "**/state.json") that could reach a protected place.
const segRe = (g) => new RegExp(`^${g.replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]")}$`);
const segs = (p) => String(p).split("/").filter(Boolean);
// The glob covers every segment of the protected path (naming it, or going on inside it), or gets there with "**".
function reachesInto(gs, ps) {
  if (!ps.length) return true;
  if (!gs.length) return false;
  if (gs[0] === "**") return true;
  return segRe(gs[0]).test(ps[0]) && reachesInto(gs.slice(1), ps.slice(1));
}
export function globReaches(token, P, cwd, { tails = true } = {}) {
  if (!/[*?[]/.test(token)) return false;
  const gs = segs(token);
  const targets = [...P.secret, P.own].map(segs);
  if (/^[a-z]:$/.test(gs[0] || "")) return targets.some((ps) => reachesInto(gs, ps));
  // Relative to the folder the command starts in.
  const base = segs(realish(cwd || P.home, null, P.home));
  const under = (ps) => ps.length > base.length && base.every((b, i) => b === ps[i]);
  if (targets.some((ps) => under(ps) && reachesInto(gs, ps.slice(base.length)))) return true;
  // After a "cd" elsewhere: a tail of a protected path, at least two segments long and still holding Pip's folder
  // name (or your user name), so "*/data" counts but a project's own "data/*.csv" doesn't.
  if (!tails || gs.length < 2 || gs[0] === "**") return false;
  const ownLen = segs(P.own).length;
  const homeLen = segs(P.home).length;
  return targets.some((ps) => {
    const last = Math.min(ps.length - 2, inside(ps.join("/"), P.own) ? ownLen - 1 : homeLen - 1);
    for (let i = 1; i <= last; i++) if (reachesInto(gs, ps.slice(i))) return true;
    return false;
  });
}

const RECURSIVE = /\b(?:grep|egrep|fgrep)\b[^|;&]*\s-[a-z]*r|\brg\b|\bfindstr\b[^|;&]*\/s\b|\bselect-string\b|\bget-childitem\b[^|;&]*-r(?:ecurse)?\b|\b(?:gci|ls|dir)\b[^|;&]*(?:-recurse|\/s\b|-r\b|-la?r)|\bfind\s|\btree\b|\b(?:tar|zip|7z|compress-archive)\b|\brobocopy\b|\bxcopy\b|\bcp\b[^|;&]*\s-[a-z]*r|\bcopy-item\b[^|;&]*-recurse/;
const PATHISH = /(?:^|[\s=(])((?:[a-z]:\/|\.{1,2}(?:\/|(?=[\s;|&)]|$)))[^\s;|&<>()]*)/g;
const SCRIPT = /(?:^|[\s=(])([^\s;|&<>()]+\.(?:py|js|mjs|cjs|ts|ps1|psm1|bat|cmd|sh))(?=$|[\s;|&)])/g;

export function checkText(text, P) {
  const s = normalize(text, P);
  for (const [re, what, dev] of NAMED) if ((dev || !P.dev) && re.test(s)) return `it names ${what}`;
  for (const t of [...P.secret, P.home + "/.claude"]) if (s.includes(t)) return "it names Pip's private data or a login folder";
  return null;
}

export function checkCommand(cmd, P, cwd) {
  const named = checkText(cmd, P);
  if (named) return `this command ${named}: jobs don't touch it`;
  const s = normalize(cmd, P);
  for (const token of s.split(/[\s;|&<>()=,]+/)) if (globReaches(token, P, cwd)) return `the wildcard ${token} could reach Pip's private data: name the exact files instead`;
  if (RECURSIVE.test(s)) {
    const paths = [...s.matchAll(PATHISH)].map((m) => realish(m[1], cwd, P.home));
    const reaches = (p) => P.secret.some((d) => inside(d, p));
    const cwdFull = realish(cwd || P.home, null, P.home);
    if (paths.some(reaches) || (!paths.length && reaches(cwdFull))) {
      return "a recursive search or copy from this folder would reach Pip's private data: cd into the project's own folder (or name it in full) first";
    }
  }
  // A script the command runs: what it names counts too (one level, files under 1 MB).
  for (const m of P.dev ? [] : s.matchAll(SCRIPT)) {
    const file = realish(m[1], cwd, P.home);
    try {
      const st = fs.statSync(file);
      if (st.isFile() && st.size < 1_000_000) {
        const why = checkText(fs.readFileSync(file, "utf8"), P);
        if (why) return `the script ${m[1]} ${why}: jobs don't touch it`;
      }
    } catch {}
  }
  return null;
}

// ---- one tool call ----

const FILE_TOOLS = { Read: "read", NotebookRead: "read", LS: "search", Glob: "search", Grep: "search", Edit: "write", MultiEdit: "write", Write: "write", NotebookEdit: "write" };
export function decide(input, P) {
  const tool = String(input?.tool_name || "");
  const ti = input?.tool_input || {};
  const cwd = input?.cwd || P.home;
  if (tool === "Bash" || tool === "PowerShell") return checkCommand(ti.command, P, cwd);
  const kind = FILE_TOOLS[tool];
  if (!kind) return null;
  const p = ti.file_path || ti.notebook_path || ti.path || (kind === "search" ? cwd : "");
  const why = checkPath(p, { write: kind === "write", search: kind === "search" }, P, cwd);
  if (why) return why;
  if (kind === "search" && ti.pattern && tool === "Glob" && globReaches(normalize(ti.pattern, P), P, realish(p, cwd, P.home), { tails: false })) return `the pattern ${ti.pattern} could reach Pip's private data`;
  if (kind === "write" && !P.dev) {
    const text = [ti.content, ti.new_string, ti.new_source, ...(Array.isArray(ti.edits) ? ti.edits.map((e) => e?.new_string) : [])].filter(Boolean).join("\n");
    const named = text && checkText(text, P);
    if (named) return `what you're writing ${named}: jobs don't touch it`;
  }
  return null;
}

function main() {
  const P = places({ home: process.env.PIP_GUARD_HOME || os.homedir(), own: process.env.PIP_GUARD_OWN || undefined, dev: process.argv[2] === "dev" });
  let raw = "";
  process.stdin.on("data", (d) => (raw += d));
  process.stdin.on("end", () => {
    let why;
    try {
      why = decide(JSON.parse(raw), P);
    } catch (e) {
      why = `couldn't check this step (${e?.message || e})`;
    }
    if (!why) return process.exit(0);
    process.stderr.write(`Blocked by Pip's job guard: ${why}.`);
    process.exit(2);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
