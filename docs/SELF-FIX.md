# Pip's self-fix notes

Pip reads this file before every self-fix (`/dev …`, see `src/dev.js` and CLAUDE.md 2e) and adds one lesson after
each fix, so it gets better at fixing itself every time. The owner sees every change to this file in the fix they
approve with `ship N`: a lesson only takes effect once they've let it go live.

How a self-fix works, in short:
- The job works in a separate copy of the code (`~/.pip-dev/dev-N`, git branch `pip-dev/N`), never in Pip's own
  folder. It can't run Pip (no WhatsApp there) and can't read `data/`, `.env` or the WhatsApp login.
- It finds the cause, makes the smallest proper fix, adds a test, runs `npm run lint` and `npm test` (plus
  `npm run evals` when `src/brain.js` or a skill changed), and ends with `ISSUE:` / `FIX:` / `TESTS:` lines.
- Pip then commits the work, runs the same checks again itself, and asks the owner. `ship N` puts it live and
  restarts Pip when it's idle; if the new version can't start twice in a row, `tools/ship-check.mjs` undoes it.

## Lessons

Newest first. Each one: what went wrong, what fixed it, and what to do next time. Sharpen an old lesson rather than
adding a near-copy.

- **2026-11-13 · Delete Pip's old WhatsApp messages** — Cause: the only delete (`/new`) worked from a list of ids Pip
  recorded, so texts it lost track of (restart, old sessions) stayed. Fix: `/clear whatsapp` (after a yes) reads the
  self-chat and deletes Pip's own old texts through `deleteOldPipTexts`, sharing one `deletable` check with the other
  delete; CLAUDE.md rule 1 names it. Next time: a new WhatsApp write goes in `src/whatsapp-guard.js` with the shared
  check and a test with a recorder `deleteFn`, and CLAUDE.md must say so (guard + CLAUDE.md need the owner's `ship N`).
- **2026-11-13 · Several agents at the same time** — Cause: the self-fix review asked only one other agent, one step
  after another. Fix: `reviewFix` now asks every agent except the builder at once (`Promise.all`), and `mergeReviews`
  joins the answers (any problem counts, repeats said once). `PIP_DEV_PARALLEL=0` goes back to one reviewer. Next time:
  agents that run together share the copy, so keep them read-only and undo + ignore all if any one edits.
- **2026-11-12 · What the AI sends isn't always what the code expects** — Cause: dates came as "2026-11-20 15:00:00"
  or "…T15:00Z", which `parseLocal` couldn't read, so those reminders never fired, silently; a repeating reminder with no
  due date lost its time when finished; one that wasn't marked done fired once and never again. Fix: `parseLocal` /
  `normalizeWhen` read those forms (and refuse 30 Feb), an unreadable date is asked about, `nextOf` keeps the reminder,
  `rollRepeating` brings it back the next day. Next time: test every field the AI fills with the odd forms it really
  sends (seconds, "T", "Z", words, empty), and make "can't read it" say so out loud.
- **2026-11-12 · Waiting must re-check, not sleep** — Cause: a wait for an agent's limit slept for the time first worked
  out, even if another agent was back sooner. Fix: `runAgents` looks again every 15 s. Next time: anything that waits
  for the world to change should poll the condition, and stop when the job is stopped.
- **2026-11-12 · Files sent to the self-chat got lost silently** — Cause: `receiveFile` tried the download once, only
  logged a failure, and the one-slot `state.attachment` deleted the previous file when a new one came. Fix: retries
  with a wait (`downloadSent`), downloads one at a time, older files wait in `state.moreAttachments`, and failures are
  named to the owner in one message (`failureReporter`). Next time: anything that can fail on a message from the owner
  must tell them, and test bursts (20 at once), not just one item; helpers go in `src/files.js` so tests can import them
  without starting WhatsApp.
- **2026-11-12 · A new command must work in the terminal too** — Cause: `/dev`, `/ship` and `/drop` worked on
  WhatsApp but Pip's terminal turned them away as "Unknown command": `src/tui.js` only passes the commands named in
  its `engineCmd` list to the engine. Fix: added them; `test/smarter.test.js` now checks every command in
  `src/command-list.js` reaches the engine or a view. Next time: a new command goes in `COMMANDS` and that test tells
  you if the terminal can't reach it.
- **2026-11-12 · Starting point (from Pip's history before self-fixes)** — Cause: most real misses so far were
  Windows details: paths with spaces lost their quotes when passed to `cmd` (VS Code never opened "Desktop\Tic Tac
  Toe"), `py` / `python3` don't work in Codex's sandbox, and a classic console pauses a program when clicked. Fix:
  one quoted command line (`vscodeCommandLine`), the real `python.exe` (`findPython`), QuickEdit off in `start.bat`.
  Next time: on Windows, test with a path that has spaces, and never assume a shortcut command exists.
- **2026-11-12 · Changing start.bat while Pip runs** — Cause: `cmd` reads a running .bat file by byte position, so
  lines added ABOVE `node src\index.js` shift everything and the open Pip window misreads the rest when Pip restarts.
  Fix: the ship check went below it, just before `goto loop`. Next time: only add lines after `node src\index.js`
  in start.bat (or in a new script it calls), never above it.
- **2026-11-12 · Tests and data** — Tests that touch Pip's data set `ASSISTANT_DATA_DIR` to a temporary folder
  before importing Pip's code, so they never touch the owner's real `data/`. Next time: copy that pattern in a new test file, and add
  the file to `"test"` in package.json, or it never runs.
- **2026-11-12 · Safety rules are code, with tests** — The WhatsApp guard (`src/whatsapp-guard.js`), who counts as
  the owner (`classify` in `src/incoming.js`), the job seals (`test/lanes.test.js`) and the yes-before-acting gates
  are what keep the owner safe. Next time: if a fix seems to need loosening one of them, stop and ask with a
  QUESTION: line instead; the owner decides that in their own words.
- **2026-11-12 · Real mistakes become evals** — When the brain (Haiku) picks the wrong action, the fix belongs in a
  skill's instructions or in code that decides before the AI (`src/fastpath.js`, `src/skills.js`), and the case goes
  into `test/evals.test.js` so it stays fixed. Next time: prefer a rule decided by code over more prompt text.
