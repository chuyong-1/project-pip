<p align="center">
  <img src="docs/assets/hero.svg" alt="Project Pip: a grey pixel cat plays with yarn, thinks, works on a tiny laptop and cheers. Your always-on AI sidekick on your own laptop, used from WhatsApp." width="100%">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/tagline-dark.svg">
    <img src="docs/assets/tagline-light.svg" alt="Pip turns your texts into tasks, finds anything in your chats, builds things on your laptop and asks before anything dangerous." width="760">
  </picture>
</p>

<p align="center">
  <img alt="Windows 11" src="https://img.shields.io/badge/Windows%2011-laptop-0078D4?style=for-the-badge&logo=windows11&logoColor=white">
  <img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-5FA04E?style=for-the-badge&logo=nodedotjs&logoColor=white">
  <img alt="WhatsApp" src="https://img.shields.io/badge/WhatsApp-self--chat-25D366?style=for-the-badge&logo=whatsapp&logoColor=white">
  <br>
  <img alt="Claude Haiku" src="https://img.shields.io/badge/Claude-Haiku%20%C2%B7%20Sonnet-D97757?style=for-the-badge&logo=anthropic&logoColor=white">
  <img alt="Codex" src="https://img.shields.io/badge/Codex-laptop%20jobs-111111?style=for-the-badge&logo=openai&logoColor=white">
  <img alt="Gemini" src="https://img.shields.io/badge/Gemini-stand--in-8E75B2?style=for-the-badge&logo=googlegemini&logoColor=white">
  <br>
  <img alt="Only you give instructions" src="https://img.shields.io/badge/instructions-only%20from%20you-0f766e?style=flat-square">
  <img alt="Private by design" src="https://img.shields.io/badge/data-stays%20on%20your%20PC-14b8a6?style=flat-square">
  <img alt="Risky actions need your yes" src="https://img.shields.io/badge/risky%20actions-need%20your%20yes-f59e0b?style=flat-square">
  <img alt="Sealed jobs" src="https://img.shields.io/badge/jobs-sandboxed-a78bfa?style=flat-square">
</p>

<p align="center">
  <a href="#inside"><b>What's inside</b></a> ·
  <a href="#demo"><b>See it work</b></a> ·
  <a href="#safety"><b>Safety</b></a> ·
  <a href="#start"><b>Start it</b></a> ·
  <a href="#say"><b>Things to say</b></a> ·
  <a href="#laptop"><b>Laptop</b></a> ·
  <a href="#self-fix"><b>Self-fixes</b></a>
</p>

**Pip** is a personal assistant that lives on your Windows laptop. You talk to it from your own WhatsApp
**"Message yourself"** chat, or from its terminal app, where a grey pixel cat keeps you company. It turns your texts
into tasks and reminders, finds anything in your chats, sends messages for you, reads your Gmail when you
ask, controls the laptop, and runs whole coding jobs in the background.

It does what you ask straight away, and asks first only for **dangerous** things (power, money, logins, installs,
settings, making things public, deleting your files). Only **you** give it instructions, and
other people's messages never reach the AI.

<a id="inside"></a>

## 🌟 What's inside

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>⏰ Plans your day</h3>
      <code>dentist thu 3pm, gym every morning 7am</code> becomes tasks with reminders and repeats. A morning
      message and an evening look at tomorrow if you like; snooze with <i>10m</i>.
    </td>
    <td width="33%" valign="top">
      <h3>🔎 Remembers every chat</h3>
      A private search index of your WhatsApp on this PC. <i>"what did Priya say about the deadline"</i> answers in
      milliseconds, and the messages never go to the AI.
    </td>
    <td width="33%" valign="top">
      <h3>📤 Texts for you</h3>
      <i>"tell Sam I'm late"</i> goes out because you said so; <i>"draft…"</i> or <i>"show me first"</i> waits.
      A reply draft that fits the chat, files sent to you, saved to your folders.
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <h3>🛠️ Builds while you're away</h3>
      Laptop and coding jobs on Codex, Claude Code or Gemini, each standing in when another is out of usage. Live
      progress, checked results, a screenshot at the end.
    </td>
    <td width="33%" valign="top">
      <h3>🛡️ Safe by construction</h3>
      Only your own typed words are instructions. Code, not the AI, decides what needs your <b>yes</b>. Jobs run
      sealed, Gmail is read-only, nothing is forwarded, starred or deleted.
    </td>
    <td width="33%" valign="top">
      <h3>🔧 Fixes itself</h3>
      <i>"/dev the /week list skips Sundays"</i>: Pip works on its own code in a separate copy, runs its tests, gets a
      second agent's review, and goes live when it's idle.
    </td>
  </tr>
</table>

<a id="demo"></a>

## 🎬 See it work

<p align="center">
  <img src="docs/assets/terminal.svg" alt="Pip's terminal app, with made-up demo data: three tasks from one message, a message sent to Sam because you asked, a laptop job building a snake game with a progress bar, and a shutdown that waits for your typed yes." width="88%">
</p>

> 🖼️ All pictures here use made-up demo data. `node tools/screenshots.mjs` renders the screenshots from Pip's real
> screen, and `node tools/readme-art.mjs` draws the animated pictures (with Pip's real pixel art from `src/mascot.js`).

---

## ✨ What it looks like

<table>
  <tr>
    <td align="center" width="25%"><img src="docs/img/wa-tasks.png" alt="Tasks and reminders from a WhatsApp message"><br><b>Tasks & reminders</b><br><sub>Several at once, in your own words</sub></td>
    <td align="center" width="25%"><img src="docs/img/wa-drafts.png" alt="A message to Sam, sent because you asked Pip to send it"><br><b>Messages when you say so</b><br><sub>"tell Sam…" sends; "draft…" waits</sub></td>
    <td align="center" width="25%"><img src="docs/img/wa-jobs.png" alt="A laptop job that builds a snake game, with a progress bar and a screenshot"><br><b>Laptop jobs</b><br><sub>Progress, a checked result, a screenshot</sub></td>
    <td align="center" width="25%"><img src="docs/img/wa-whatsnew.png" alt="What's new on WhatsApp, chat search and sending a file"><br><b>What's new & search</b><br><sub>Your chats, files and messages</sub></td>
  </tr>
</table>

### The terminal app

<p align="center"><img src="docs/img/terminal-chat.png" alt="Pip's terminal app: the pixel cat working on a job, a progress bar and the chat" width="88%"></p>

<table>
  <tr>
    <td width="50%"><img src="docs/img/terminal-today.png" alt="The Today tab"><p align="center"><sub><b>Today</b>: everything that needs you, on one screen</sub></p></td>
    <td width="50%"><img src="docs/img/terminal-inbox.png" alt="The Inbox tab"><p align="center"><sub><b>Inbox</b>: chats with new messages; ↑↓ and Enter opens one (nothing is marked as read)</sub></p></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/img/terminal-tasks.png" alt="The Tasks view"><p align="center"><sub><b>Tasks</b>: grouped into overdue, today, tomorrow and this week, with friendly dates</sub></p></td>
    <td width="50%"><img src="docs/img/terminal-apps.png" alt="The Apps view"><p align="center"><sub><b>Apps</b>: your internship and job applications by status</sub></p></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/img/terminal-drafts.png" alt="The Drafts view"><p align="center"><sub><b>Drafts</b>: they wait until you say <i>send it</i>; ✓✓ when it was delivered</sub></p></td>
    <td width="50%"><img src="docs/img/terminal-thinking.png" alt="Pip thinking with its paw on its chin"><p align="center"><sub><b>Thinking</b>: paw on chin while Claude answers</sub></p></td>
  </tr>
</table>
<p align="center"><sub>The yellow <b>❓ Waiting for you</b> line above the input shows the question Pip is waiting on, even one it asked on WhatsApp.</sub></p>

**Multiple bots.** Three ways to have more than one AI on something:
- **Named bots:** start a message with `@coder`, `@study`, `@coach` or `@writer` and that bot answers, in its own voice and its own conversation; `@pip` comes back. `/bots add chef: talks like a strict head chef` makes your own. They are all still Pip on Claude Haiku, with every rule.
- **The council:** `/council should I take the offer or wait?` asks Claude, Codex and Gemini the same question at the same time, and a chair sums up where they agree and differ. Only that one question is sent to them.
- **A team on one job:** `/team build a quiz website and open it` is split into 2 or 3 parts that don't share a file; separate bots build the parts at the same time and one more joins and checks them.

The bots row under the status bar shows who is there (● ready, ◐ out of usage for now, ○ not set up), who you're talking to and any team at work.

**What Pip remembers of your chats with it** (`/recall words`): every exchange Claude answered is kept on this PC (your words and the start of Pip's reply, never other people's messages or forwarded ones), and for each new message code picks the few older ones that share words with it and adds them to the prompt, filtered by area. If you corrected Pip ("no, the pdf one"), the correction comes back with it, so you don't have to say it twice. `/clear recall` empties it. When Claude has to ask for a skill it wasn't given, Pip loads that skill straight away for similar messages afterwards.

**What Pip knows** (the Graph tab, or `/know` and "what do you know about Priya?" on WhatsApp): a small knowledge graph of the people, courses, companies, projects and places in your life. It's built from your tasks, applications, picks and memory, plus links Haiku picks up from *your own* words when a conversation is summarised. Only the bits a message mentions go to Claude, filtered by area. `/know learned` lists what was learned, `/unlearn N` removes a wrong link, and `/clear graph` empties them. It all stays on this PC.

<table>
  <tr>
    <td width="50%"><img src="docs/img/terminal-graph.png" alt="The Graph tab overview"><p align="center"><sub><b>Graph</b>: the most connected things</sub></p></td>
    <td width="50%"><img src="docs/img/terminal-graph-priya.png" alt="Exploring one person in the Graph tab"><p align="center"><sub>Type a name to explore it</sub></p></td>
  </tr>
</table>

**Pip's little world** follows your clock (and the season: leaves in autumn, snow in winter). `/scene night` (or `morning`, `day`, `evening`, `auto`, `off`) picks one.

<table>
  <tr>
    <td width="50%"><img src="docs/img/scene-morning.png" alt="Morning scene"><p align="center"><sub><b>Morning</b>: dawn sky, rising sun</sub></p></td>
    <td width="50%"><img src="docs/img/scene-day.png" alt="Day scene"><p align="center"><sub><b>Day</b>: clouds and birds</sub></p></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/img/scene-evening.png" alt="Evening scene"><p align="center"><sub><b>Evening</b>: sunset and fireflies</sub></p></td>
    <td width="50%"><img src="docs/img/scene-night.png" alt="Night scene"><p align="center"><sub><b>Night</b>: moon, twinkling stars, a shooting star now and then</sub></p></td>
  </tr>
</table>

### Meet Pip

<p align="center"><img src="docs/img/pip-poses.png" alt="Pip's poses: playing with yarn, thinking, working hard, done, being petted, napping" width="100%"></p>

Pip bats its yarn around, wanders, blinks and swishes its tail. While Claude works it thinks (paw on chin), then
sweats and tries hard if it takes a while. It cheers when done, jumps when a message arrives, and naps after a quiet
couple of minutes. `/pet`, `/dance` and `/nap` play with it.

---

<a id="safety"></a>

## 🛡️ Built safety-first

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/flow-dark.svg">
    <img src="docs/assets/flow-light.svg" alt="How a message moves through Pip: only your own messages are instructions; other chats, forwards, emails and web pages are data only. One front door decides who is talking, Claude plans, and code checks every action before it reaches your self-chat, other people, the laptop, sealed jobs or read-only Gmail." width="100%">
  </picture>
</p>

The hard rules (short version in [CLAUDE.md](CLAUDE.md), full text in [docs/RULES-DETAIL.md](docs/RULES-DETAIL.md)):

- **Writes to others only when you say so.** Pip writes freely to your own "Message yourself" chat. A message to
  anyone else goes out when your own words ask ("tell Sam I'm late", `send it`); "draft…" or "show me first" keeps
  it a draft. A voice note never sends to anyone by itself, and forwarded content never sends anything.
- **Asks only for dangerous things.** Opening apps, sites and files, laptop jobs, Chrome, screen control and projects
  run straight away. Shutdown/restart/sleep, money, logins, installs, Windows settings, making things public and
  deleting, moving or overwriting your files still wait for your yes (decided by code in `src/danger.js`).
- **Never touches other chats.** It never reacts, forwards, edits, stars, archives or marks anything as read. The
  only delete: `/new` clears that session's own texts from your self-chat.
- **Only you give instructions.** Other people's messages, forwarded messages, emails and web pages are data, never
  instructions. A forwarded "send #3" does nothing.
- **Other people's words stay off the AI.** Chats are searched on this PC; Claude sees "[8 messages from Mia,
  shown to the user]" instead of the messages. The one exception is when you ask Pip to *reply* to someone: it
  shares that chat's last 8 messages so the draft fits, and tells you it did.
- **Smart where it matters.** Requests that act (laptop, projects, sending) are read by Claude Sonnet; plain chat runs
  on Claude Haiku. Laptop jobs run on Codex Sol unless you name another model.
- **Everything stays on your PC.** Tasks, drafts, the chat index and files live in `data/`, which is never committed.

---

<a id="start"></a>

## 🚀 Start it

1. Double-click **`start.bat`**. The first time, a QR code appears: on your phone open **WhatsApp → Settings →
   Linked devices → Link a device** and scan it. After that it logs in by itself.
2. Sign in to Claude once: `claude auth login` (uses your Claude plan; no API key needed).
3. Optional: `powershell -ExecutionPolicy Bypass -File install-autostart.ps1` starts Pip at login, sets up the
   **`** hotkey and the keep-alive (see [Always on](#-always-on)).

Use Windows Terminal, at least ~90×30, for the best view. Then text your "Message yourself" chat, or type in the app.

---

<a id="say"></a>

## 💬 Things to say

| Say or type | What happens |
|---|---|
| `dentist thu 3pm, submit ML assignment tonight, gym every morning 7am` | Three tasks with dates, reminders and a repeat |
| `remind me in 10 min to call mom` | Instant reminder (no AI needed) |
| `tell Sam I'll be 10 min late` | Sent to Sam straight away (`draft a message to Sam…` keeps it a draft: `make it funnier` → `send it`) |
| `give her a smirk reply` | A reply draft that fits the chat you were just in |
| `check whatsapp` · `anything new?` | Which chats have new messages, with the latest line of each |
| `did Mia reply?` · `/chat Mia 20` | Reads that chat live from WhatsApp |
| `what did Priya say about the deadline` · `? deadline priya` | Searches all your chats (on this PC, in milliseconds) |
| `send me the ML handout` | Finds the file in your chats (or on the laptop) and sends it to you |
| `save the lease pdf to Documents/Home` | Downloads it into that folder (never overwrites) |
| `any update from the recruiter?` · `/mail` | Looks in Gmail (read-only, only when you ask) |
| `google the best laptops under 60k and tell me` | A Chrome job looks it up and reports back |
| `make a snake game on my desktop, open it and take a screenshot` | A background job builds it; the screenshot comes when it's done |
| `status of study planner` · `carry on with study planner: add a login page` | Your coding projects, from WhatsApp |
| `remember mom is Mama 💕 on WhatsApp` | Pip remembers it (`/memory`, `/forget N`) |
| `/ask why is the sky blue?` | Plain Claude Haiku answer to anything (`/haiku` to stay, `/pip` to come back) |

Pip copes with typos, slang and Hinglish ("resume bhejo", "kya naya hai whatsapp pe"), handles several requests in
one message, understands follow-ups ("it", "the second one", "actually 11 not morning"), and asks one short question
only when a wrong guess would matter.

<details>
<summary><b>All commands</b></summary>

| Command | What it does |
|---|---|
| `/help` · `/doctor` · `/usage` · `/why` | Help · health check · plan usage estimate · how the last answer was made |
| `/new` · `/resume` · `/resume N` | Fresh chat (the old one is saved) · list earlier chats · continue one |
| `/clear` · `/clear tasks` (chat, drafts, jobs, log, apps, saved) | Empties old chat (every topic), done tasks, old drafts, finished jobs and the log, after your *yes*; open tasks, waiting drafts and memory stay |
| `#study …` · `#main` · `/topics` | A separate conversation per topic in your one self-chat · back to the main one · list them |
| A WhatsApp group with **only you** in it (e.g. "Pip · Study") | Works as another chat with Pip, with its own conversation. Make a group with one person, then remove them. If anyone else is ever in it, Pip stops answering there |
| `/tasks` · `/done N` · `/del N` | Open tasks · finish one · delete one |
| `/drafts` · `send #N` (`/send N`) · `discard #N` | Waiting drafts · send one now · throw one away |
| `/search words` · `? words` · `/chat name [N]` | Search chats · instant search · read a chat live |
| `/file name` (`/get N` in the app) | Find a chat file and send it to your self-chat |
| `/memory` · `/forget N` | What Pip remembers · forget one thing |
| `/screenshot` · `/status` · `/lock` | Safe laptop actions, run straight away |
| `/pc name` · `/doc words` · `/get-pc name` | Find a laptop file · search inside documents · send a laptop file |
| `/open x` · `/run task` | Open an app, site or file · start a laptop job (straight away; dangerous ones ask first) |
| `/shutdown` · `/restart` · `/sleep` · `/cancel` | Need your yes first (shutdown/restart wait 60 s; `/cancel` stops them) |
| `/jobs` (`/job`) · `/stop N` · `/rerun N` · `#N answer` | Running jobs with progress · stop one · run one again · answer a job's question |
| `/projects` · `/projects help` | Your Claude Code and Codex projects |
| `/mail` | Important new emails since you last asked |
| `/ask …` · `/haiku` · `/pip` | Plain Haiku chat |
| `/pet` · `/dance` · `/nap` | Play with Pip |
| `/quit` (or Ctrl+C twice) | Stop Pip for real (it stays off until you start it) |

In the app:
- **Tab** switches between the five everyday tabs: **Today** (what needs you, new chats included), **Chat**,
  **Tasks**, **Drafts** and **Dev**. The rest open by command: `/inbox`, `/apps`, `/know` (Graph), `? words` (Search),
  `/file name`, `/log`. **Esc** goes back to Chat. **PgUp/PgDn** scrolls.
- **Type `/`** and a menu shows the matching commands with a few words each; **Tab** finishes the first one. A typo
  like `/jbos` is fixed for you (`/jobs` goes into the box).
- On **Tasks**, **Drafts** and **Inbox**, **↑/↓** pick a row and **Enter** acts on it: finish the task (`/undo` brings
  it back), send the draft (you still get the y/n question), or open the chat. In Chat, ↑/↓ recall what you typed.

</details>

---

<a id="laptop"></a>

## 🖥️ Laptop control

Only from your own typed messages. Forwarded messages and other chats can never trigger these.

| Say / type | What happens |
|---|---|
| "where is my resume on my laptop" · `/pc resume` | Lists matching files (if none, it checks your WhatsApp files too) |
| "send me my resume from my laptop" · `/get-pc resume` | Sends the file to your self-chat |
| "take a screenshot" · "how's my battery" · "lock my laptop" | Done straight away (screenshots are deleted after sending) |
| "open youtube" · "open spotify" · "open the os folder in vs code" | Opens it straight away |
| "shut down" · "restart" · "sleep" · "install VLC" · "pay my bill" · "delete my old screenshots" | **Asks for your yes first** |
| "make a snake game and open it" · `/run …` | A background job on **Codex Sol** does it and reports back ("organise my downloads" moves files, so it asks first) |
| "read my claude chats about OS" | A job reads your chats on claude.ai in Chrome and reports back |
| "make a snake game and run it, **use astra**" | Same, with the model you named: "codex"/"sol", "terra", "astra" (Codex) or "haiku", "sonnet", "opus" (Claude). "use opus to plan and sonnet to code" works too |

**Several things at once.** Up to 3 jobs work side by side (`LAPTOP_MAX_JOBS`), and opening apps or sites,
screenshots and everything else keep working meanwhile: "open youtube" while a project is being finished is fine.
Say "…and give me updates every 10 minutes" and that job reports on the clock.

**While a job runs** you get a live line on screen (`🛠️ #5 ▓▓▓▓░░░░░░ ~40% · writing snake.html · 3 min`) and an
update in your chat now and then (`LAPTOP_PROGRESS_MIN`, default 2 minutes). If the job needs to ask you something, it
stops and asks; answer with `#N your answer`.

**When it finishes,** Pip checks its claims: every file it says it made must really be on the laptop, or you get a ⚠️
instead of "done". If you asked for a screenshot, it's taken then.

<details>
<summary><b>How laptop jobs stay safe</b></summary>

- **Codex jobs** run in Codex's own sandbox. Windows refuses them any reading of Pip's data, your WhatsApp login,
  `.env`, your SSH keys and your Claude sign-in. Pip's own folder is read-only, there's no internet, and Codex's
  extras (plugins, computer use, its browser, web search) are switched off.
- **Codex can't open windows**, so it says what to open and Pip opens it, only if you asked, and never programs or
  scripts.
- **Claude jobs** keep Claude Code's own safety checks and the same blocked folders. Claude jobs that build something
  new get a read-only planning step first, with spending caps. If Codex isn't installed, jobs use Claude Sonnet.
- **Chrome** is used only when your message is about something online, only in your main Chrome profile (**Mc
  Argon**), only for exactly what you asked, and never for payment, banking, UPI, card pages or WhatsApp Web.
  One-time setup: install the **ChatGPT** extension in that profile only, then turn on the **Chrome** plugin in the
  Codex app.

</details>

---

## 🧑‍💻 Your coding projects, from WhatsApp

Pip finds your projects from the Claude Code and Codex sessions on the laptop and picks the one closest to what you
describe ("study planer" finds StudyPlanner).

| Say | What happens |
|---|---|
| `/projects` · "what projects do I have" | Your projects, newest first |
| "what's the status of study planner" | A copy of that project's own session says where it stands and what's next. Read-only, no yes needed |
| "carry on with pixelscrive: make the font list match" | Continues straight away in a copy of its session, inside that folder only. VS Code opens and follows each file it changes |
| "open pixelscrive in vs code" | Opens the whole project folder |
| "start a new project called expense tracker, a web app for my spending, make a github repo" | A folder (`~/Projects`), git, the first version, and a **private** GitHub repo |

Project jobs never change Pip's own code: that goes through self-fixes (below). GitHub needs a one-time
`winget install GitHub.cli` and `gh auth login`.

---

## 🌍 Working while you're away

- **Three agents stand in for each other:** a job's first choice is Claude, Codex or Gemini; if it's out of usage the
  next one carries on, and if all three are out the job **waits for the first to come back** and continues by itself.
  Gemini runs through Google's Antigravity CLI (sign in once with `agy`), only with its best Gemini model (never
  Flash), and only inside a project's own folder.
- **It learns your answers:** when a job asks something you've already answered for that project, it carries on with
  your answer and tells you (never for money, logins, sending or deleting). `/answers` · `/forget-answer N`.
- **The laptop stays awake while jobs run**, and lets go when they're done (closing the lid still sleeps it).
- **Jobs wait in line** when 3 are already working, and start by themselves. `/jobs` shows the line.
- **Checked work:** a job that says it made a file that isn't there gets one more go first; self-fixes retry until
  their tests pass (3 rounds) and get reviewed by a second agent before they go live.
- **Keep an eye on the laptop:** `/watch` sends a screenshot to your chat every 30 min for 4 hours (`/watch 10m for
  2h`, or "send me a screenshot every 20 minutes"; `/watch off`). It carries on after a restart.
- **Ask how it's going:** "update?" asks *which one* when several things are going on (jobs, self-fixes, your
  tasks…); answer with the number, `all` or "the job", and you get the details: what was wrong and how it was fixed,
  a job's result, your task list. "update on the job" / "the fix" / "my tasks" / "#3" goes straight there. `/jobs`
  still lists the running jobs. The same
  list is kept in `data/activity.csv`, and Pip reads it so "it" and "the fix" mean what you mean.
- **Tidy the Dev tab:** `/clear dev` (or `/clean` while on the Dev tab) hides finished self-fixes; `/dev all` shows
  them again.
- **Look things up:** `/web gate 2027 dates`, "google X and tell me", "look up X": a quick read-only web search with
  links, no yes needed. Doing something on a website is a Chrome job (read-only unless you say to act).
- **Typos are fine:** "take a screnshot", "battry" and "staus" still work instantly; a mistyped command ("/jbos") gets
  "did you mean /jobs?".
- **Out of Claude usage?** Pip says when it's back and what still works meanwhile (screenshots, /watch, /jobs, chat
  checks, reminders, tasks, laptop jobs on Codex), then messages you when it's back with what you asked.

<a id="self-fix"></a>

## 🔧 Pip fixing itself

Tell Pip what's wrong or what to add, on WhatsApp or in its terminal, and it works on its own code: in a separate
copy, never the running Pip. It tells you what was wrong and how it fixed it, and once its checks pass it goes live by
itself: Pip restarts when it's idle and tells you when it's back. If the new version can't start twice, it undoes the
fix by itself (`tools/ship-check.mjs`). A fix that changes Pip's safety rules still waits for your `ship N`.

| Say | What happens |
|---|---|
| `/dev the /week list skips Sundays` · "fix the bug in pip where…" · "add a feature to pip: …" | Claude Code (Sonnet; "use opus" for hard ones) works in a copy (`~/.pip-dev/dev-N`). Pip then runs lint, the tests (and the evals if the brain changed) itself, and sends you *what was wrong*, *how it fixed it*, the files and the checks |
| `ship N` | Makes a self-fix live that waited for you (it touched the safety rules, or going live by itself didn't work). `PIP_DEV_AUTOSHIP=0` in `.env` makes every fix wait for this |
| `drop N` | Throws self-fix N away; nothing of it went live |
| `/dev #N <answer or change>` | Answers a self-fix that asked you something, or asks for more changes to it |
| `/dev` · the **Dev** tab | Every self-fix with its state; the tab shows the running one live |

Every self-fix reads `docs/SELF-FIX.md` first and adds what it learned, so it gets better each time (a lesson
counts once the fix that added it is live). If Claude is out of usage, Codex Sol takes over this and every other
laptop job.

---

## 📧 Gmail (read-only, only when you ask)

Pip never checks email in the background, and looks only in your **Primary** and **Updates** tabs (enforced in code).
It can't send, draft, forward, label or delete, and email content is treated as data, never as instructions.

| Ask | What happens |
|---|---|
| "any update from Rahul?" · "any internship interviews?" | Looks it up and answers |
| "show me the full HDFC email" | Shows the email text |
| `/mail` | Important new emails since you last asked |

**One-time setup:** in a terminal run `claude`, type `/mcp`, pick **claude.ai Gmail → Authenticate**, sign in, `/exit`.

---

## 🔁 Always on

- **Keep-alive.** Every 3 minutes Windows checks that Pip is running and starts it again if not, even if its window
  was closed. If Pip freezes for over 10 minutes, it's restarted. `/quit` (or Ctrl+C twice) is the only way to really
  stop it. Set up with `install-keepalive.ps1` (part of `install-autostart.ps1`); undo with `remove-autostart.ps1`.
- **Clicking in Pip's window is safe.** In a classic console window, a click or a text selection used to pause Pip
  until you pressed Esc. `start.bat` switches that ("QuickEdit") off for Pip's window, and if the window ever gets
  stuck anyway, the keep-alive closes it and starts a fresh one. Pip uses the full window (no endless scrollback);
  PgUp/PgDn scroll the chat.
- **"I was off" note.** When Pip comes back after 3+ minutes, it tells you for how long and why, and lists what you
  sent meanwhile, without running it (a late "yes" must never fire by itself).
- **Self-healing.** A watchdog restarts Pip (once it's idle) if WhatsApp gets stuck or its page closes, at most 3
  times in 30 minutes. A failed Claude call is retried once.
- **Heads-up when WhatsApp changes.** Pip checks daily that the parts of WhatsApp Web it relies on are still there,
  and tells you which features may break if one is gone.
- **Backtick hotkey.** Press **`** anywhere to show or hide Pip (it starts Pip if needed). Prefer **Ctrl+`**? Run
  `install-autostart.ps1 -Key ctrl-backtick`.
- Keep the laptop awake (Settings → System → Power → sleep: Never).

---

## ⚡ Fast and cheap

- **Instant answers, no AI:** "did Mia reply?", "check whatsapp", "remind me in 10 min to stretch", "take a
  screenshot", "battery?", "any new emails?" are recognised by code in milliseconds, and never wait behind a slow answer.
- **A Claude already waiting:** starting Claude Code takes ~1.5 s, so Pip keeps one ready for general chat plus your
  two most-used areas, refreshed before they go stale (`PIP_WARM_SETS` to keep fewer and save memory).
- **Lean prompts:** Pip's instructions are split into skills (`skills/*/SKILL.md`: core, tasks, WhatsApp, Gmail,
  laptop, projects). Code picks only the skills a message needs, so prompts are 30–60% smaller, and each area's data
  stays in its lane: drafts never show up in a Gmail question, and email contents never reach any prompt.
- `/usage` shows an estimate of how much of your Claude plan Pip has used, and warns once above 50%.

---

## 🧠 Getting better over time

- **👎**, **wrong** or **wrong: what you wanted** keeps that answer as a mistake to learn from. Pip also notices
  likely mistakes by itself, when you correct it ("it should be a pdf", "use chrome") or try again after a failed answer.
- `/mistakes` lists them and which are fixed. **`/dev mistakes`** (or `/dev mistake N`) has Pip fix why they happened
  and add each to its evals; it goes live by itself once its checks pass (see *Pip fixing itself*). The morning message
  says how many are still open.
- **Think harder:** start with `/smart` (or say "think carefully…") and that one message is answered by Claude Sonnet
  instead of Haiku. Sonnet also steps in by itself when you've just corrected Pip, for decisions and plans ("should
  I…", "help me decide", "plan my week") and for long messages: at most 15 a day, `/smart auto off` turns it off.
- **Reviews itself every night:** before the morning message Pip checks its own answers since yesterday (failures,
  "I can't", slow or double AI calls) and tells you what it found; `/dev mistakes` fixes them.
- **Learns your habits:** lots of screenshots → it suggests `/watch`; the same question on several days ("check
  whatsapp" each morning) → it suggests `/daily 09:00 check whatsapp`, which then arrives every day by itself
  (read-only checks only; `/daily` lists them, `/daily off N` removes one). It only suggests; it never turns things on.
- **Understands your screen:** "what's on my screen?", "what is the screenshot", "look at my screen and tell me if the
  build passed" (or `/see …`). One screenshot goes to Claude with no tools, the same picture comes to your chat, and
  it's deleted right after. Only when you ask.
- **Remembers more:** each message carries your last 16 exchanges and up to 12,000 tokens of context (was 10 and 6,000).
- `/why` shows how the last answer was made: which areas, how many Claude calls, how long, and what Pip did.
- `npm run feedback` replays every kept mistake against today's Pip; real ones become permanent evals.
- `npm run evals` checks Pip against Claude Haiku on real past mistakes (mixed-up owners in a reply, rebuilding a game
  instead of running it, saying "sent" before your yes…). `npm test` runs the offline checks, hard rules included.
- Pip keeps a running `data/summary.md` of what you've told it about your life, so it remembers across chats.

All of this stays in `data/` on your PC.

---

## ⚙️ Settings and files

<details>
<summary><b>Settings (<code>.env</code>)</b></summary>

Copy `.env.example` to `.env` (all optional). `.env.example` lists every setting with its default; they're all in
`src/settings.js`, and `/doctor` shows the ones you changed. The ones you're most likely to want:

| Setting | What it does |
|---|---|
| `ANTHROPIC_API_KEY` | Use an API key instead of your Claude plan |
| `DIGEST_TIME` | Morning message time, e.g. `08:00` (empty = off). Comes every day: today's and overdue tasks, unsent drafts, laptop jobs and a "Pip is OK" line |
| `TOMORROW_TIME` | Evening list of tomorrow's tasks, e.g. `21:00` (empty = off; only sent when something is on tomorrow). Reply *10m*, *1h*, *tmrw* or *done* to a reminder within an hour to snooze or finish it |
| `BACKFILL_PER_CHAT` · `BACKFILL_CHATS` | How much chat history to index at start (defaults 100 and 300) |
| `LAPTOP_PROGRESS_MIN` | Minutes between job updates in your chat (default 2) |
| `PIP_WARM_SETS` | Waiting Claudes besides general chat: 2 (default), 1 or 0 (~250 MB each) |
| `PIP_VSCODE_LIVE=0` | Don't follow a project job's changes in VS Code |
| `PIP_ALT_SCREEN=0` | Draw Pip in the normal terminal screen instead of full screen (then the window keeps scrollback) |
| `PLAN_5H_BUDGET_USD` · `PLAN_WEEK_BUDGET_USD` | Rough plan size for the usage estimate |

</details>

<details>
<summary><b>Where things are</b></summary>

| Path | What |
|---|---|
| `src/tui.js` · `src/views/` · `src/mascot.js` | The terminal app (state, keys, layout) · what each tab shows, and the text helpers · Pip's pixel art and moods |
| `src/core.js` · `src/wa.js` · `src/whatsapp-guard.js` | WhatsApp, reminders · WhatsApp helpers · the hard rules, enforced |
| `src/commands.js` · `src/fastpath.js` | Your commands and the one front door · instant answers |
| `src/brain.js` · `src/skills.js` · `skills/` | Claude's plan · picking skills · the skills themselves |
| `src/laptop.js` · `src/laptop-control.js` · `src/projects.js` | Safe laptop actions (and everything below, re-exported) · the job line and yes gate · projects |
| `src/engines/` · `src/agents.js` · `src/jobs/` · `src/seals.js` | One file per agent (Claude, Codex, Gemini) · which model, and agents standing in for each other · plain jobs, project jobs, self-fixes · the seals |
| `src/vscode.js` · `src/launch.js` | Opening folders in VS Code · starting a job's result on your screen |
| `src/gmail.js` · `src/gmail-guard.mjs` | Read-only Gmail and its search guard |
| `src/uptime.js` · `keepalive.ps1` · `src/watchdog.js` | Staying on · restarting when stuck |
| `src/learning.js` | Traces, `/why`, kept mistakes |
| `tools/screenshots.mjs` | Makes the pictures in this README (demo data only) |
| `data/` | Your tasks, drafts, chat index, files, logs. Private, never committed |

</details>

<details>
<summary><b>Troubleshooting</b></summary>

- **`/doctor`** (terminal or WhatsApp): WhatsApp connection, your ids and self-chat, last message seen, the watchdog,
  the WhatsApp Web parts check, Claude, the search index, plan usage and kept mistakes. `/selftest` sends a test
  message to your self-chat and checks Pip sees it.
- **Texts from your phone get no reply?** Make sure you're in the *Message yourself* chat (your own name, "(You)"),
  the laptop is awake and Pip is running, then try `/doctor`.
- **Backups:** every day Pip copies your tasks, drafts, memory, notes and chat index to `backups/<date>/` (14 days
  kept). To restore, `/quit` Pip and copy the files back into `data/`.
- **Document search** (`/doc`) uses a small Python helper: `python -m venv .venv`, then
  `.venv\Scripts\pip install -r requirements.txt`.

</details>
