// Small pieces every kind of laptop job uses: the originality rule for its prompt, and the lines of its report.
import { ENGINE_LABEL, modelLabel } from "../engines/models.js";
import { switchText, waitText } from "../agents.js";

export const ORIGINALITY = `If the owner asks for something "like" or "similar to" an existing commercial game, app or character
(e.g. a Mario-style platformer), make an ORIGINAL one in the same genre: original name, hero, enemies, art, levels and
music. Do not copy the existing game's name, characters, sprites, music or level layouts.`;

export const money = (n) => `$${n.toFixed(2)}`;
export const clipText = (s, n) => (s.length > n ? s.slice(0, n) + "…" : s);

// For a report: what it cost and who did it; and the messages when another agent takes over or all are out.
export const billFor = (b) => (b.engine === "claude" ? `cost ≈ ${money(b.cost)}` : b.engine === "gemini" ? "on your Google plan" : "on your ChatGPT plan");
export const whoFor = (b, model) => (b.switched ? `${ENGINE_LABEL[b.engine]}, standing in for ${modelLabel(model)}` : modelLabel(model));
export const agentHooks = (job, onUpdate) => ({
  onSwitch: (from, to) => onUpdate(switchText(job, from, to)),
  onWait: (until, engines = null) => {
    job.state = `waiting for ${engines?.length === 1 ? ENGINE_LABEL[engines[0]] : "Claude, Codex or Gemini"} until ${new Date(until).toTimeString().slice(0, 5)}`;
    onUpdate(waitText(job, until, engines));
  },
});
