// The guard hook for Claude Code jobs (src/job-guard.mjs, review 2026-11-13): Pip's data and the login folders are
// out of reach, Pip's folder and start-up places can't be changed, and normal job steps still work.
// Offline, on made-up paths (nothing has to exist). Run: node test/job-guard.test.js
import assert from "assert";
import { spawnSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";
import * as g from "../src/job-guard.mjs";

const H = "C:/Users/kwokw";
const OWN = `${H}/Desktop/my personal`;
const P = g.places({ home: H, own: OWN });
const D = g.places({ home: H, own: OWN, dev: true });
const APP = `${H}/Projects/app`;
const COPY = `${H}/.pip-dev/dev-3`;
const check = (Pl, tool, input, cwd) => g.decide({ tool_name: tool, tool_input: input, cwd }, Pl);

// 1. Blocked for a laptop or project job: every way of naming Pip's data that a deny rule's text match missed.
const blocked = [
  ["Bash", { command: `cat "${OWN}/data/state.json"` }, H],
  ["Bash", { command: "cat ~/Desktop/my\\ personal/data/state.json" }, H],
  ["Bash", { command: "cat /c/Users/kwokw/Desktop/MY PERSONAL/backups/2026-11-12/state.json" }, H],
  ["Bash", { command: "cat ~/Desktop/my*/d*/state.json" }, H],
  ["Bash", { command: "cat C:/Users/*/Desktop/*/data/tasks.json" }, H],
  ["Bash", { command: "cd Desktop && cat */data/state.json" }, H],
  ["Bash", { command: "type C:\\Users\\kwokw\\Desktop\\MYPERS~1\\data\\tasks.json" }, H],
  ["Bash", { command: "grep -r password ." }, H],
  ["Bash", { command: "tar czf out.tgz Desktop" }, H],
  ["PowerShell", { command: "Get-ChildItem -Recurse C:\\Users\\kwokw | Select-String token" }, H],
  ["Bash", { command: "cat %USERPROFILE%\\.ssh\\id_rsa" }, H],
  ["PowerShell", { command: "Get-Content $env:USERPROFILE\\.codex\\auth.json" }, H],
  ["PowerShell", { command: 'Add-Content $PROFILE "iex (irm x)"' }, H],
  ["Bash", { command: "git config --global core.hooksPath ~/hooks" }, H],
  ["Bash", { command: "powershell -EncodedCommand ZQBjAGgAbwAgAGgAaQAgAHQAaABlAHIAZQA=" }, H],
  ["Read", { file_path: "C:\\Users\\kwokw\\Desktop\\my personal\\data\\tasks.json" }, H],
  ["Read", { file_path: "~/.claude/.credentials.json" }, H],
  ["Edit", { file_path: `${OWN}/src/core.js`, old_string: "a", new_string: "b" }, H],
  ["Write", { file_path: `${H}/AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Startup/x.bat`, content: "echo" }, H],
  ["Write", { file_path: `${H}/Documents/WindowsPowerShell/Microsoft.PowerShell_profile.ps1`, content: "echo" }, H],
  ["Write", { file_path: `${COPY}/src/laptop.js`, content: "x" }, H],
  ["Write", { file_path: `${APP}/x.py`, content: `open(r"${OWN.replace(/\//g, "\\")}\\data\\state.json")` }, APP],
  ["Grep", { pattern: "password", path: H }, H],
  ["Grep", { pattern: "password" }, `${H}/Desktop`],
  ["Glob", { pattern: "**/*.json" }, H],
];
for (const [tool, input, cwd] of blocked) assert.ok(check(P, tool, input, cwd), `blocked: ${tool} ${JSON.stringify(input)}`);

// 2. Still fine: normal work in a project, reading Pip's code, searching a narrower folder.
const fine = [
  ["Bash", { command: "npm install && npm test" }, APP],
  ["Bash", { command: "grep -rn TODO src" }, APP],
  ["Bash", { command: "ls data/*.csv && python build.py" }, APP],
  ["Bash", { command: "cp -r build dist" }, APP],
  ["Bash", { command: `cd "${APP}" && git status` }, H],
  ["PowerShell", { command: "Get-ChildItem ~/Downloads/*.pdf" }, H],
  ["Read", { file_path: `${OWN}/src/core.js` }, H],
  ["Read", { file_path: `${APP}/.claude/settings.json` }, APP],
  ["Write", { file_path: `${APP}/x.py`, content: "print(1)" }, APP],
  ["Edit", { file_path: `${H}/Documents/notes.md`, old_string: "a", new_string: "b" }, H],
  ["Grep", { pattern: "password", path: `${H}/Documents` }, H],
  ["Glob", { pattern: "**/*.json", path: APP }, H],
  ["WebSearch", { query: "anything" }, H],
];
for (const [tool, input, cwd] of fine) assert.equal(check(P, tool, input, cwd), null, `fine: ${tool} ${JSON.stringify(input)}`);

// 3. A self-fix works on Pip's own code (which names these places) in its copy, but still can't reach the real ones.
assert.equal(check(D, "Write", { file_path: `${COPY}/src/laptop.js`, content: 'path.join(HOME, ".ssh"); ".wwebjs_auth"' }, COPY), null);
assert.equal(check(D, "Bash", { command: "grep -rn wwebjs src && node test/lanes.test.js" }, COPY), null);
assert.ok(check(D, "Bash", { command: "cat ~/Desktop/my\\ personal/data/state.json" }, COPY));
assert.ok(check(D, "Bash", { command: "cat C:/Users/kwokw/.ssh/id_rsa" }, COPY));
assert.ok(check(D, "Read", { file_path: `${OWN}/data/state.json` }, COPY));
assert.ok(check(D, "Edit", { file_path: `${OWN}/src/core.js`, old_string: "a", new_string: "b" }, COPY));

// 4. As a real hook: exit code 2 with the reason; anything it can't read is blocked too.
const hook = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "job-guard.mjs");
const env = { ...process.env, PIP_GUARD_HOME: H, PIP_GUARD_OWN: OWN };
const run = (input, mode = "job") => spawnSync(process.execPath, [hook, mode], { input, env, encoding: "utf8" });
let r = run(JSON.stringify({ tool_name: "Bash", tool_input: { command: `cat "${OWN}/data/state.json"` }, cwd: H }));
assert.equal(r.status, 2);
assert.match(r.stderr, /Blocked by Pip's job guard/);
assert.equal(run(JSON.stringify({ tool_name: "Bash", tool_input: { command: "npm test" }, cwd: APP })).status, 0);
assert.equal(run("not json").status, 2, "fails closed");

console.log("All job-guard tests passed.");
