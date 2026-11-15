// The Apps view.
import { L } from "./text.js";
import { friendly } from "./tasks.js";

// Your internship / job applications (src/apps.js), by status.
export const APP_ORDER = ["offer", "interview", "test", "applied", "rejected"];
export const APP_STYLE = { offer: ["🎉", "#22c55e"], interview: ["🎤", "#f59e0b"], test: ["📝", "#f59e0b"], applied: ["📨", "#9ca3af"], rejected: ["✖", "#6b7280"] };
export function appLines(data) {
  const apps = data.apps || [];
  const out = [L("“applied to Zomato for SDE intern” · “interview at Zomato on 20 Nov 10am” · /apps check (email)", { dim: true })];
  if (!apps.length) return [...out, L(""), L("No applications logged yet.", { dim: true })];
  for (const s of APP_ORDER) {
    const list = apps.filter((a) => a.status === s);
    if (!list.length) continue;
    const [icon, color] = APP_STYLE[s];
    out.push(L(""), L(`${icon} ${s[0].toUpperCase()}${s.slice(1)} (${list.length})`, { bold: true, color }));
    for (const a of list) {
      out.push({ parts: [
        { text: `  #${a.id} `, dim: true },
        { text: a.company, bold: s !== "rejected", dim: s === "rejected" },
        { text: a.role ? ` · ${a.role}` : "", dim: true },
        { text: a.when && ["interview", "test"].includes(s) ? `  ${friendly(a.when)}` : "", color },
        { text: `  applied ${friendly(a.applied)}`, dim: true },
      ] });
    }
  }
  return out;
}
