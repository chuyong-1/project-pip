// The Graph view.
import * as graph from "../graph.js";
import { L, TEAL } from "./text.js";

// The knowledge graph (src/graph.js): what Pip knows and how things connect. With nothing picked, the most connected
// things as little trees; type a name in this tab (or /know name) to explore one.
export const KIND_COLOR = { person: "#60a5fa", company: "#f59e0b", course: "#a78bfa", project: "#2dd4bf", place: "#f472b6", task: "#22c55e", date: "#9ca3af", note: "#fbbf24", thing: "#e5e7eb", event: "#fb923c", you: TEAL };
export function graphTree(nb, out, { max = 10, kids = 3 } = {}) {
  const k = nb.node.kind;
  out.push({ parts: [{ text: `${graph.ICON[k] || "•"} ` }, { text: nb.node.label, bold: true, color: KIND_COLOR[k] }, { text: k !== "thing" ? `  ${k}` : "", dim: true }] });
  const branches = nb.tree.slice(0, max);
  if (!branches.length) out.push(L("   └─ nothing linked yet", { dim: true }));
  branches.forEach((b, i) => {
    const last = i === branches.length - 1;
    const item = (prefix, x) => ({ parts: [
      { text: prefix, color: "#4b5563" },
      { text: `${x.out ? "" : "← "}${x.rel} ${x.out ? "→ " : ""}`, dim: true },
      { text: `${graph.ICON[x.other?.kind] || "•"} ${x.other?.label || "?"}`, color: KIND_COLOR[x.other?.kind] },
      { text: x.learned ? `  #${x.learned}` : "", dim: true },
    ] });
    out.push(item(`   ${last ? "└" : "├"}─ `, b));
    b.children.slice(0, kids).forEach((c, j) => out.push(item(`   ${last ? " " : "│"}    ${j === Math.min(kids, b.children.length) - 1 ? "└" : "├"}─ `, c)));
  });
}
export function safeGraph() {
  try {
    return graph.buildGraph();
  } catch {
    return null;
  }
}
export function graphLines(data, focus) {
  const g = data.graph;
  if (!g) return [L("Building the picture…", { dim: true })];
  const out = [];
  if (focus) {
    const nb = graph.neighborhood(focus, g);
    out.push(L(`Exploring “${focus}” · type another name · Esc for the overview · /unlearn N removes a learned link`, { dim: true }), L(""));
    if (!nb) return [...out, L(`I don't know anything about “${focus}” yet.`, { dim: true })];
    graphTree(nb, out, { max: 14, kids: 4 });
    return out;
  }
  const o = graph.overview(g);
  const counts = Object.entries(o.count).map(([k, v]) => ({ text: `${graph.ICON[k] || "•"} ${graph.kindCount(k, v)}  `, color: KIND_COLOR[k] }));
  out.push({ parts: counts.length ? counts : [{ text: "Nothing yet. Tell Pip about your life and it'll start connecting things.", dim: true }] });
  out.push(L(`${o.edges} links · ${o.learned} learned from what you said · type a name to explore it`, { dim: true }));
  for (const hub of o.hubs.slice(0, 6)) {
    out.push(L(""));
    graphTree(graph.neighborhood(hub.label, g), out, { max: 4, kids: 1 });
  }
  const learned = graph.listLearned().slice(-6).reverse();
  if (learned.length) {
    out.push(L(""), L("Learned from what you said (newest first)", { dim: true, bold: true }));
    for (const l of learned) out.push(L(`  #${l.id} ${l.from} —${l.relation}→ ${l.to}`, { dim: true }));
  }
  return out;
}
