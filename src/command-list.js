// The commands you can type in Pip's screen, with a few words each. Used for the menu that appears when you type "/"
// (Tab completes the first match) and for "did you mean …?" on a mistyped command. No AI involved.
// arg: true = the command takes something after it, so completing it adds a space.
export const COMMANDS = [
  { cmd: "/today", desc: "what matters today, at a glance" },
  { cmd: "/inbox", desc: "chats with new WhatsApp messages" },
  { cmd: "/tasks", desc: "your open tasks" },
  { cmd: "/week", desc: "the next 7 days" },
  { cmd: "/done", desc: "finish a task: /done 3", arg: true },
  { cmd: "/del", desc: "delete a task: /del 3", arg: true },
  { cmd: "/remove", desc: "remove a task: /remove task 1", arg: true },
  { cmd: "/undo", desc: "bring back the task you just finished here" },
  { cmd: "/copy", desc: "copy Pip's last reply · /copy 2 · /copy me · /copy all" },
  { cmd: "/drafts", desc: "messages waiting for your yes" },
  { cmd: "/send", desc: "send a draft now: /send 2", arg: true },
  { cmd: "/discard", desc: "throw a draft away: /discard 2", arg: true },
  { cmd: "/chat", desc: "read a chat live: /chat Sam", arg: true },
  { cmd: "/search", desc: "search all your chats: /search deadline", arg: true },
  { cmd: "/file", desc: "find a file people sent: /file lease", arg: true },
  { cmd: "/get", desc: "fetch a found file: /get 1", arg: true },
  { cmd: "/mail", desc: "important new emails" },
  { cmd: "/cal", desc: "your calendar today and tomorrow (/cal week, /cal <question>)" },
  { cmd: "/apps", desc: "your internship applications" },
  { cmd: "/jobs", desc: "laptop jobs running now" },
  { cmd: "/line", desc: "jobs kept from before a restart: /line go, /line drop", arg: true },
  { cmd: "/stop", desc: "stop a job: /stop 5", arg: true },
  { cmd: "/rerun", desc: "run a job again: /rerun 5", arg: true },
  { cmd: "/run", desc: "do something on the laptop (asks first)", arg: true },
  { cmd: "/open", desc: "open an app or site (asks first)", arg: true },
  { cmd: "/daily", desc: "a read-only check every day: /daily 9:00 check whatsapp", arg: true },
  { cmd: "/web", desc: "look something up online: /web gate 2027 dates", arg: true },
  { cmd: "/watch", desc: "a screenshot every 30 min (/watch 10m for 2h · /watch off)", arg: true },
  { cmd: "/screenshot", desc: "screenshot to your chat" },
  { cmd: "/status", desc: "battery, memory, disk" },
  { cmd: "/lock", desc: "lock the laptop" },
  { cmd: "/pc", desc: "find a file on the laptop: /pc resume", arg: true },
  { cmd: "/doc", desc: "search inside documents: /doc stipend", arg: true },
  { cmd: "/get-pc", desc: "send a laptop file to your chat", arg: true },
  { cmd: "/projects", desc: "your coding projects" },
  { cmd: "/dev", desc: "fix or improve Pip itself: /dev the /week list skips Sundays", arg: true },
  { cmd: "/ship", desc: "make a self-fix live: /ship 2", arg: true },
  { cmd: "/drop", desc: "throw a self-fix away: /drop 2", arg: true },
  { cmd: "/mistakes", desc: "mistakes Pip saved, and which are fixed" },
  { cmd: "/answers", desc: "answers Pip reuses when a job asks again" },
  { cmd: "/forget-answer", desc: "stop reusing one: /forget-answer 2", arg: true },
  { cmd: "/smart", desc: "think harder (Claude Sonnet) for one message: /smart …", arg: true },
  { cmd: "/topics", desc: "your conversations (#study, #work…)" },
  { cmd: "/new", desc: "fresh chat (the old one is saved)" },
  { cmd: "/resume", desc: "earlier chats" },
  { cmd: "/clean", desc: "wipe the chat now (saved for /resume)" },
  { cmd: "/clear", desc: "clear what a tab shows (/clear whatsapp: my old texts)" },
  { cmd: "/memory", desc: "what Pip remembers" },
  { cmd: "/forget", desc: "forget one thing: /forget 2", arg: true },
  { cmd: "/know", desc: "explore what Pip knows: /know Priya", arg: true },
  { cmd: "/bots", desc: "your named bots: @coder, @study, @coach, @writer" },
  { cmd: "/council", desc: "Claude, Codex and Gemini answer one question: /council should I…", arg: true },
  { cmd: "/team", desc: "several bots on one job: /team build a quiz site", arg: true },
  { cmd: "/recall", desc: "find something in earlier chats: /recall os notes", arg: true },
  { cmd: "/picks", desc: "choices Pip remembers" },
  { cmd: "/quiet", desc: "fewer extra messages" },
  { cmd: "/ask", desc: "plain Claude Haiku answer: /ask why is the sky blue", arg: true },
  { cmd: "/haiku", desc: "stay in plain Haiku chat (/pip to come back)" },
  { cmd: "/pip", desc: "back to Pip from Haiku chat" },
  { cmd: "/why", desc: "how the last answer was made" },
  { cmd: "/usage", desc: "how much of your Claude and Codex plans is used (/usage tools: what Pip learned about its models)" },
  { cmd: "/doctor", desc: "health check" },
  { cmd: "/matrix", desc: "practice run in a fake WhatsApp (/matrix last: the report)" },
  { cmd: "/crew", desc: "nightcrew: self-fixes too big for a quick fix, worked on overnight (/crew #N, /crew now)" },
  { cmd: "/scene", desc: "Pip's background: day, night, auto, off", arg: true },
  { cmd: "/pet", desc: "pet Pip" },
  { cmd: "/help", desc: "the short list" },
  { cmd: "/quit", desc: "stop Pip (it stays off)" },
];

// What to show while you're typing a command: "/dr" → [/drafts …]. Nothing once you've typed a space (you're on the
// command's own words by then) or when it isn't a command.
export function commandMenu(text, max = 5) {
  const t = String(text || "");
  if (!/^\/[\w-]*$/.test(t)) return [];
  const q = t.toLowerCase();
  const starts = COMMANDS.filter((c) => c.cmd.startsWith(q));
  const inside = q.length > 2 ? COMMANDS.filter((c) => !c.cmd.startsWith(q) && c.cmd.includes(q.slice(1))) : [];
  return [...starts, ...inside].slice(0, max);
}

// Edit distance, small and plain (for typos like /jbos → /jobs).
function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length];
}

// The closest real command to a mistyped one, or null when nothing is close.
export function suggestCommand(word) {
  const w = String(word || "").toLowerCase();
  if (!w.startsWith("/") || w.length < 3) return null;
  let best = null;
  for (const c of COMMANDS) {
    const d = c.cmd.startsWith(w) || w.startsWith(c.cmd) ? 1 : distance(w, c.cmd);
    if (d <= 2 && (!best || d < best.d)) best = { cmd: c.cmd, d };
  }
  return best && best.cmd !== w ? best.cmd : null;
}

// Real commands that aren't in the menu (short forms, the pet, power…): never "corrected" into something else.
const UNLISTED = ["/battery", "/cancel", "/delete", "/rm", "/exit", "/job", "/files", "/log", "/graph", "/nap", "/dance", "/selftest", "/think", "/unlearn", "/unpick", "/unquiet", "/shutdown", "/restart", "/sleep", "/unwatch"];
const KNOWN = new Set([...COMMANDS.map((c) => c.cmd), ...UNLISTED]);

// A message whose first word is a mistyped command ("/jbos", "/tsks 3"): "did you mean …?", so it doesn't go to the
// AI as a question (WhatsApp, 2026-11-12; the terminal shows the same hint as you type). Never runs the guess:
// a wrong guess could be "/drop". null when the word is a real command or nothing is close.
export function typoReply(text) {
  const word = String(text || "").trim().split(/\s+/)[0].toLowerCase();
  if (!/^\/[a-z][a-z-]{1,20}$/.test(word) || KNOWN.has(word)) return null;
  let best = null;
  for (const k of KNOWN) {
    const d = distance(word, k);
    if (d <= (k.length >= 5 ? 2 : 1) && (!best || d < best.d)) best = { k, d };
  }
  const s = best?.k;
  if (!s) return null;
  const desc = COMMANDS.find((c) => c.cmd === s)?.desc;
  return `🤔 There's no *${word}*. Did you mean *${s}*${desc ? ` (${desc})` : ""}?`;
}
