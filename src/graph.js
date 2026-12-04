// Pip's knowledge graph (owner's request, 2026-11-11: "implement knowledge graphs for context management… have a ui
// for it in pip where i can see it… and in whatsapp as well if i ask for it"). Small and local: the people, companies,
// courses, projects, places and tasks in your life, and how they connect ("Ling —classmate in→ OS").
//
// Where it comes from (nothing else):
//   by code, from what Pip already keeps: your tasks, applications, deadlines, picks, the people you wrote drafts to,
//   your projects and your memory;
//   learned: links Haiku finds in YOUR OWN words when a conversation is summarised (src/brain.js), never from other
//   people's messages, emails or files. Learned links are kept in data/graph.json; /unlearn N removes one.
// How it's used: for each message, code picks the few things your words mention and their direct links, and only
// those go to Claude (<data name="what_pip_knows">), filtered by area like everything else (a laptop job never gets
// your WhatsApp contacts). /know shows it in WhatsApp and the terminal; the Graph tab shows it in Pip's window.
import * as store from "./store.js";
import { listProjects } from "./projects.js";
import { peopleStats } from "./messages.js";
import { setting } from "./settings.js";

export const KINDS = ["person", "group", "company", "course", "project", "place", "task", "date", "note", "thing", "event"];
export const ICON = { person: "🧑", group: "👥", company: "🏢", course: "📚", project: "💻", place: "📍", task: "✅", date: "📅", note: "📝", thing: "✨", event: "🎉", you: "🙂" };
const MAX_LEARNED = 400;
const norm = (s) => String(s || "").toLowerCase().replace(/[*_~`<>]/g, "").replace(/\s+/g, " ").trim();
// Long enough to look for in your messages: 3+ letters, or a 2-letter code in capitals like "OS", "ML", "CN".
const findable = (n) => n.id.length >= 3 || (n.id.length === 2 && /^[A-Z0-9]{2}$/.test(n.label.trim()));
const words = (s) => norm(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3);
const clip = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));
const day = (s) => {
  const d = store.parseLocal(s);
  return d ? d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) + (String(s).length > 10 ? ` ${String(s).slice(11, 16)}` : "") : String(s);
};

// ---- learned links (from your own words) ----

// The same relation in other words is one link (2026-11-14: "studies" and "studying" HPC were kept twice): each word
// loses its ending ("studies", "studying", "studied" → "study"; "works", "working" → "work").
const stemWord = (w) => w.replace(/(?:ies|ied)$/, "y").replace(/(?:ing|ed|es|s)$/, "") || w;
export const relStem = (rel) => norm(rel).split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(stemWord).join(" ");
const sameLink = (a, b) => norm(a.from) === norm(b.from) && norm(a.to) === norm(b.to) && relStem(a.relation) === relStem(b.relation);

const saveLearned = (db) => store.writeJson("graph.json", db);
// Older duplicates (from before relations were compared by their stem) are tidied the first time they're read.
const loadLearned = () => {
  const db = store.readJson("graph.json", { nextId: 1, links: [] });
  const kept = db.links.filter((l, i) => !db.links.slice(0, i).some((x) => sameLink(x, l)));
  if (kept.length !== db.links.length) {
    db.links = kept;
    saveLearned(db);
  }
  return db;
};

// links: [{ from, from_kind, relation, to, to_kind }] (Haiku's answer). Duplicates and junk are dropped. → how many added
export function learn(links, now = new Date()) {
  return learnLinks(links, now).length;
}

// The same, returning the links that were added (with their ids, for "/unlearn N").
export function learnLinks(links, now = new Date()) {
  const db = loadLearned();
  const added = [];
  for (const l of links || []) {
    const from = clip(String(l.from || "").replace(/[\n<>]/g, " ").trim(), 50);
    const to = clip(String(l.to || "").replace(/[\n<>]/g, " ").trim(), 50);
    const rel = clip(String(l.relation || "").replace(/[\n<>]/g, " ").trim().toLowerCase(), 40);
    if (!from || !to || !rel || norm(from) === norm(to)) continue;
    if (db.links.some((x) => sameLink(x, { from, to, relation: rel }))) continue;
    const kind = (k) => (KINDS.includes(k) ? k : "thing");
    const link = { id: db.nextId++, from, from_kind: kind(l.from_kind), relation: rel, to, to_kind: kind(l.to_kind), at: store.formatLocal(now) };
    db.links.push(link);
    added.push(link);
  }
  db.links = db.links.slice(-MAX_LEARNED);
  if (added.length) saveLearned(db);
  return added;
}

// Facts from one message (the plan's "facts", src/brain.js): kept only when every name in them is in what YOU typed,
// or is you. Checked by code, so a fact can't come from a chat, an email, a file or anything else in the prompt.
const SELF = new Set(["you", "me", "i", "myself", "user", "the user", "owner"]);
export function groundFacts(facts, text, max = 3) {
  const t = ` ${norm(text)} `;
  const said = new Set(words(text));
  const isSelf = (name) => SELF.has(norm(name));
  const inText = (name) => {
    if (isSelf(name)) return true;
    const n = norm(name);
    if (n && t.includes(` ${n} `)) return true;
    const ws = words(name);
    return ws.length > 0 && ws.every((w) => said.has(w));
  };
  return (facts || [])
    .filter((f) => f && inText(f.from) && inText(f.to) && !(isSelf(f.from) && isSelf(f.to)))
    .map((f) => ({ ...f, from: isSelf(f.from) ? "You" : f.from, to: isSelf(f.to) ? "You" : f.to }))
    .slice(0, max);
}

export function listLearned() {
  return loadLearned().links;
}

export function unlearn(id) {
  const db = loadLearned();
  const l = db.links.find((x) => x.id === Number(id));
  if (!l) return null;
  db.links = db.links.filter((x) => x !== l);
  saveLearned(db);
  return l;
}

export function clearLearned() {
  const n = loadLearned().links.length;
  saveLearned({ nextId: loadLearned().nextId, links: [] });
  return n;
}

// ---- building the graph ----

let projectCache = { at: 0, list: [] };
function projectsQuick() {
  if (Date.now() - projectCache.at > 5 * 60_000) {
    try {
      projectCache = { at: Date.now(), list: listProjects().slice(0, 15) };
    } catch {
      projectCache = { at: Date.now(), list: [] };
    }
  }
  return projectCache.list;
}

// → { nodes: Map(id → { id, label, kind, lane, aliases:Set }), edges: [{ from, to, rel, lane, source, id? }] }
// lane: which area may see it ("core" = all areas). Node ids are the lower-cased label, so the same name from two
// places is one node.
export function buildGraph({ projects = true } = {}) {
  const nodes = new Map();
  const edges = [];
  const node = (label, kind, lane = "core") => {
    const id = norm(label);
    if (!id) return null;
    const n = nodes.get(id);
    if (n) {
      if (n.kind === "thing" && kind !== "thing") n.kind = kind;
      if (n.lane !== lane && n.lane !== "core") n.lane = lane === "core" ? "core" : n.lane;
      return n;
    }
    const fresh = { id, label: String(label).trim(), kind, lane, aliases: new Set() };
    nodes.set(id, fresh);
    return fresh;
  };
  const edge = (a, rel, b, lane = "core", source = "code", extra = {}) => {
    if (a && b && a !== b) edges.push({ from: a.id, to: b.id, rel, lane, source, ...extra });
  };
  const you = node("You", "you");

  // Tasks (open ones, and the ones done in the last 2 weeks), with their dates.
  const recent = Date.now() - 14 * 86_400_000;
  for (const t of store.loadTasks().tasks) {
    if (t.done && (store.parseLocal(t.completed)?.getTime() ?? 0) < recent) continue;
    const n = node(t.title, "task", "tasks");
    if (!n) continue;
    n.done = Boolean(t.done);
    n.taskId = t.id;
    if (t.due) edge(n, t.done ? "was due" : "due", node(day(t.due), "date", "tasks"), "tasks");
    if (t.category) edge(n, "about", node(t.category, "thing", "tasks"), "tasks");
  }
  // Applications.
  for (const a of store.loadApps().apps) {
    const c = node(a.company, "company", "tasks");
    edge(you, `applied to${a.role ? ` (${a.role})` : ""}`, c, "tasks");
    edge(c, a.when && ["interview", "test"].includes(a.status) ? `${a.status} on ${day(a.when)}` : `status: ${a.status}`, node(a.status, "event", "tasks"), "tasks");
  }
  // The people you chose ("Sam" = Sam Lee) and wrote drafts to: names only, never what anyone wrote.
  const picks = store.loadPicks();
  for (const [alias, p] of Object.entries(picks.chats || {})) {
    const n = node(p.name, "person", "whatsapp");
    n.aliases.add(norm(alias));
  }
  const wrote = new Map();
  for (const d of store.loadDrafts().drafts) if (d.status === "sent") wrote.set(d.toName, (wrote.get(d.toName) || 0) + 1);
  for (const [name, count] of wrote) edge(you, `messaged (${count}×)`, node(name, "person", "whatsapp"), "whatsapp");
  for (const [alias, p] of Object.entries(picks.projects || {})) node(p.name, "project", "projects").aliases.add(norm(alias));
  // The people and groups you talk to on WhatsApp (2026-11-14), by code from the local message index: names and how
  // often only, never what anyone wrote. WhatsApp area only, like everything from your chats.
  try {
    whatsappPeople(node, edge, you);
  } catch (e) {
    console.log("Knowledge graph: couldn't read your WhatsApp chats:", e?.message || e);
  }
  // Projects (names and dates only). Not in the README pictures (tools/screenshots.mjs sets PIP_DEMO=1): those must
  // only ever show made-up data, never your real project names.
  if (projects && !setting("PIP_DEMO")) {
    for (const p of projectsQuick()) {
      const n = node(p.name, "project", "projects");
      edge(n, "last worked on", node(day(store.formatLocal(new Date(p.updated), false)), "date", "projects"), "projects");
    }
  }
  // Learned links from your own words.
  for (const l of listLearned()) edge(node(l.from, l.from_kind), l.relation, node(l.to, l.to_kind), "core", "you", { id: l.id });
  // Your memory: each fact hangs off the things it mentions.
  const named = [...nodes.values()].filter((n) => n.kind !== "date" && n.kind !== "you" && n.kind !== "task" && findable(n));
  for (const f of store.loadMemory().facts) {
    const text = ` ${norm(f.text)} `;
    for (const n of named) if (text.includes(` ${n.id} `)) edge(n, "you said", node(clip(f.text, 60), "note"), "core", "memory");
  }
  // Tasks hang off the things they mention ("Interview: Zomato (SDE intern)" → Zomato).
  for (const t of [...nodes.values()].filter((n) => n.kind === "task")) {
    const text = ` ${norm(t.label)} `;
    for (const n of named) if (n.kind !== "task" && text.includes(` ${n.id} `)) edge(n, "task", t, "tasks");
  }
  return { nodes, edges };
}

// People: private chats where you wrote 3+ messages in the last 90 days (the 40 busiest). Groups: ones you wrote in
// twice or more (the 15 busiest); a person you chat with who also writes in such a group is linked to it.
// A phone number as the name, or a name with no letters, is skipped. First names become aliases when only one person
// has them ("shanvi" finds "Shanvi Dumbo ( Baby🫶)").
const PHONE = /^[+\d\s()-]+$/;
const cleanName = (s) => String(s || "").replace(/\([^)]*\)|\[[^\]]*\]/g, " ").replace(/[^\p{L}\p{N}\s.'-]/gu, " ").replace(/\s+/g, " ").trim();
const usable = (name) => !PHONE.test(String(name || "").trim()) && /\p{L}/u.test(cleanName(name));
export function whatsappPeople(node, edge, you, stats = peopleStats()) {
  const busy = (a, b) => b.mine + b.theirs - (a.mine + a.theirs);
  const people = stats.filter((s) => !s.chat.isGroup && s.mine >= 3 && usable(s.chat.name)).sort(busy).slice(0, 40);
  const groups = stats.filter((s) => s.chat.isGroup && s.mine >= 2 && usable(s.chat.name)).sort(busy).slice(0, 15);
  const firstOf = (name) => norm(cleanName(name)).split(" ")[0];
  const firsts = new Map();
  for (const p of people) {
    const f = firstOf(p.chat.name);
    if (f.length >= 3) firsts.set(f, (firsts.get(f) || 0) + 1);
  }
  const byName = new Map();
  for (const p of people) {
    const n = node(p.chat.name, "person", "whatsapp");
    if (!n) continue;
    const clean = norm(cleanName(p.chat.name));
    if (clean && clean !== n.id) n.aliases.add(clean);
    const first = firstOf(p.chat.name);
    if (first.length >= 3 && firsts.get(first) === 1) n.aliases.add(first);
    for (const k of [n.id, ...n.aliases]) byName.set(k, n);
    edge(you, "chats with", n, "whatsapp");
  }
  for (const g of groups) {
    const gn = node(g.chat.name, "group", "whatsapp");
    if (!gn) continue;
    edge(you, "in group", gn, "whatsapp");
    for (const author of g.authors.keys()) {
      const a = norm(cleanName(author));
      const who = byName.get(a) || (firsts.get(a.split(" ")[0]) === 1 ? byName.get(a.split(" ")[0]) : null);
      if (who) edge(who, "in group", gn, "whatsapp");
    }
  }
}

// ---- what goes to Claude for one message ----

// The things your message mentions (by name or alias, whole words), plus "her/him" = the chat you last looked at.
export function seedsFor(text, g) {
  const t = ` ${norm(text)} `;
  const out = [];
  for (const n of g.nodes.values()) {
    if (["date", "you", "note", "event"].includes(n.kind) || !findable(n)) continue;
    if (t.includes(` ${n.id} `) || [...n.aliases].some((a) => a.length >= 3 && t.includes(` ${a} `))) out.push(n);
    else if (n.kind !== "task") {
      const ws = words(n.label);
      if (ws.length > 1 && ws.some((w) => w.length >= 4 && t.includes(` ${w} `) && !COMMON.has(w))) out.push(n);
    }
  }
  if (/\b(?:her|him|she|he|them|unko|usko)\b/i.test(text)) {
    const last = store.loadState().lastChat;
    const n = last && Date.now() - last.at < 12 * 3_600_000 ? g.nodes.get(norm(last.name)) : null;
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}
const COMMON = new Set(["intern", "internship", "project", "assignment", "exam", "test", "class", "group", "college", "team", "with", "from", "about"]);

const label = (g, id) => g.nodes.get(id)?.label || id;
const line = (g, e) => `${label(g, e.from)} —${e.rel}→ ${label(g, e.to)}`;

// Short lines for the prompt, only from the areas loaded for this message. → string ("" when nothing matches)
export function contextFor(text, lanes = [], { max = 12, graph = null } = {}) {
  const g = graph || buildGraph({ projects: lanes.includes("projects") });
  const seeds = seedsFor(text, g);
  if (!seeds.length) return "";
  const allowed = (lane) => lane === "core" || lanes.includes(lane);
  const ids = new Set(seeds.filter((n) => allowed(n.lane)).map((n) => n.id));
  const lines = [];
  // The names you picked before ("sam" = Sam Lee) that this message uses.
  const t = ` ${norm(text)} `;
  for (const n of seeds) {
    if (!allowed(n.lane)) continue;
    for (const a of n.aliases) if (a !== n.id && t.includes(` ${a} `)) lines.push(`“${a}” = ${n.label} (the user's earlier pick)`);
  }
  for (const e of g.edges) {
    if (lines.length >= max) break;
    if (!allowed(e.lane) || !(ids.has(e.from) || ids.has(e.to))) continue;
    const other = g.nodes.get(ids.has(e.from) ? e.to : e.from);
    if (other && !allowed(other.lane)) continue;
    lines.push(clip(line(g, e), 140));
  }
  return [...new Set(lines)].join("\n");
}

// ---- seeing it: /know, "what do you know about Ling?" ----

// A little tree around one thing: its links, and one more step out (at most a few each).
export function neighborhood(name, g = buildGraph()) {
  const key = norm(name).replace(/^#/, "");
  let n = g.nodes.get(key) || [...g.nodes.values()].find((x) => x.aliases.has(key));
  if (!n) n = [...g.nodes.values()].find((x) => x.kind !== "date" && (x.id.startsWith(key) || words(x.label).includes(key)));
  if (!n) return null;
  const around = (id) => g.edges.filter((e) => e.from === id || e.to === id);
  const fmt = (e, from) => {
    const out = e.from === from;
    const other = g.nodes.get(out ? e.to : e.from);
    return { text: `${out ? "" : "← "}${e.rel} ${out ? "→ " : ""}${ICON[other?.kind] || "•"} ${other?.label || "?"}`, rel: e.rel, out, other, learned: e.id };
  };
  const first = around(n.id).map((e) => fmt(e, n.id)).slice(0, 10);
  const tree = first.map((f) => ({
    ...f,
    children: f.other && !["date", "you", "note"].includes(f.other.kind)
      ? around(f.other.id).filter((e) => e.from !== n.id && e.to !== n.id).map((e) => fmt(e, f.other.id)).slice(0, 3)
      : [],
  }));
  return { node: n, tree };
}

export function treeText(nb) {
  const out = [`${ICON[nb.node.kind] || "•"} *${nb.node.label}*${nb.node.kind !== "thing" ? ` (${nb.node.kind})` : ""}`];
  nb.tree.forEach((b, i) => {
    const last = i === nb.tree.length - 1;
    out.push(`${last ? "└" : "├"}─ ${b.text}${b.learned ? `  _#${b.learned}_` : ""}`);
    b.children.forEach((c, j) => out.push(`${last ? "   " : "│  "}${j === b.children.length - 1 ? "└" : "├"}─ ${c.text}`));
  });
  if (!nb.tree.length) out.push("└─ (nothing linked yet)");
  return out.join("\n");
}

// The big picture: how much Pip knows, and the most connected things.
export function overview(g = buildGraph()) {
  const count = {};
  for (const n of g.nodes.values()) if (n.kind !== "you" && n.kind !== "date") count[n.kind] = (count[n.kind] || 0) + 1;
  const degree = new Map();
  for (const e of g.edges) for (const id of [e.from, e.to]) degree.set(id, (degree.get(id) || 0) + 1);
  const ranked = [...g.nodes.values()]
    .filter((n) => !["you", "date", "event", "note"].includes(n.kind))
    .sort((a, b) => (degree.get(b.id) || 0) - (degree.get(a.id) || 0));
  // Things with two or more links first; one-link things (e.g. a project with only its date) only if that's all.
  const hubs = (ranked.filter((n) => (degree.get(n.id) || 0) >= 2).length >= 3 ? ranked.filter((n) => (degree.get(n.id) || 0) >= 2) : ranked).slice(0, 8);
  return { count, hubs, degree, learned: listLearned().length, edges: g.edges.length };
}

// "1 person", "3 people", "2 companies"…
const PLURAL = { person: "people", company: "companies", thing: "things" };
export const kindCount = (k, v) => `${v} ${v === 1 ? k : PLURAL[k] || `${k}s`}`;

export function overviewText(g = buildGraph()) {
  const o = overview(g);
  const counts = Object.entries(o.count).map(([k, v]) => `${ICON[k] || "•"} ${kindCount(k, v)}`).join(" · ");
  const hubs = o.hubs.map((n) => `${ICON[n.kind] || "•"} ${n.label} (${o.degree.get(n.id) || 0})`).join(", ");
  return `🕸️ *What Pip knows*\n${counts || "Nothing yet."}\n${o.edges} links, ${o.learned} learned from what you said.${hubs ? `\n*Most connected:* ${hubs}` : ""}\nSay */know name* (or “what do you know about Ling?”) to see one. */know learned* lists what I picked up from you; */unlearn N* removes one.`;
}

export function learnedText() {
  const links = listLearned();
  if (!links.length) return "🕸️ Nothing learned from your words yet. I pick things up when a conversation is summarised (e.g. after */new*).";
  return `🕸️ *Learned from what you said* (newest last)\n${links.slice(-25).map((l) => `#${l.id} ${l.from} —${l.relation}→ ${l.to}`).join("\n")}\n*/unlearn N* removes one.`;
}

// "/know", "/know Ling", "/know learned", "what do you know about Ling?", "/unlearn 4". Null for anything else.
export function knowCommand(text) {
  const t = text.trim();
  let m;
  if (/^\/know$/i.test(t) || /^what do you know(?: about me)?\??$/i.test(t)) return overviewText();
  if (/^\/know\s+learned$/i.test(t)) return learnedText();
  if ((m = t.match(/^\/unlearn\s+#?(\d+)$/i))) {
    const l = unlearn(m[1]);
    return l ? `🕸️ Forgot: ${l.from} —${l.relation}→ ${l.to}` : `🕸️ No learned link #${m[1]}. */know learned* lists them.`;
  }
  m = t.match(/^\/know\s+(.{2,60})$/i) || t.match(/^what do you know about\s+(.{2,60}?)\??$/i);
  if (!m) return null;
  const nb = neighborhood(m[1]);
  return nb ? `🕸️ ${treeText(nb)}` : `🕸️ I don't know anything about “${m[1].trim()}” yet.`;
}
