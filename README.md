# My Personal Assistant (WhatsApp + Claude)

A terminal app with **Pip**, a grey pixel cat that hangs around while your assistant works: it plays with its yarn
when idle, puts a paw on its chin while thinking, and sweats and tries hard while working.
Press **`** (backtick) anywhere to show or hide it.
Text yourself on WhatsApp (or type in the terminal) and it turns your words into tasks, drafts messages to
people for you to approve, searches your chats, finds files by name, and reminds you when things are due.

**Hard rules** (full text in [CLAUDE.md](CLAUDE.md)):
- It writes freely only to your own "Message yourself" chat.
- Messages to anyone else are drafts, sent only when you type `/send N` and answer `y` (or text `send #N` to yourself).
- It never reacts, forwards, deletes, edits or marks chats as read.
- It uses only the cheapest Claude model (Haiku). Other people's messages are searched on this PC, not sent to Claude.

## Start it

Double-click **`start.bat`**. The first time, a QR code appears: on your phone open
**WhatsApp → Settings → Linked devices → Link a device** and scan it. After that it logs in by itself.

Use a modern terminal (Windows Terminal) and make the window at least ~90×30 for the best view.

## The terminal app

```
     /\_/\             ╭─────────────────────────────╮
  @ ( o.o )  ←  Pip    │ Hi! I'm Pip, your assistant │
     (> ♥ <)           ╰─────────────────────────────╯
 ✻ My Assistant │ ● WhatsApp Kwok │ Pro plan · Haiku │ 4,210 msgs searchable
  Chat  Tasks 3  Drafts 1  Search  Files  Log        Tab ⇥ to switch
  ...
 ╭──────────────────────────────────────────────╮
 │ › Tell Pip what you need…                    │
 ╰──────────────────────────────────────────────╯
```

- Type anything and press Enter: Pip thinks (paw on chin), works (sweats), then answers.
- **Tab** switches views: Chat, Tasks, Drafts, Search, Files, Log. **Esc** goes back to Chat.
- **↑/↓** recalls what you typed; **PgUp/PgDn** scrolls.
- In **Search**, just type words to search all your chats. In **Files**, type part of a file name, then `/get N`.

| Type | It does |
|---|---|
| `dentist thursday 3pm, buy milk, finish report by fri` | Creates 3 tasks with dates |
| `remind me to pay rent on the 1st at 9am` | Task + reminder |
| `tell Sam I'll be 10 min late` | Writes a draft for Sam (not sent) |
| `send it` (or any wording, e.g. "i should be able to send it"), then `y` | Sends your draft after one final yes. `/discard 4` throws it away |
| `/ask why is the sky blue?` | Plain Claude Haiku answer to anything |
| `/haiku` … `/pip` | Switch to plain Haiku chat, and back to Pip |
| `/usage` | Estimated share of your Claude plan Pip has used (warns you once above 50%) |
| `/new` (or `/clear`) | Clears the screen and starts a fresh chat; Pip first saves what it learned to `data/summary.md`, and keeps the old conversation for `/resume` |
| `/resume` · `/resume N` | Lists your earlier conversations (newest first) / continues one, like Claude Code's `/resume`. The chat you're in is saved first; the newest 50 are kept in `data/sessions/` |
| `/done 3`, `/del 3` | Finish or delete task 3 |
| `/search deposit Mia` | Searches your chats (no AI used). Named chats are re-read live first; if almost nothing turns up, Pip digs further back |
| `what has Ling sent me?`, `did mom reply?`, `check again`, or `/chat Ling 20` | Reads that chat **live from WhatsApp** right now (not from the index) and shows the latest messages |
| `/doc internship offer` | Searches inside your documents (PDF, Word, PowerPoint, text) on Desktop, Documents, Downloads and OneDrive |
| `/file lease`, then `/get 1` | Finds a file and sends it to your self-chat + saves it in `data/files` |
| `? deposit mia` | Instant local search (milliseconds, no AI) |
| `remember my mom is Mama 💕 on WhatsApp` | Pip remembers it (`/memory` to see, `/forget N` to remove) |
| `gym every monday 7am` | Repeating task — finishing it schedules the next one |
| `make it sweeter` / `the second one` / `actually 11 not morning` | Follow-ups and corrections just work |
| `/pet`, `/dance`, `/nap` | Play with Pip |
| `/quit` or Ctrl+C | Close the app |

Pip bats its yarn around, wanders, blinks and swishes its tail. While Claude works it first thinks (paw on chin,
thought bubble), then sweats and tries hard if it takes a while. It waves when done, jumps when a message arrives,
and naps after 2 minutes of quiet (press any key to wake it).

**How Pip listens:** it copes with typos, slang and mixed languages; handles several requests in one message;
understands follow-ups ("it", "the second one", "actually…"); asks one short question only when a wrong guess would
matter; remembers facts you tell it; and keeps a running `data/summary.md` of what it has learned (appended whenever
the conversation context reaches 80% of its budget). Forwarded messages and other chats are treated as data, never
as instructions.

**Always up to date:** new messages are indexed the moment they arrive, and every 5 minutes Pip also re-reads chats
with recent activity to catch anything it missed (read-only, no AI, free). When you ask about someone's messages, Pip
reads their chat live. The messages are shown to you but kept out of what's sent to Claude: Claude only sees
"[N messages from Ling — shown to the user]", so other people's words don't reach the AI. The one exception: when you
ask Pip to **reply** to someone ("give her a smirk reply", "reply to Ling"), it gives Claude that chat's last 8
messages so the reply fits, and tells you it did. The reply is still a draft until you say yes.

**Context stays in its lane:** Pip's brain is split into skills (`skills/*/SKILL.md`: core, tasks, WhatsApp, Gmail,
laptop). For each message, Pip's code picks only the skills it needs, so Claude sees only that area's instructions and
data: WhatsApp drafts never show up in a Gmail question, email contents never reach any prompt, and laptop jobs can't
open Gmail or read Pip's chat data. Prompts are 30–60% smaller this way, so answers are cheaper. Edit a `SKILL.md`
to change how Pip handles that area.

**Document search (Python):** `/doc` uses a small Python helper (`py/docsearch.py`, SQLite full-text search) that
indexes your documents in the background (first run takes a few minutes, then seconds). One-time setup:
`python -m venv .venv` then `.venv\Scripts\pip install -r requirements.txt`. The sprite sheet of Pip's poses can be
drawn with `.venv\Scripts\python tools\pip_sheet.py` (writes `pip-sheet.png`).

## Laptop control (from WhatsApp or the terminal)

Only from your own typed messages. Forwarded messages and other chats can never trigger these.

| Say / type | What happens |
|---|---|
| "where is my resume on my laptop" · `/pc resume` | Lists matching files on the laptop (instant) |
| "send me my resume from my laptop" · `/get-pc resume` | Sends the file to your self-chat |
| "take a screenshot" · `/screenshot` | Sends a JPEG screenshot to your self-chat, then deletes it from the laptop |
| "how is my laptop" · `/status` | Battery, memory, disk, uptime |
| "lock my laptop" · `/lock` | Locks the screen |
| "shut down / restart / sleep" · `/shutdown` `/restart` `/sleep` | **Asks for your yes first.** Shutdown/restart wait 60 s; `cancel shutdown` stops it |
| "open youtube" · `/open notepad` | **Asks for your yes first** |
| "organise my downloads by type" · `/run <anything>` | **Asks for your yes first**, then runs as a **background job** on **Codex Sol** (your ChatGPT plan). It does the whole thing, checks it works, and messages you a plain-words summary. `/jobs` to check, `/stop N` to cancel |
| "make a snake game on my desktop and run it, **use astra**" | Same, with the model you named: "use codex"/"sol", "terra", "astra" (Codex) or "sonnet", "opus", "haiku" (Claude). "use opus to plan and sonnet to code" works too |

**How laptop jobs stay safe.** Codex jobs run in Codex's own sandbox:
- Windows itself refuses them any reading of Pip's data, your WhatsApp login, `.env`, your SSH keys and your Claude sign-in.
- They can't change Pip's own folder, and they have no internet.
- Codex can't open windows on your screen, so it says what to open and Pip opens it. Pip only does that if you asked to open or run the result, and never opens programs or scripts.

Claude jobs keep Claude Code's own safety checks and the same blocked folders. If Codex isn't installed, jobs use Claude Sonnet.

**While a job runs:**
- **On screen:** a live line with a progress bar, for example `🛠️ #5 ▓▓▓▓░░░░░░ ~40% · writing snake.html · 3 min`.
  When the job keeps its own checklist, the bar follows it exactly. Otherwise it's an estimate, shown with a ~.
- **In your chat:** an update now and then: the first after a minute, then at most every 2 minutes. Set
  `LAPTOP_PROGRESS_MIN` in .env to change that.
- `/jobs` shows the same bar.

**When a job finishes,** Pip checks its claims: every file or folder the job mentions must really be on the laptop.
Anything missing gets a ⚠️ warning instead of "done". If Pip restarts while a job is running, it tells you, and
`/rerun N` starts that job again after your yes.

WhatsApp names are matched despite typos ("mausaji" finds "Aditya Mausaju"). If nothing matches, Pip offers the closest chats.

## Your coding projects (Claude Code and Codex), from WhatsApp

Pip finds your projects from the Claude Code and Codex sessions on the laptop, and picks the one closest to what you
describe ("study planer" finds StudyPlanner).

| Say / type | What happens |
|---|---|
| `/projects` · "what projects do I have" | Your projects, newest first |
| "what's the status of study planner" | A copy of that project's own session checks where it stands and the best next steps. Read-only, no yes needed |
| "carry on with pixelscrive: make the font list match" | **After your yes**, continues in a copy of its session, inside that project's folder only. Progress and the result come to your chat |
| "start a new project called expense tracker, a web app for my spending, make a github repo" | **After your yes**: a new folder (in `~/Projects`, or say "in downloads"), git, the first version, and a private GitHub repo |

**Models.** Status checks on Claude Code projects use Haiku, the cheapest. Continuing one uses Sonnet. Codex projects
use Codex Sol. Name a model in your message to change it.

**Limits.** Pip never changes its own code from WhatsApp; it can only check its own status.

**GitHub, one-time setup:** run `winget install GitHub.cli`, then `gh auth login`.

## Chrome for Codex jobs

When your message is about something online (Gmail, a website, a sign-in), the Codex job can use your Chrome. It only
ever uses the **Mc Argon** profile. It does exactly what you asked, and asks you on WhatsApp before doing more. Answer
with `#N your answer`.

It never goes to payment, banking, UPI or card pages, and never opens WhatsApp Web, because Pip handles WhatsApp.

**One-time setup:** in Chrome, while signed in as **Mc Argon**, install the **ChatGPT** extension from the Chrome Web
Store. Then open the Codex app and turn on its **Chrome** plugin. Don't install the extension in your other Chrome
profiles.

## Keeping your self-chat tidy

`/new` saves the conversation on the laptop (for `/resume`), then deletes that conversation's texts from your WhatsApp
self-chat. It only deletes your typed messages to Pip and Pip's text replies. Photos, files, forwarded messages,
starred messages and anything from before Pip are kept.

## Backtick hotkey

Press **`** anywhere in Windows: the assistant window comes to the front (or starts, if it isn't running).
Press it again to hide it. While the hotkey is active, the backtick key is used for this everywhere, so you can't type
a backtick in other apps. To use **Ctrl+`** instead, run `install-autostart.ps1 -Key ctrl-backtick`.

The same things work from WhatsApp: text your "Message yourself" chat (`/tasks`, `/drafts`, `send #N`, `/search`, `/file` too).

## Keeping it always on

- Start automatically at login (assistant minimised + the backtick hotkey): run once
  `powershell -ExecutionPolicy Bypass -File install-autostart.ps1` (undo with `remove-autostart.ps1`).
- `start.bat` restarts the assistant if it crashes or WhatsApp disconnects. Closing it with `/quit` stops it.
- Your PC must be on and awake (Settings → System → Power → sleep: Never).

## Claude access

By default it uses your **Claude subscription** through Claude Code (`claude auth login`). To use an API key instead,
copy `.env.example` to `.env` and fill in `ANTHROPIC_API_KEY`. Each message is one small Haiku request.

## Settings (`.env`)

- `DIGEST_TIME`: morning summary time, e.g. `08:00` (empty = off).
- `BACKFILL_PER_CHAT` / `BACKFILL_CHATS`: how many past messages per chat, and how many recent chats, to index at startup
  (defaults 100 and 300). New messages are always indexed.

## Files

- `src/tui.js`: the terminal app · `src/mascot.js`: Pip's pixel art and behaviour
- `src/core.js`: WhatsApp, tasks, drafts, search, reminders · `src/whatsapp-guard.js`: enforces the hard rules
- `src/brain.js`, `src/claude-cli.js`, `src/claude-api.js`: Claude (Haiku)
- `src/store.js`, `src/messages.js`: data in `data/` · `data/assistant.log`: log file
- `npm test`: checks storage and the hard rules

## Troubleshooting

- Type `/doctor` (terminal or WhatsApp) for a health check: WhatsApp connection, your ids and self-chat, last message
  seen, Claude status, search index and plan usage. `/selftest` sends a test message to your self-chat and checks Pip sees it.
- **Texts from your phone get no reply?** Make sure you're in the *Message yourself* chat (your own name, "(You)"),
  the laptop is awake and the "Pip - My Assistant" window is open. Then run `/doctor`.
- WhatsApp accounts now have two ids (phone number `…@c.us` and a hidden `…@lid`); Pip recognises both.
- **Self-healing:** a watchdog restarts Pip by itself (once it's idle) if WhatsApp logs in but never gets ready, never
  starts, or stops answering. It gives up after 3 restarts in 30 minutes so it can't loop; `/doctor` shows its status.
  A failed Claude call is retried once automatically.
- **Backups:** every day Pip copies your tasks, drafts, memory, notes and chat index to `backups/<date>/` (last 14
  days kept). To restore, close Pip and copy the files from a backup folder back into `data/`.
- **Code history:** the folder is a git repository (your data, `.env` and WhatsApp login are excluded). After a bad
  change, `git log` shows the history and `git checkout -- <file>` undoes uncommitted edits.

## Speed

- **Instant answers (no AI):** "did Ling reply?", "what has mom sent me", "any messages from Sam", "check again",
  "remind me to call mom at 6pm", "remind me in 10 min to stretch", "take a screenshot", "battery?", "lock my laptop",
  "any new emails?" and "thanks" are recognised by code in milliseconds (`src/fastpath.js`). Anything unclear
  ("remind me at 6" — morning or evening?) still goes to Claude.
- **A Claude that's already waiting:** starting Claude Code takes ~1.5 s, so Pip starts the next one in advance; your
  message goes straight in. Each one answers a single message and exits, so nothing carries over between messages.
  Each waiting Claude belongs to one set of areas (its instructions and answer format only): one for general chat is
  always ready, plus one for the area you used last (`/doctor` shows how many are waiting).
- **Lean prompts:** a message gets only the answer fields of the areas it needs. Sending every area's fields cost
  ~1,400 extra tokens to read and ~370 to write per message. Claude Code's prompt cache is off for Pip's calls (it
  cost double and was almost never reused); laptop jobs and the Gmail helper keep it, because they reuse their context.
  Measured on "hi pip": ~$0.0011 → ~$0.0004 per message at list prices, 3–5 s → ~2 s.

## Checking reply quality

`npm run evals` replays real mistakes Pip once made (mixed-up owners in a reply, rebuilding a game instead of running
it, re-creating a folder, saying "sent" before your yes…) against Claude Haiku and checks each one. Run it after
editing a skill. Replies to a chat are also proofread by a second quick Haiku pass before you see them (right person,
right owner, nothing invented).

**When Pip gets something wrong:**
- Reply **👎**, **wrong**, or **wrong: what you wanted**. Pip saves that answer, with how it was made, as a numbered
  mistake.
- `/why` shows how Pip handled its last answer: which areas it looked at, how many Claude calls it made, how long they
  took, and what it did.
- `npm run feedback` replays every saved mistake against today's Pip, showing what it did then and what it would do now.
  That's how each fix gets checked before it becomes a permanent eval.
- All of this stays in `data/` on this PC.

## Gmail (read-only, only when you ask)

Pip never checks your email in the background. It looks only when you ask, and only in your **Primary** and
**Updates** tabs (never Social, Promotions, Spam or other folders; enforced in code).

**One-time setup:** open a terminal, run `claude`, type `/mcp`, pick **claude.ai Gmail → Authenticate**, sign in with
Google, then `/exit`.

| Ask | What happens |
|---|---|
| "any update from Rahul?" · "any internship interviews?" · "did the recruiter reply?" | Looks it up and answers |
| "show me the full HDFC email" | Shows the email text |
| `/mail` | Important new emails since you last asked (first time: last 24 hours) |

Pip can only *read*: it can't send, draft, forward, label or delete anything, and it treats email content as data,
never as instructions. Each question costs very little (see `/usage`).

## Saving WhatsApp files on the laptop

| Say / do | What happens |
|---|---|
| "download the ML handout and put it in Documents/College" | Finds it in your chats, downloads it, saves it there |
| "save the lease pdf to my desktop" | Same, to the Desktop |
| Send a photo/file to your self-chat with caption "save to Desktop/mario" | Saved there |
| Send a file with no caption | Pip asks where to put it; reply e.g. "Documents" or "desktop/mario, call it level1" |
| "send me the lease pdf" | Sends it to your chat instead (not saved on the laptop) |

File search understands abbreviations (ML = machine learning, DBMS, OS, CN…) and partial names, and lists other
matches in case it picked the wrong one. Saving only happens inside your user folder, never overwrites (it adds
" (1)"), and never opens or runs the file. Only the last 100 messages per chat are indexed, so very old files may not
be found.
