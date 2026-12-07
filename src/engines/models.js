// The models and engines a laptop job can use, and what they're called. Only Node's own imports: everything else
// builds on this. (Moved out of src/laptop.js on 2026-11-16; which model a job gets is decided in src/agents.js
// chooseModels, with the learning router in src/router.js.)
import fs from "fs";
import os from "os";
import path from "path";

// Models a laptop job can use: Claude (Claude Code, your Claude plan) or Codex (Codex CLI, your ChatGPT plan).
export const CLAUDE_MODELS = ["haiku", "sonnet", "opus"];
// Codex families and the names they had on 2026-12-07, used when Codex's own model list can't be read.
export const CODEX_FALLBACK = { sol: "gpt-6.1-sol", terra: "gpt-6.1-terra", astra: "gpt-6-astra" };
export const EFFORTS = ["low", "medium", "high", "xhigh"];

// The newest listed model of each family in Codex's own model list (~/.codex/models_cache.json, which the Codex app
// keeps up to date), so jobs never stay on an old model (2026-12-07: Pip still used gpt-6.1-sol and gpt-6-astra while
// gpt-6.2-sol and gpt-6.2-astra were out). → { models: { sol: "gpt-…" … }, efforts: { sol: ["low", …] … } }
export function newestCodexModels(cachePath = path.join(os.homedir(), ".codex", "models_cache.json")) {
  const models = { ...CODEX_FALLBACK };
  const efforts = {};
  let list = [];
  try {
    list = JSON.parse(fs.readFileSync(cachePath, "utf8")).models || [];
  } catch {}
  const best = {};
  for (const m of Array.isArray(list) ? list : []) {
    const hit = m?.visibility === "list" && typeof m.slug === "string" && m.slug.match(/^gpt-(\d+(?:\.\d+)*)-(sol|terra|astra)$/i);
    if (!hit) continue;
    const family = hit[2].toLowerCase();
    const version = hit[1].split(".").map(Number);
    const old = best[family];
    if (old && compareVersions(version, old.version) <= 0) continue;
    best[family] = { version, slug: m.slug, levels: m.supported_reasoning_levels };
  }
  for (const [family, b] of Object.entries(best)) {
    models[family] = b.slug;
    const levels = Array.isArray(b.levels) ? b.levels.map((l) => (typeof l === "string" ? l : l?.effort)).filter(Boolean) : [];
    if (levels.length) efforts[family] = levels;
  }
  return { models, efforts };
}

function compareVersions(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d;
  }
  return 0;
}

const found = newestCodexModels();
export const CODEX_MODELS = found.models;
// The reasoning efforts a family's model accepts (Codex's list), else the usual four.
export const codexEfforts = (family) => found.efforts[family] || EFFORTS;
export const MODELS = [...CLAUDE_MODELS, ...Object.keys(CODEX_MODELS)];
export const isCodex = (m) => Object.hasOwn(CODEX_MODELS, m);
const LABEL = { haiku: "Claude Haiku", sonnet: "Claude Sonnet", opus: "Claude Opus", sol: "Codex Sol", terra: "Codex Terra", astra: "Codex Astra" };
export const modelLabel = (m) => LABEL[m] || m;
export const ENGINE_LABEL = { claude: "Claude", codex: "Codex", gemini: "Gemini" };
export const engineOf = (model) => (isCodex(model) ? "codex" : model === "gemini" ? "gemini" : "claude");
