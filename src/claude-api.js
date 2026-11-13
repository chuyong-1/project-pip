// API-key mode (only used when ANTHROPIC_API_KEY is set in .env). HARD RULE: cheapest model only, except one message
// you ask Pip to think harder about (CLAUDE.md rule 3: Sonnet).
import Anthropic from "@anthropic-ai/sdk";
import { record } from "./usage.js";

const MODEL = "claude-haiku-5-5";
const MODELS = { haiku: MODEL, sonnet: "claude-sonnet-5-5" };
let client = null;

// Structured plan (JSON matching `schema`).
export async function askViaApi(system, prompt, schema, { model = "haiku" } = {}) {
  client ??= new Anthropic();
  const response = await client.messages.create({
    model: MODELS[model] || MODEL,
    max_tokens: 16000,
    system,
    output_config: { effort: "medium", format: { type: "json_schema", schema } },
    messages: [{ role: "user", content: prompt }],
  });
  record({ usage: response.usage });
  if (response.stop_reason === "refusal") return { ...empty(), message: "Sorry, I can't help with that one." };
  const text = response.content.find((b) => b.type === "text")?.text;
  if (!text) throw new Error(`No answer from Claude (stop reason: ${response.stop_reason})`);
  return JSON.parse(text);
}

// Plain text answer (normal Claude Haiku chat).
export async function askPlainViaApi(system, prompt) {
  client ??= new Anthropic();
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 16000,
    system,
    output_config: { effort: "medium" },
    messages: [{ role: "user", content: prompt }],
  });
  record({ usage: response.usage });
  if (response.stop_reason === "refusal") return "Sorry, I can't help with that one.";
  return response.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
}

const empty = () => ({ message: "", add: [], update: [], complete: [], reopen: [], delete: [], drafts: [], edit_drafts: [], discard_drafts: [], send_drafts: [], laptop: [], remember: [], facts: [], forget: [], search: null, read_chat: null, find_file: null, mail_question: null, save_file: null });
