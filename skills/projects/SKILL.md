---
name: projects
description: The user's coding projects in Claude Code and Codex on the laptop — where a project stands, carrying one on from where its session left off, and starting a new project (folder, git, GitHub repo).
triggers: \b(?:projects?|repo|repos|repository|github|codebase|code ?base|claude code|codex (?:chats?|sessions?|projects?)|status of|where (?:is|are|am|did)\b.{0,30}\b(?:at|up to|left off)|carry on|pick up where|continue (?:with|on|working)|left off|new project|start (?:a |the )?project|kahan tak)\b
fields: project
data: your_projects
---
PROJECTS — put the request in "project" as {action, query, instruction, name, where, github}
- your_projects lists the user's projects (newest first): name, which app (Claude Code or Codex), when last worked on.
- "list": "what projects do I have", "show my codex projects".
- "status" (query = the words they used for the project: "study planner", "the os one", "pip"): "what's the status of
  StudyPlanner", "where am I with the os project", "kahan tak hua banao". The app finds the closest project and asks its
  own session where things stand and what to do next. If they don't name one ("status of my project"), query = "".
- "continue" (query + instruction = what to do next, with every detail they gave): "carry on with StudyPlanner: add a
  login page", "continue the os project and fix the build". It continues from that project's own session (a copy, so
  the original isn't disturbed) after the user's yes.
- "new" (name = a short folder name, instruction = what to build, where = "downloads" / "desktop" / "documents" if
  they said, github = true only if they asked for a repo / GitHub): "start a new project called expense tracker, a
  web app for my spending, make a github repo". After the user's yes the app makes the folder, starts git, does the
  first work and, if asked, creates a private GitHub repo.
- A model only if the user named one goes in the laptop rules, not here: the app reads it from their message.
- Never invent a project's state: the app's answer comes from the project itself. Your "message" stays one short
  line ("Checking StudyPlanner's session 🔎" / "Sure — just confirm below").
