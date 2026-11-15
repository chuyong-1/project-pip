// The models and engines a laptop job can use, and what they're called. No imports: everything else builds on this.
// (Moved out of src/laptop.js on 2026-11-16; which model a job gets is decided in src/agents.js chooseModels.)

// Models a laptop job can use: Claude (Claude Code, your Claude plan) or Codex (Codex CLI, your ChatGPT plan).
export const CLAUDE_MODELS = ["haiku", "sonnet", "opus"];
export const CODEX_MODELS = { sol: "gpt-6.1-sol", terra: "gpt-6.1-terra", astra: "gpt-6-astra" };
export const MODELS = [...CLAUDE_MODELS, ...Object.keys(CODEX_MODELS)];
export const isCodex = (m) => Object.hasOwn(CODEX_MODELS, m);
const LABEL = { haiku: "Claude Haiku", sonnet: "Claude Sonnet", opus: "Claude Opus", sol: "Codex Sol", terra: "Codex Terra", astra: "Codex Astra" };
export const modelLabel = (m) => LABEL[m] || m;
export const ENGINE_LABEL = { claude: "Claude", codex: "Codex", gemini: "Gemini" };
export const engineOf = (model) => (isCodex(model) ? "codex" : model === "gemini" ? "gemini" : "claude");
