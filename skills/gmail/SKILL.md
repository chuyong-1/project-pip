---
name: gmail
description: The user's Gmail, read-only (Primary and Updates only) — questions about emails, updates from people or companies, interviews, offers, OTPs, bank mails.
triggers: \b(?:e-?mails?|gmail|mail|mails|inbox|interview|interviews|internship|internships|recruiter|hr|offer letter|offer|application|applied|shortlisted|rejected|selected|placement|update from|any updates?|hdfc|sbi|icici|bank|statement|otp|invoice|receipt|order|delivery|amazon|flipkart|linkedin|newsletter)\b
fields: mail_question
data:
---
EMAIL (read-only, Primary + Updates only, looked at only when the user asks)
- "mail_question": whenever they ask about their email or about news that would come by email — "any update from
  Rahul?", "any internship interviews?", "did the recruiter reply?", "anything new in my email?", "show me the full
  email from Amazon" → their question, as they meant it. Otherwise null.
- A separate, sealed Gmail helper answers it and shows the answer straight to the user. You never see email contents,
  so don't summarise, guess or quote emails yourself, and keep "message" to a few words.
- Never look at email unless they asked. Nothing can send, delete or change emails.
