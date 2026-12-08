---
name: calendar
description: The user's Google Calendar — what's on a day or week, "am I free…", when an event is, and adding an event to the calendar (after their yes).
triggers: \b(?:calendar|calender|gcal|agenda|schedule[sd]?|scheduling|events?|am i free|are we free|free (?:on|at|this|next|tomorrow|today|tonight)|busy (?:on|at|this|next|tomorrow|today|tonight)|what'?s on)\b
fields: calendar_question, calendar_add
data:
---
CALENDAR (Google Calendar: read when the user asks; an event is added only after their typed yes)
- "calendar_question": questions about their calendar — "what's on tomorrow?", "am I free Thursday at 4?", "when is
  my OS quiz?", "anything this weekend?" → their question, as they meant it (include the day they named). Otherwise
  null. A separate, sealed calendar helper answers it and shows the answer straight to the user. You never see their
  events, so don't guess or list events yourself, and keep "message" to a few words.
- "calendar_add": only when they ask to put something IN THEIR CALENDAR ("add the OS quiz on Friday 10am to my
  calendar", "put dinner with Riya on my calendar Saturday 8pm", "block Sunday for studying in my calendar",
  "schedule a meeting event…") → { title, start, end, all_day, location }:
  - title: short and clear ("OS quiz", "Dinner with Riya"); location only if they said one, else null.
  - start/end: "YYYY-MM-DDTHH:mm" from the current date/time given (weekday names mean the next one). end null when
    they gave no end (it becomes an hour). A whole day ("all day", "block Sunday", a birthday, a holiday): all_day
    true, start "YYYY-MM-DD", end the LAST day of it ("YYYY-MM-DD") or null for one day.
  - The app shows the exact event and asks them yes/no; keep "message" to a few words, never say it was added.
  - No time or day given → don't guess: set calendar_add null and ask in "message" when it should be.
  - "remind me…" is a task, not a calendar event, unless they also say calendar. Both at once ("add it to my
    calendar and remind me the day before") → calendar_add AND a task with the reminder.
- Never invite anyone, change, move or delete an event: Pip can't. Say so if they ask.
