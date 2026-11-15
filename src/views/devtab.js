// The Dev view.
import * as dev from "../dev.js";
import { L, block, hhmm, TEAL } from "./text.js";

// The Dev tab: Pip's self-fixes (src/dev.js). Live progress of a running one, then each fix with what was wrong,
// how it was fixed, its checks and what you can do next. Built from data/dev.json and the running jobs.
export const DEV_COLOR = { "ready to ship": "#22c55e", "waiting for your answer": "#fbbf24", "tests failed": "#ef4444", failed: "#ef4444", "rolled back": "#f59e0b", working: TEAL, shipping: TEAL };
export function devLines(data, width, jobs = []) {
  const d = data.dev || { items: [], lessons: 0 };
  const out = [
    L("/dev <what to fix or add> · ship N (make it live) · drop N · /dev #N <answer or change>", { dim: true }),
    L(`📘 ${d.lessons} lesson${d.lessons === 1 ? "" : "s"} learned so far (docs/SELF-FIX.md): each fix reads them first and adds its own.`, { dim: true }),
  ];
  const running = jobs.filter((j) => j.dev);
  for (const j of running) {
    out.push(L(""), L(`🛠️ Self-fix #${j.dev} · job #${j.id} · working now`, { bold: true, color: TEAL }));
    out.push(...block(j.progress || j.state, width, { color: "#e5e7eb" }));
  }
  // Hidden by /clear dev (src/clear.js): finished fixes you tidied away (/dev all still lists them).
  const items = [...(d.items || [])].reverse().filter((x) => !x.hidden && !(x.state === "working" && running.some((j) => j.dev === x.id)));
  if (!items.length && !running.length) return [...out, L(""), L("No self-fixes yet. Try: /dev the /week list skips Sundays", { dim: true })];
  for (const x of items.slice(0, 12)) {
    const color = DEV_COLOR[x.state];
    out.push(L(""), { parts: [
      { text: `${dev.stateIcon(x.state)} #${x.id} `, bold: true, color },
      { text: x.state, color, bold: true },
      { text: x.updated ? `  ${hhmm(x.updated)}` : "", dim: true },
      { text: x.files?.length ? `  · ${x.files.length} file${x.files.length === 1 ? "" : "s"}` : "", dim: true },
    ] });
    out.push(...block(`“${x.title || x.request}”`, width, {}));
    if (x.question && x.state === "waiting for your answer") out.push(...block(`❓ ${x.question}  → /dev #${x.id} your answer`, width, { color: "#fbbf24" }));
    if (x.issue) out.push(...block(`What was wrong: ${x.issue}`, width, { color: "#d1d5db" }));
    if (x.fix) out.push(...block(`How it was fixed: ${x.fix}`, width, { color: "#d1d5db" }));
    if (x.tests) out.push(L(`  Checks: ${x.tests}`, { dim: true }));
    if (x.state === "ready to ship") out.push(L(`  → ship ${x.id} to make it live · drop ${x.id} to throw it away`, { color: "#22c55e" }));
  }
  return out;
}
export function safeDev() {
  try {
    return { items: dev.loadDev().items, lessons: dev.lessonCount() };
  } catch {
    return { items: [], lessons: 0 };
  }
}
