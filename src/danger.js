// Which laptop actions still need your yes (owner's choice on 2026-11-30: "ask for permissions on dangerous tasks
// only"; asked which actions should still need a yes, they picked "Shutdown, restart, sleep" and "Money, logins,
// installs", and then "Ask before deleting"). Everything else (opening apps, sites and files, laptop jobs, Chrome,
// screen control, project work, self-fixes, teams) runs straight away. Decided by code, never by the AI.
// Pure: no imports from the rest of Pip. A safety file (src/dev.js): a self-fix that changes it waits for "ship N".
//
// The words checked are the task Pip was given (and, when there is one, your own message). The job itself gets the
// same list as rules (DANGER_RULES), so a step that turns dangerous halfway through stops and asks you (QUESTION:).

export const POWER = new Set(["shutdown", "restart", "sleep"]);

// Money: paying, buying, banking, cards, wallets.
const MONEY = /\b(?:pay(?:ing|ment|ments)?|paid|buy(?:ing)?|purchas(?:e|ing)|check ?out|checkout|place (?:an |the )?order|add to cart|upi|g ?pay|google pay|phone ?pe|paytm|paypal|razorpay|stripe|net ?banking|bank(?:ing)?|credit card|debit card|card (?:number|details)|cvv|send money|transfer (?:money|funds|₹|rs)|wallet|invest(?:ing|ment)?|crypto|subscribe to (?:a |the )?(?:paid|premium|pro) plan)\b/i;
// Logins: signing in, passwords, one-time codes, new accounts.
// Building one ("add a login page", "a sign-up form") is code, not signing in.
const UI = "(?![\\s-]+(?:page|screen|form|button|system|feature|flow|component|modal|ui|route|api|endpoint|field)s?\\b)";
const LOGIN = new RegExp(`\\b(?:log ?in(?:to)?${UI}|sign[ -]?in(?:to)?${UI}|sign[ -]?up${UI}|login${UI}|passwords?${UI}|passcodes?|pin code|otp|2fa|two[- ]factor|verification code|credentials?|create (?:an |a new )?account|reset (?:my |the )?password)\\b`, "i");
// Installing or removing software. A coding project's own packages ("npm install", "pip install -r") are part of
// building it, not installing software on the laptop.
const INSTALL = /\b(?:(?<!(?:npm|pnpm|yarn|pip|pip3|uv|poetry|bun|cargo)\s)(?:un|re)?install(?:s|ing|ed|er)?\b|winget|chocolatey|choco install|\.msi\b|setup\.exe|npm (?:i|install) -g|driver update|update (?:my |the )?drivers?|windows update)/i;
// Windows and system settings.
const SETTINGS = /\b(?:windows settings|system settings|control panel|registry|regedit|group policy|firewall|defender|antivirus|bios|uac|startup apps|environment variables?|power plan|ms-settings:|services\.msc|format (?:the |my )?(?:drive|disk|usb)|partition|bitlocker|disable (?:the )?(?:security|updates))\b/i;
// Making something public.
const PUBLIC = /\b(?:git push|push (?:it |the code |my code |the changes )?(?:to github|to (?:the )?remote|to origin|upstream)|npm publish|publish (?:it|the|my)|deploy(?:ing)? (?:it|to)|make (?:it|the repo|my repo) public|public (?:repo|repository)|post (?:it |this )?(?:on|to) (?:twitter|x|linkedin|instagram|facebook|reddit))\b/i;
// Deleting, overwriting or moving files that are already there (making new files and editing a job's own work is fine).
const DELETE = /\b(?:delet(?:e|es|ing)|erase|wipe|remove|trash|overwrit(?:e|ing)|replace|move|mov(?:es|ing)|organi[sz]e|sort(?:ing)?|renam(?:e|ing)|clean(?:[\s-]?up)?|clear out|declutter|empty)\b[^.!?\n]{0,40}?\b(?:files?|folders?|photos?|pictures?|images?|videos?|pdfs?|documents?|docs|downloads|desktop|everything|all of (?:it|them)|duplicates|screenshots|recycle bin|drive|directory|directories)\b/i;
const DELETE_CMD = /\b(?:rm -rf|rmdir|del \/|Remove-Item|format [a-z]:)/i;

// Opening these is the same as installing or changing settings.
const OPEN_DANGER = /(?:^|[\\/\s"'])(?:[^\\/]*(?:setup|install|installer|uninstall|updater)[^\\/]*\.(?:exe|msi)|[^\\/]+\.msi)\b|^ms-settings:|\b(?:control(?:\.exe)? panel|regedit|gpedit|services\.msc|diskmgmt|secpol|taskschd)\b/i;

const KINDS = [
  [MONEY, "money"],
  [LOGIN, "a login"],
  [INSTALL, "installing or removing software"],
  [SETTINGS, "Windows settings"],
  [PUBLIC, "making something public"],
  [DELETE, "deleting, moving or overwriting your files"],
  [DELETE_CMD, "deleting your files"],
];

// The reason an action needs your yes (a few words, shown in the question), or null when it can run straight away.
// action: a laptop action ("open", "task", "project", "team", "dev", "shutdown"…); target: what it was given;
// said: your own message, when there is one. A self-fix only changes a copy of Pip, so it never needs one here.
export function needsYes(action, target = "", { said = "" } = {}) {
  if (POWER.has(action)) return action === "sleep" ? "putting the laptop to sleep" : `a ${action}`;
  if (action === "dev") return null;
  const t = String(target || "");
  if (action === "open") return OPEN_DANGER.test(t.trim()) ? "installing or changing settings" : MONEY.test(t) ? "money" : null;
  const words = `${t}\n${String(said || "")}`;
  for (const [re, why] of KINDS) if (re.test(words)) return why;
  return null;
}

// Messages to other people go out straight away when YOUR OWN words ask to send one (owner's choice on 2026-11-30:
// "Send without asking"). Decided by code from what you typed, never by the AI and never for forwarded content.
// "draft …", "don't send", "show me first", "what should I reply" keep it a draft that waits for your "send it".
const SEND_WORDS = /\b(?:tell|message|msg|text|whatsapp|send|reply|respond|wish|ask|inform|ping|say (?:to|that|hi|hello|sorry|thanks|thank you)|let\s+(?:\S+\s+){1,3}know)\b/i;
// A question about a chat ("what did Ling say?", "did Sam reply?", "has mom texted?") is reading, not sending.
const QUESTION = /^(?:what|did|has|have|had|when|who|whom|where|why|how|is|are|was|were|any|do|does|which|can you see|check)\b|\?\s*$/i;
const KEEP_DRAFT = /\b(?:draft|don[’']?t send|do not send|not send|show (?:it to )?me (?:it )?first|let me (?:see|check|review|read)|before (?:you )?send|i[’']?ll send|suggest|ideas?|options?|how (?:should|do|can|would) i|what (?:should|can|do|could) i (?:say|reply|text|write|send))\b/i;
export function wantsSendNow(said) {
  const t = String(said || "");
  return SEND_WORDS.test(t) && !KEEP_DRAFT.test(t) && !QUESTION.test(t.trim()) && !LATER.test(t);
}
// "remind me to text mom", "tell Sam tomorrow …", "message her at 6pm": for later, not now. Pip makes the reminder
// and any message waits as a draft. A time inside the message itself ("ask him if he's free tonight", "tell Sam I'll
// be there at 6pm") is part of what to say: only a time right after the person counts.
const WHEN = "(?:later|tomorrow|tmrw|tonight|in the (?:morning|evening)|this (?:evening|afternoon|weekend)|next (?:week|month|\\w+day)|on \\w+day|at \\d{1,2}(?::\\d{2})?\\s*(?:am|pm)?|in \\d+\\s*(?:min|mins|minutes?|hours?|hrs?|h))";
const LATER = new RegExp(`\\b(?:remind(?:er|ers)?|schedule|every (?:day|morning|evening|night|week|\\w+day))\\b|\\b(?:tell|message|msg|text|whatsapp|send|reply to|wish|ask|inform|ping)\\s+(?:\\S+\\s+){0,2}?${WHEN}\\b`, "i");

// Every job gets these as rules: the steps that still need the owner, even halfway through a job that is allowed.
export const DANGER_RULES = `WHAT STILL NEEDS THE OWNER (owner's choice, 2026-11-30): you may open apps, sites and files, make and edit files,
build and run code, and use the browser or screen as the task asks, without asking. But STOP and ask (a QUESTION: line,
then end) before you: delete, move or rename a file or folder that existed before this job, or replace one with
something else entirely (editing code or a document as the task asks is fine, and files you made in this job are yours
to change); install, update or uninstall software or drivers (a project's own packages are fine);
change Windows or system settings, the registry, the firewall or start-up items; pay, buy, check out or open a bank,
wallet, UPI or card page; sign in, sign up, or type a password or code; push code or make anything public. Shut down,
restart and sleep are never yours to do.`;
