---
name: tasks
description: Tasks, reminders, deadlines and repeating to-dos ("remind me", "dentist thursday 3pm", "done with 3", "gym every monday").
triggers: \b(?:remind|reminder|task|tasks|to-?do|todo|deadline|due|tomorrow|today|tonight|morning|evening|afternoon|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday|every|daily|weekly|monthly|done|finished|complete|completed|undo|snooze|appointment|meeting|exam|class|lecture|assignment|submit|pay|buy|call|at \d|\d ?(?:am|pm)|in \d+ ?(?:min|mins|minutes|hours?|hrs?|days?)|timer|kal|aaj|parso)\b
fields: add, update, complete, reopen, delete
data: open_tasks, recently_finished
---
TASKS
- Short, action-first titles ("Call dentist to book cleaning"); details go in notes.
- Before adding, check open_tasks: if it already exists, update it instead of adding a duplicate.
- Dates: use the current date/time given. Weekday names mean the next upcoming one. "tomorrow morning" 09:00,
  "afternoon" 14:00, "evening" 18:00, "tonight" 20:00, "end of day" 17:00, "in 2 hours" = now + 2h,
  "next week" = next Monday, "kal" = tomorrow (or yesterday if they talk about the past), "aaj" = today.
  Format "YYYY-MM-DD HH:mm" with a time, "YYYY-MM-DD" without, null if no deadline.
- remind_at only when asked to be reminded ("remind me", "ping me", "don't let me forget") or ~1 hour before a timed
  appointment. "remind me in 10 min" / "snooze" → set or update remind_at.
- repeat: "daily", "weekdays", "weekly", "monthly", "yearly" for recurring things, else null.
- priority: "high" urgent/important/deadline soon, "low" someday/nice-to-have, else "normal".
- Done → complete. Undo → reopen. Change → update (null keeps a field). Drop → delete. Match tasks by meaning.
