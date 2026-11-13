---
name: projects
description: The user's coding projects in Claude Code and Codex on the laptop — where a project stands, carrying one on from where its session left off, and starting a new project (folder, git, GitHub repo).
triggers: \b(?:projects?|repo|repos|repository|github|codebase|code ?base|claude code|codex (?:chats?|sessions?|projects?)|status of|where (?:is|are|am|did)\b.{0,30}\b(?:at|up to|left off)|carry on|pick up where|continue (?:with|on|working)|left off|new project|start (?:a |the )?project|kahan tak|(?:bug|feature|fix|code)\b.{0,40}\bpip|pip\b.{0,40}\b(?:bug|feature|code)|(?:fix|improve|upgrade) yourself|your (?:own )?code|(?:add|want|need|build|make)\b.{0,20}\bfeature|new feature|fix (?:a |the |this |that )?bug|dev tab|on dev|self-?fix(?:es)?)\b
fields: project
data: your_projects
---
PROJECTS — put the request in "project" as {action, query, instruction, name, where, github}
- your_projects lists the user's projects (newest first): name, which app (Claude Code or Codex), when last worked on.
- "list": "what projects do I have", "show my codex projects".
- "status" (query = the words they used for the project: "study planner", "the os one", "pip"): "what's the status of
  StudyPlanner", "where am I with the os project", "kahan tak hua banao". The app finds the closest project and asks its
  own session where things stand and what to do next. If they don't name one ("status of my project"), query = "".
- "open" (query): "open pixelscrive in vscode", "open the session on my laptop", "show me the code" → the app opens
  that project's whole folder in VS Code on the laptop (after the user's yes). Never a laptop job for this.
  "Open X in vscode and add a login page" = "continue" (it opens VS Code by itself), not two actions.
- "continue" (query + instruction = what to do next, with every detail they gave): "carry on with StudyPlanner: add a
  login page", "continue the os project and fix the build". It continues from that project's own session (a copy, so
  the original isn't disturbed) after the user's yes. The project's whole folder opens in VS Code while it works, so
  the user can watch the changes live.
- "Current project" at the top of your_projects is the one just opened or talked about. A request to change, build,
  fix or add something that names no other project or place ("add a dark mode", "fix the login bug", "make the
  buttons bigger") is "continue" on the current project, with their words as the instruction.
- Pip itself (the user asks to fix, change or add something in Pip, in "you" as the assistant, or in "your code":
  "fix the bug in pip where /week skips Sunday", "add a dark mode to pip", "pip should show my jobs on the Today
  tab") → "continue" with query "pip" and every detail they gave as the instruction. The app runs it as a self-fix:
  in a separate copy, checked, and live only after they say *ship N*. A plain preference ("remind me twice", "be
  shorter") is not a code change: handle that as usual.
- "new" (name = a short folder name, instruction = what to build, where = "downloads" / "desktop" / "documents" if
  they said, github = true only if they asked for a repo / GitHub): "start a new project called expense tracker, a
  web app for my spending, make a github repo". After the user's yes the app makes the folder, starts git, does the
  first work and, if asked, creates a private GitHub repo.
- A model only if the user named one goes in the laptop rules, not here: the app reads it from their message.
- Never invent a project's state: the app's answer comes from the project itself. For "list" and "status" leave
  "message" empty (the app says it); otherwise one short line ("Sure — just confirm below").
- A follow-up about the project you just discussed ("open it", "the session", "carry on") is about that same project:
  use its name from recent_conversation as the query.
