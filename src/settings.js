// Every setting Pip reads from the environment (or .env), in one place: its name, default and what it does. Read
// with setting("NAME"), which reads the value fresh each time (so a test or .env can change it) and falls back to the
// default when it's missing or makes no sense. test/settings.test.js checks that every one Pip's code reads is listed
// here and that .env.example only names real ones; /doctor shows the ones you changed. (2026-12-04: there were ~50,
// read in 25 files with their defaults written at each place; one in .env.example didn't exist any more.)
//
// kinds: number (a positive number; zero: true allows 0), on (on unless "0"), off (off unless "1"),
// text (empty: true keeps "" as "turned off"), choice (one of choices).
import os from "os";
import path from "path";

export const SETTINGS = {
  // ---- Claude ----
  ANTHROPIC_API_KEY: { kind: "text", default: "", about: "empty: Claude through your subscription (claude auth login); a key: the API" },
  PIP_EFFORT: { kind: "choice", choices: ["low", "medium", "high"], default: "medium", about: "how hard Haiku thinks before answering" },
  PIP_ACTION_SONNET: { kind: "on", default: true, about: "messages that act get Sonnet (0: Haiku for everything)" },
  PIP_PROMPT_CACHE: { kind: "choice", choices: ["0", "1", "5m"], default: "5m", about: "0 off, 1 Claude Code's default, else a 5-minute cache" },
  PIP_WARM_SETS: { kind: "number", zero: true, default: 2, about: "Claudes kept started for the next message (0–2)" },
  CONTEXT_BUDGET_TOKENS: { kind: "number", default: 12000, about: "how much conversation goes with each message" },
  CLAUDE_TIMEOUT_MS: { kind: "number", default: 90_000, about: "a chat answer gives up after this" },
  CLAUDE_PATH: { kind: "text", default: "", about: "where claude.exe is (empty: found by itself)" },
  PLAN_5H_BUDGET_USD: { kind: "number", default: 4, about: "your plan's 5-hour budget, for the usage estimate" },
  PLAN_WEEK_BUDGET_USD: { kind: "number", default: 40, about: "your plan's weekly budget, for the usage estimate" },

  // ---- WhatsApp and the day ----
  BACKFILL_PER_CHAT: { kind: "number", zero: true, default: 100, about: "past messages per chat indexed at start" },
  BACKFILL_CHATS: { kind: "number", zero: true, default: 300, about: "how many chats are indexed at start" },
  DIGEST_TIME: { kind: "text", empty: true, default: "08:00", about: "the morning summary (24h; empty: off)" },
  TOMORROW_TIME: { kind: "text", empty: true, default: "21:00", about: "the evening list for tomorrow (24h; empty: off)" },
  PIP_QUEUE_STUCK_MS: { kind: "number", default: 10 * 60_000, about: "a message waiting longer than this counts as stuck" },
  PIP_VOICE: { kind: "on", default: true, about: "your voice notes are transcribed on this PC" },
  PIP_VOICE_MODEL: { kind: "text", default: "base", about: "the faster-whisper model for voice notes" },
  PIP_CALENDAR: { kind: "on", default: true, about: "your Google Calendar: questions, /cal, and adding events you say yes to" },
  PIP_CAL_MORNING: { kind: "on", default: true, about: "today's calendar events in the morning message" },

  // ---- laptop jobs ----
  LAPTOP_DEFAULT_MODEL: { kind: "text", default: "sol", about: "the model jobs use when you don't name one" },
  LAPTOP_PLAN_BUDGET_USD: { kind: "number", default: 1, about: "spending cap for a job's planning step" },
  LAPTOP_BUILD_BUDGET_USD: { kind: "number", default: 0, about: "spending cap for a job's building step (0: $3 with Sonnet/Opus, $0.25 with Haiku)" },
  LAPTOP_MAX_JOBS: { kind: "number", default: 3, about: "jobs running at the same time (1–6)" },
  LAPTOP_PROGRESS_MIN: { kind: "number", default: 2, about: "minutes between a job's progress lines" },
  PIP_KEEP_AWAKE: { kind: "on", default: true, about: "Windows stays awake while jobs run" },
  PIP_CHROME_EXT_CHECK: { kind: "on", default: true, about: "check the Chrome extension before a Chrome job" },
  PIP_VSCODE_LIVE: { kind: "on", default: true, about: "project jobs open in VS Code and show changed files live" },
  CODEX_PATH: { kind: "text", default: "", about: "where codex is (empty: found by itself)" },
  AGY_EXE: { kind: "text", default: "", about: "where the Antigravity CLI is, for Gemini (empty: found by itself)" },
  PIP_GEMINI: { kind: "on", default: true, about: "Gemini can stand in for Claude and Codex" },
  PIP_GEMINI_MODEL: { kind: "text", default: "", about: "a Gemini model to use (empty: the best main-line one)" },
  PIP_ROUTER: { kind: "on", default: true, about: "Pip picks the Codex model and effort for a job you name no model for, learning from earlier jobs" },
  NIGHTCREW_HOME: { kind: "text", default: "", about: "where Pip and nightcrew share what they learned about models (empty: ~/.nightcrew)" },
  PIP_CODEX_WAIT_PCT: { kind: "number", default: 85, about: "jobs from the line and self-fixes wait for Codex's 5-hour reset above this % used" },

  // ---- Pip improving itself ----
  PIP_OWN_FOLDER: { kind: "text", default: () => path.join(os.homedir(), "Desktop", "my personal"), about: "Pip's own folder" },
  PIP_DEV_ROOT: { kind: "text", default: () => path.join(os.homedir(), ".pip-dev"), about: "where self-fix copies are made" },
  PIP_DEV_AUTOSHIP: { kind: "on", default: true, about: "a self-fix that passes everything ships by itself (safety files still wait)" },
  PIP_DEV_REVIEW: { kind: "on", default: true, about: "a different agent reviews each self-fix" },
  PIP_DEV_PARALLEL: { kind: "on", default: true, about: "reviewers run at the same time" },
  PIP_DEV_ROUNDS: { kind: "number", default: 3, about: "fix-and-check rounds for a self-fix" },
  PIP_DEV_BUDGET_USD: { kind: "number", default: 5, about: "spending cap for a self-fix" },
  PIP_MATRIX: { kind: "on", default: true, about: "the nightly 03:30 practice run in the fake WhatsApp; /matrix still works when off" },
  PIP_MATRIX_SCENARIOS: { kind: "number", default: 40, about: "most simulated steps per run" },
  PIP_MATRIX_USD: { kind: "number", default: 0.6, about: "estimated spending cap for one run" },
  PIP_MATRIX_FIXES: { kind: "number", zero: true, default: 2, about: "most new findings a night that start a self-fix by themselves" },
  PIP_CREW: { kind: "on", default: true, about: "self-fixes too big for a quick fix go to nightcrew at night (/crew)" },
  PIP_CREW_DIR: { kind: "text", default: () => path.join(os.homedir(), "Desktop", "nightcrew"), about: "where nightcrew is" },
  PIP_CREW_USD: { kind: "number", default: 3, about: "Claude spending cap for one nightcrew run" },
  PIP_MATRIX_AUTOFIX: { kind: "on", default: true, about: "0 leaves findings for /dev mistakes" },

  // ---- the terminal ----
  PIP_CONFIRM_MINUTES: { kind: "number", default: 15, about: "an unanswered y/n gives up after this" },
  PIP_ALT_SCREEN: { kind: "on", default: true, about: "Pip draws full screen" },
  PIP_MOUSE: { kind: "on", default: true, about: "the mouse wheel scrolls" },
  PIP_DEMO: { kind: "off", default: false, about: "leave your real projects out of the knowledge graph (for screenshots)" },

  // ---- for tests and Pip itself, not for you to set ----
  ASSISTANT_DATA_DIR: { kind: "text", default: "", internal: true, about: "the data folder (tests use a temporary one)" },
  ASSISTANT_BACKUP_DIR: { kind: "text", default: "", internal: true, about: "the backups folder" },
  PIP_REAL_ACTIONS: { kind: "off", default: false, internal: true, about: "a live test may really open things" },
  PIP_WATCHDOG_SPEEDUP: { kind: "number", default: 1, internal: true, about: "tests run the watchdog's clock faster" },
  PIP_GUARD_HOME: { kind: "text", default: "", internal: true, about: "set by Pip for the job guard hook" },
  PIP_GUARD_OWN: { kind: "text", default: "", internal: true, about: "set by Pip for the job guard hook" },
  PIP_TEST_JOBS: { kind: "number", default: 4, internal: true, about: "test files run at the same time (tools/run-tests.mjs)" },
};

// Windows and Node's own; read but not Pip's settings.
export const SYSTEM = new Set(["LOCALAPPDATA", "APPDATA", "NODE_ENV", "USERPROFILE", "PATH",
  "ASSISTANT_MATRIX_CHILD", // set by the Matrix in its own simulation process (src/matrix/launch.js), never by you
]);

const defaultOf = (s) => (typeof s.default === "function" ? s.default() : s.default);

// The value of a setting, read now.
export function setting(name) {
  const s = SETTINGS[name];
  if (!s) throw new Error(`Unknown setting ${name}: add it to SETTINGS in src/settings.js`);
  const raw = process.env[name];
  if (s.kind === "on") return raw !== "0";
  if (s.kind === "off") return raw === "1";
  if (raw == null) return defaultOf(s);
  if (s.kind === "number") {
    const n = Number(raw);
    return raw.trim() !== "" && Number.isFinite(n) && (n > 0 || (s.zero && n === 0)) ? n : defaultOf(s);
  }
  if (s.kind === "choice") return s.choices.includes(raw) ? raw : defaultOf(s);
  const t = raw.trim();
  return t || s.empty ? t : defaultOf(s);
}

// The settings you changed from their defaults (for /doctor), never the API key's value.
export function changedSettings() {
  const out = [];
  for (const [name, s] of Object.entries(SETTINGS)) {
    if (s.internal || process.env[name] == null) continue;
    const v = setting(name);
    if (v === defaultOf(s)) continue;
    out.push({ name, value: name === "ANTHROPIC_API_KEY" ? "(set)" : v, about: s.about });
  }
  return out;
}
