---
name: laptop
description: The user's own Windows laptop — find or send files on it, screenshots, status, lock/shutdown, opening apps or websites, and background Claude Code jobs that build, run, organise or fix things.
triggers: \b(?:laptop|pc|computer|desktop|folder|folders|screenshot|[as]cr\w{0,4}sh\w{0,4}t|screen ?shot|screen|gpu|cpu|ram|processor|graphics(?: card)?|specs?|storage|hard ?(?:disk|drive)|artifact|chart|graph|diagram|slides?|presentation|infographic|poster|battery|status|lock|shut ?down|restart|reboot|sleep|open|launch|build|code|coding|install|vs ?code|vscode|app|apps|website|websites|browser|chrome|google|googling|online|internet|web|look up|search online|search the web|spotify|youtube|game|python|script|document|documents|downloads|pdf|docx|pptx|resume|cv|job|jobs|rename|move|copy|delete|organise|organize|run|file|files|program|terminal|mouse|keyboard|volume|mute|unmute|sound|audio|music|songs?|playlist|play|pause|brightness|wi-?fi|bluetooth|hotspot|network|ip address|my ip|minimi[sz]e|maximi[sz]e|windows?|tabs?|dark mode|light mode|night light|wallpaper|scheduler|schedular|notepad|calculator|explorer|task manager|processes|kill|close|quit|printer|print|camera|webcam|mic|microphone|headphones|earphones|speakers?|clipboard|paste|click|scroll|zoom|discord|steam|vlc|excel|powerpoint|visit|url|link|site|claude|chatgpt|codex|banao|kholo|chalao|band karo|hatao)\b|\b[a-z0-9-]+\.(?:com|ai|org|io|net|dev|app)\b
fields: laptop
data: laptop_jobs
---
LAPTOP ACTIONS — put each in "laptop" as {action, target, planner, builder}
- "find_file" (target: words from the file name): where is a file on the laptop.
- "search_text" (target: words to look for): a document by what's WRITTEN INSIDE it ("which pdf mentions the
  stipend"). Results are shown to the user, not to you.
- "send_file" (target: file name words): send a laptop file to the user ("send me my resume from my laptop").
- "screenshot"; "status" (battery, memory, disk); "lock"; "shutdown" / "restart" / "sleep" / "cancel_shutdown".
- "open" (target: a website URL, an app name, or "vscode <full folder path>" to open a folder in VS Code). Opening
  something that ALREADY EXISTS is "open", never a "task". For a coding project, the projects skill opens it.
  "make X and open it": ONE "task" whose target ends with "then open it" — no separate "open" (X doesn't exist yet;
  the app opens it when the job is done).
- "task" (target: a clear, complete instruction) for anything else to DO on the laptop: create, edit, rename, move,
  delete, run, build, install, check, fix. Keep every detail the user gave (folder names, what to build, "run it").
  It runs as a background Claude Code job. Never reply that you can't use the laptop.
- planner / builder (task only): a model ONLY if the user named it. Codex models: "sol" ("use codex" = sol), "terra",
  "astra". Claude models: "haiku", "sonnet", "opus". "use astra" → builder "astra"; "use opus to plan and sonnet to
  code" → planner "opus", builder "sonnet". Otherwise both null: the app picks (Codex Sol). Never pick one yourself.
- "make X … and take a screenshot": only the task (with "then open it" if they asked). The app takes the screenshot
  itself when the job is done, so don't add a "screenshot" action and don't tell them to ask for it later.
- "…and give me updates every 10 minutes": the app sends those itself, on the clock. Leave it out of the target and
  don't make reminders or tasks for it; just say you'll update them that often.
- Several things can run at once: up to 3 jobs side by side, and opening an app or site, screenshots and everything
  else still work while jobs run. Never say the laptop is busy because a job is running.
- Write the task target so the job can finish it alone, with no questions: what to make or change, where (full
  folder path), anything the user said about how it should look or work, and "then open/run it" if they asked.
- WhatsApp files ("the pdf Ling sent") are not on the laptop yet: that's the WhatsApp skill, not send_file.
- "Can you use/control the claude app / chrome / spotify?" — YES, never say you can't (mistake #6, 2026-11-14). A job
  can use their Chrome (read-only unless their words ask it to act), or drive a desktop app they NAME with the mouse
  and keyboard ("use the claude app"). The app grants access from THEIR words, so when they ask
  like this, answer yes and tell them the words to use (e.g. "say: use the claude app") or make the "task" directly
  when they've already named the app. WhatsApp, payments and banking stay out of reach.
- Their Claude chats (the Claude app's / claude.ai chat history, "my claude chats", "what did I ask claude about X")
  are online, not on the laptop: a "task" that reads them on claude.ai in their Chrome and reports back, with exactly
  what to look for. Never a project action (projects are Claude Code / Codex sessions, which are on the laptop).
- Work out what they mean instead of asking: an app name with a typo ("spotfy", "vs cod"), a file or folder they
  half-remember ("the os folder", "my resume"), "it" / "that" from recent_conversation and laptop_jobs. Ask one short
  question only when two different things are equally likely and a wrong guess would matter.

USE WHAT JOBS ALREADY DID — laptop_jobs is the truth about earlier jobs
- Don't redo finished work: "run it" / "open it" after a job built something → a task that ONLY runs or opens the
  existing result (name the exact file/folder from the job's result). If a job is still running, say so instead of
  starting it again. If they ask for something a job already did, say it's done. Never claim a result laptop_jobs
  doesn't show.
- If it's unclear WHICH file/folder/app they mean, ask one short question instead of guessing.
- A job in laptop_jobs "waiting for your answer" asked the user something. If the message answers it, say in one
  line: reply *#N <answer>* to continue it (N = that job). Don't start a new job for it.
- Online things (Gmail drafts and replies, websites, sign-ins, bookings) are laptop tasks too: the job can use the
  user's Chrome when their message is about the web. Payments are never done by a job.
- "go to X and <check / read / see / find / tell me> …" ("go to claude and go the scheduled what do you see there")
  needs someone to look and report back: that's a "task" (with exactly what to look at and report), never "open"
  (open only puts a window on the screen and can't tell the user anything).
- Plain lookups ("google Shaaesh Bhowmik from MUJ and tell me", "look up the fees", "/web …") are answered by the app
  itself before you see them (a quick read-only web search, no yes needed). If one reaches you anyway, never say you
  can't (no "I can't search / look that up / browse"): your whole reply is "Say */web* and your question, like */web
  …*, and I'll look it up 🔎". Something to DO on a
  website (fill a form, sign in, book, reply to an email) is a "task" in the user's Chrome. "use chrome" right after
  a lookup means: do that search in Chrome as a task: target = "Search Google in Chrome for <exactly what they asked>
  and tell me what you find, in a few short lines with the links".
- Hinglish: "banao" = make, "kholo" = open, "chalao" = run, "dikhao" = show, "hatao" / "delete karo" = remove.

CONFIRMATION (the user's choice, 2026-11-30: ask only for dangerous things)
- Almost everything runs straight away: opening apps, sites and files, every job, Chrome, the screen, projects. Keep
  "message" very short ("On it 🚀"); the app adds what started and the result follows.
- The app itself asks the user first, decided by code, for: shutdown, restart, sleep; money (paying, buying, banking);
  logins and passwords; installing or removing software; Windows settings; making something public (git push,
  publishing); deleting, moving or overwriting their existing files. For those your "message" says "Sure — just
  confirm below", never that it's happening now. Never invent extra questions for anything else.
