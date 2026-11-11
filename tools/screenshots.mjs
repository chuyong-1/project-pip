// Makes the README pictures in docs/img/: Pip's real terminal screen (rendered off-screen with made-up demo data, so
// no real chats, names or tasks ever appear), WhatsApp-style mockups of the main flows, and Pip's poses.
// Run: node tools/screenshots.mjs        (uses the headless Chrome that comes with whatsapp-web.js; no AI, no WhatsApp)
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

process.env.FORCE_COLOR = "3"; // truecolor ANSI, so the pictures keep Pip's real colours
process.env.NODE_ENV = "production";
process.env.PIP_DEMO = "1"; // no real project names in the pictures (src/graph.js)
process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pip-shots-")); // demo data only
delete process.env.ANTHROPIC_API_KEY;

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, "..", "docs", "img");
fs.mkdirSync(OUT, { recursive: true });

const React = (await import("react")).default;
const { render } = await import("ink-testing-library");
const stringWidth = (await import("string-width")).default;
const puppeteer = (await import("puppeteer")).default;
const store = await import("../src/store.js");
const { status, core } = await import("../src/core.js");
const { App } = await import("../src/tui.js");
const mascot = await import("../src/mascot.js");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ---------- demo data (all made up) ----------
const at = (days, h, m = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(h, m, 0, 0);
  return store.formatLocal(d);
};
store.addTasks([
  { title: "Dentist", due: at(1, 15), remind_at: at(1, 14, 30), notes: null, priority: "normal", category: null, repeat: null },
  { title: "Submit ML assignment", due: at(0, 23, 59), remind_at: at(0, 20), notes: "Upload the notebook + PDF report", priority: "high", category: "college", repeat: null },
  { title: "Gym", due: at(1, 7), remind_at: at(1, 6, 45), notes: null, priority: "normal", category: null, repeat: "daily" },
  { title: "Pay rent", due: at(5, 9), remind_at: at(5, 9), notes: null, priority: "high", category: null, repeat: "monthly" },
  { title: "Buy milk", due: null, remind_at: null, notes: null, priority: "low", category: null, repeat: null },
]);
const [, , , , milk] = store.loadTasks().tasks;
store.setDone([milk.id], true);
store.addDraft({ chatId: "sam@c.us", toName: "Sam", text: "Hey Sam, running 10 min late, save me a seat! 🙏" });
const mia = store.addDraft({ chatId: "mia@c.us", toName: "Mia", text: "Happy birthday Mia!! 🎉 Dinner on me this weekend" });
store.finishDraft(mia.id, "sent");
store.markDelivered(mia.id, at(0, 9, 12));
// Applications (made up) and a question Pip is waiting on, so the Apps tab and the "Waiting for you" line show.
const apps = await import("../src/apps.js");
for (const t of ["applied to Zomato for SDE intern", "applied to Razorpay as a backend intern", "applied to Swiggy", "applied to Acme Labs for ML intern"]) {
  const p = apps.parseApplied(t);
  apps.addApp(p);
}
apps.applyUpdate(1, "interview", at(2, 10));
apps.applyUpdate(4, "test", at(4, 14));
apps.applyUpdate(3, "rejected");
store.askPending({ question: "Send draft #1 to Sam? (waiting for yes/no)", type: "confirm_send", draftId: 1, prompt: "📤 Send draft #1 to Sam?" });
// A made-up knowledge graph (src/graph.js), for the Graph tab picture.
const graph = await import("../src/graph.js");
graph.learn([
  { from: "Priya", from_kind: "person", relation: "classmate in", to: "ML", to_kind: "course" },
  { from: "ML", from_kind: "course", relation: "taught by", to: "Prof Rao", to_kind: "person" },
  { from: "Priya", from_kind: "person", relation: "project partner on", to: "Snake game", to_kind: "project" },
  { from: "You", from_kind: "person", relation: "live in", to: "Jaipur", to_kind: "place" },
  { from: "Sam", from_kind: "person", relation: "roommate in", to: "Jaipur", to_kind: "place" },
  { from: "Mia", from_kind: "person", relation: "sister of", to: "Sam", to_kind: "person" },
]);
store.remember("Priya is my ML lab partner");
const say = (you, reply, source = "whatsapp") => store.rememberExchange(you, reply, source, "pip", reply, []);
say("dentist thu 3pm, submit ML assignment tonight, gym every morning 7am", "Got it, 3 tasks 📝\n✅ #1 Dentist · tomorrow 15:00 ⏰ 14:30\n✅ #2 Submit ML assignment · today 23:59 ⏰ 20:00\n✅ #3 Gym · tomorrow 07:00 ↻ daily");
say("tell sam i'm running 10 min late", "📝 *Draft #1 to Sam:*\n“Hey Sam, running 10 min late, save me a seat! 🙏”\nNot sent yet. Say *send it* when you're happy (or *discard #1*).");
say("make a snake game on my desktop and open it", "Sure, just confirm below 🎮\n🛠️ Job #7 started (Codex Sol is on it). I'll message you when it's done.", "terminal");

Object.assign(status, { whatsapp: "ready", name: "Alex", indexed: 12840, mode: "Pro plan · Haiku", qr: null, indexing: null, thinking: false, chatMode: "pip", inflight: [] });

// ---------- terminal frames → pictures ----------
const PALETTE16 = ["#1f2937", "#ef4444", "#22c55e", "#f59e0b", "#3b82f6", "#a855f7", "#14b8a6", "#e5e7eb", "#6b7280", "#f87171", "#4ade80", "#fbbf24", "#60a5fa", "#c084fc", "#2dd4bf", "#ffffff"];
const BG = "#14151b";
const FG = "#d1d5db";

// ANSI text → rows of cells { ch, w, fg, bg, bold, dim }
function parseAnsi(frame) {
  const seg = new Intl.Segmenter("en", { granularity: "grapheme" });
  return frame.split("\n").map((line) => {
    const cells = [];
    let st = { fg: null, bg: null, bold: false, dim: false };
    const parts = line.split(/(\x1b\[[0-9;]*m)/);
    for (const p of parts) {
      const m = p.match(/^\x1b\[([0-9;]*)m$/);
      if (m) {
        const codes = m[1].split(";").map(Number);
        st = { ...st };
        for (let i = 0; i < codes.length; i++) {
          const c = codes[i];
          if (c === 0) st = { fg: null, bg: null, bold: false, dim: false };
          else if (c === 1) st.bold = true;
          else if (c === 2) st.dim = true;
          else if (c === 22) st.bold = st.dim = false;
          else if (c === 39) st.fg = null;
          else if (c === 49) st.bg = null;
          else if ((c === 38 || c === 48) && codes[i + 1] === 2) {
            const col = `rgb(${codes[i + 2]},${codes[i + 3]},${codes[i + 4]})`;
            if (c === 38) st.fg = col;
            else st.bg = col;
            i += 4;
          } else if ((c === 38 || c === 48) && codes[i + 1] === 5) {
            const col = PALETTE16[codes[i + 2] % 16];
            if (c === 38) st.fg = col;
            else st.bg = col;
            i += 2;
          } else if (c >= 30 && c <= 37) st.fg = PALETTE16[c - 30];
          else if (c >= 90 && c <= 97) st.fg = PALETTE16[c - 82];
          else if (c >= 40 && c <= 47) st.bg = PALETTE16[c - 40];
        }
        continue;
      }
      for (const { segment } of seg.segment(p)) cells.push({ ch: segment, w: Math.max(1, stringWidth(segment)), ...st });
    }
    return cells;
  });
}

const CW = 9; // cell width (px)
const CH = 19; // cell height (px)
function terminalSvg(frame, { title = "Pip - My Assistant", cols = 100 } = {}) {
  const rows = parseAnsi(frame);
  const padX = 16;
  const top = 38;
  const W = cols * CW + padX * 2;
  const H = top + rows.length * CH + 16;
  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  out.push(`<defs><linearGradient id="bar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2c36"/><stop offset="1" stop-color="#22242c"/></linearGradient></defs>`);
  out.push(`<rect width="${W}" height="${H}" rx="12" fill="${BG}"/>`);
  out.push(`<path d="M0 12a12 12 0 0 1 12-12h${W - 24}a12 12 0 0 1 12 12v18H0z" fill="url(#bar)"/>`);
  out.push(`<circle cx="20" cy="15" r="6" fill="#ff5f57"/><circle cx="40" cy="15" r="6" fill="#febc2e"/><circle cx="60" cy="15" r="6" fill="#28c840"/>`);
  out.push(`<text x="${W / 2}" y="19.5" fill="#9ca3af" font-family="Segoe UI, system-ui, sans-serif" font-size="12.5" text-anchor="middle">${esc(title)}</text>`);
  const font = `font-family="Cascadia Mono, Consolas, Menlo, monospace" font-size="15"`;
  rows.forEach((cells, r) => {
    let col = 0;
    const y = top + r * CH;
    for (const c of cells) {
      const x = padX + col * CW;
      const w = c.w * CW;
      const fg = c.fg || FG;
      if (c.ch === "▀" || c.ch === "▄" || c.ch === "█") {
        if (c.bg) out.push(`<rect x="${x}" y="${y}" width="${w}" height="${CH}" fill="${c.bg}"/>`);
        if (c.ch === "█") out.push(`<rect x="${x}" y="${y}" width="${w}" height="${CH}" fill="${fg}"/>`);
        else out.push(`<rect x="${x}" y="${c.ch === "▀" ? y : y + CH / 2}" width="${w}" height="${CH / 2}" fill="${fg}"/>`);
      } else if (c.ch === "▓" || c.ch === "░" || c.ch === "▒") {
        const a = { "▓": 0.9, "▒": 0.5, "░": 0.22 }[c.ch];
        out.push(`<rect x="${x + 0.5}" y="${y + 4}" width="${w - 1}" height="${CH - 8}" rx="1.5" fill="${fg}" opacity="${a}"/>`);
      } else if (c.ch === "▔") {
        out.push(`<rect x="${x}" y="${y}" width="${w}" height="2" fill="${fg}"/>`);
      } else {
        if (c.bg) out.push(`<rect x="${x}" y="${y}" width="${w}" height="${CH}" fill="${c.bg}"/>`);
        if (c.ch.trim()) {
          out.push(`<text x="${x + w / 2}" y="${y + 14.5}" text-anchor="middle" fill="${fg}"${c.dim ? ' opacity="0.5"' : ""}${c.bold ? ' font-weight="700"' : ""} ${font}>${esc(c.ch)}</text>`);
        }
      }
      col += c.w;
    }
  });
  out.push("</svg>");
  return { svg: out.join(""), W, H };
}

// ---------- rendering to PNG (headless Chrome) ----------
const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
async function png(name, html, width, height = 400) {
  const page = await browser.newPage();
  await page.setViewport({ width: Math.ceil(width), height: Math.ceil(height), deviceScaleFactor: 2 });
  await page.setContent(`<!doctype html><meta charset="utf-8"><body style="margin:0;background:transparent"><div id="shot" style="display:inline-block">${html}</div></body>`, { waitUntil: "load" });
  const el = await page.$("#shot"); // the picture is exactly as big as what's in it
  await el.screenshot({ path: path.join(OUT, `${name}.png`), omitBackground: true });
  await page.close();
  console.log(`docs/img/${name}.png`);
}

async function shoot(name, frame) {
  const { svg, W, H } = terminalSvg(frame);
  await png(name, svg, W, H);
}

// The real screen, in a few states. The README pictures use the daytime scene, whatever time it is now.
store.saveState({ ...store.loadState(), scene: "day" });
function tall(app, rows = 40) {
  app.stdout.rows = rows;
  app.stdout.emit("resize");
}
const app = render(React.createElement(App));
tall(app);
await wait(1200);
core.emit("draft", { id: 1, toName: "Sam" }); // Pip's speech bubble
status.jobs = [{ id: 7, task: "snake game", state: "running", started: Date.now() - 3 * 60000, progress: "▓▓▓▓▓▓░░░░ 62% · building: writing snake.js · 3 min" }];
status.jobsRunning = 1;
core.emit("update");
await wait(900);
await shoot("terminal-chat", app.lastFrame());

// Today and Inbox (to the left of Chat), with made-up chats in the search index.
{
  const index = await import("../src/messages.js");
  const sec = Math.floor(Date.now() / 1000);
  const chats = [
    [{ id: "study@g.us", name: "Study group", isGroup: true }, [["Priya", "deadline moved to friday!!", 4], ["Arjun", "who has the unit 3 notes?", 9]]],
    [{ id: "mia@c.us", name: "Mia", isGroup: false }, [[null, "are we still on for saturday?", 38]]],
    [{ id: "mom@c.us", name: "Mom", isGroup: false }, [[null, "call me when you're free ❤️", 95]]],
  ];
  let n = 0;
  for (const [chat, msgs] of chats) {
    index.rememberChat(chat);
    for (const [who, body, minAgo] of msgs) index.add({ id: `demo${n++}`, body, t: sec - minAgo * 60, type: "chat", notifyName: who }, chat);
  }
  core.emit("update");
  app.stdin.write("\x1b[Z"); // Shift+Tab: Today
  await wait(600);
  await shoot("terminal-today", app.lastFrame());
  app.stdin.write("\x1b[Z"); // Inbox
  await wait(300);
  app.stdin.write("\x1b[B"); // pick the first chat
  await wait(400);
  await shoot("terminal-inbox", app.lastFrame());
  app.stdin.write("\x1b"); // back to Chat
  await wait(300);
  for (const ch of "/s") app.stdin.write(ch); // the command menu
  await wait(400);
  await shoot("terminal-menu", app.lastFrame());
  app.stdin.write("\x15");
  await wait(200);
}

app.stdin.write("\t"); // Tasks
await wait(500);
await shoot("terminal-tasks", app.lastFrame());
app.stdin.write("\t"); // Drafts
await wait(500);
await shoot("terminal-drafts", app.lastFrame());
app.stdin.write("\t"); // Apps
await wait(500);
await shoot("terminal-apps", app.lastFrame());
app.stdin.write("\t"); // Graph: the overview…
await wait(500);
await shoot("terminal-graph", app.lastFrame());
for (const ch of "priya") app.stdin.write(ch); // …and one person, explored
await wait(100);
app.stdin.write("\r");
await wait(500);
await shoot("terminal-graph-priya", app.lastFrame());
app.stdin.write("\x1b");
await wait(200);
app.stdin.write("\x1b"); // back to Chat
await wait(300);

app.unmount();

// Thinking: paw on chin while Claude answers (a fresh screen, so Pip starts calm, not mid-job).
status.jobs = [];
status.jobsRunning = 0;
const app2 = render(React.createElement(App));
tall(app2);
await wait(5600); // the greeting bubble fades first
status.thinking = true; // Pip thinks for ~2.5 s, then starts trying hard
status.inflight = [{ id: 99, text: "what did priya say about the project deadline?", source: "whatsapp", ts: Date.now(), state: "thinking" }];
core.emit("update");
await wait(1000);
await shoot("terminal-thinking", app2.lastFrame());
app2.unmount();

// Pip's world at four times of day (src/scene.js): just the top of the screen.
for (const period of ["morning", "day", "evening", "night"]) {
  store.saveState({ ...store.loadState(), scene: period });
  const a = render(React.createElement(App));
  tall(a);
  await wait(6000); // past the greeting bubble, a few frames in (clouds, stars, leaves move)
  const top = a.lastFrame().split("\n").slice(0, 12).join("\n");
  await shoot(`scene-${period}`, top);
  a.unmount();
}
store.saveState({ ...store.loadState(), scene: "day" });
status.thinking = false;
status.inflight = [];

// ---------- Pip's poses ----------
{
  const poses = {
    "playing with yarn": { eyes: "open", mouth: "open", paw: "reach", tail: 1, yarn: { x: 1, f: 1 } },
    thinking: { eyes: "think", mouth: "hmm", paw: "chin", tail: 0, yarn: { x: 3, f: 0 } },
    "working hard": { eyes: "effort", mouth: "effort", paw: "type", laptop: true, typing: 1, sweat: 0, blush: true, tail: 1, yarn: { x: 3, f: 0 } },
    "done!": { eyes: "happy", mouth: "open", paw: "up", blush: true, jump: true, sparkle: 0, bulb: true, tail: 0 },
    "being petted": { eyes: "heart", mouth: "smile", paw: "down", blush: true, hearts: 1, tail: 1 },
    napping: { eyes: "sleep", mouth: "sleep", paw: "down", tail: 2, earTwitch: true },
  };
  const px = 6;
  const cardW = mascot.W * px + 28;
  let html = `<div style="display:flex;gap:14px;padding:14px;background:${BG};border-radius:14px;font:600 13px Segoe UI,system-ui,sans-serif;color:#cbd5e1;width:max-content">`;
  for (const [label, pose] of Object.entries(poses)) {
    html += `<div style="width:${cardW}px;background:#1b1d25;border-radius:10px;padding:12px 0 10px;text-align:center"><div style="display:inline-grid;grid-template-columns:repeat(${mascot.W},${px}px);grid-auto-rows:${px}px">`;
    for (const row of mascot.pixels(pose)) for (const c of row) html += `<i style="background:${c || "transparent"}"></i>`;
    html += `</div><div style="margin-top:8px">${esc(label)}</div></div>`;
  }
  html += "</div>";
  const w = Object.keys(poses).length * (cardW + 14) + 14;
  await png("pip-poses", html, w, mascot.H * px + 70);
}

// ---------- banner for the top of the README ----------
{
  const pose = { eyes: "happy", mouth: "open", paw: "up", blush: true, sparkle: 0, tail: 1, yarn: { x: 3, f: 0 } };
  const px = 9;
  let cat = `<div style="display:grid;grid-template-columns:repeat(${mascot.W},${px}px);grid-auto-rows:${px}px">`;
  for (const row of mascot.pixels(pose)) for (const c of row) cat += `<i style="background:${c || "transparent"}"></i>`;
  cat += "</div>";
  const chip = (t) => `<span style="display:inline-block;padding:6px 12px;margin:0 8px 8px 0;border-radius:999px;background:#1f2a2e;color:#99f6e4;font:600 15px Segoe UI,system-ui,sans-serif;border:1px solid #2b3b40">${t}</span>`;
  const html = `<div style="width:1200px;height:330px;box-sizing:border-box;padding:34px 48px;border-radius:20px;display:flex;align-items:center;gap:40px;
    background:radial-gradient(120% 140% at 0% 0%,#123b37 0%,#14151b 55%),#14151b;font-family:Segoe UI,system-ui,sans-serif">
    ${cat}
    <div><div style="font:800 64px Segoe UI,system-ui,sans-serif;color:#f1f5f9;letter-spacing:-1px">Project Pip</div>
    <div style="font:500 22px Segoe UI,system-ui,sans-serif;color:#cbd5e1;margin:6px 0 18px;max-width:700px">Your always-on AI sidekick on your own laptop. Text it on WhatsApp like a friend: it plans, reminds, searches, drafts and builds, and nothing goes out without your yes.</div>
    ${["💬 WhatsApp self-chat", "⏰ tasks & reminders", "🔎 chat search", "📝 drafts need your yes", "🛠️ laptop & coding jobs", "📧 read-only Gmail"].map(chip).join("")}</div></div>`;
  await png("banner", html, 1200, 330);
}

// ---------- WhatsApp-style mockups ("Message yourself" chat) ----------
// Text in Pip's real reply formats, with made-up people. *bold* and _italic_ like WhatsApp.
// Like WhatsApp: *bold* / _italic_ only at word edges, so "ML_course_handout.pdf" stays as it is.
const fmt = (t) => esc(t).replace(/(^|[\s(“])\*([^*\n]+)\*(?=$|[\s.,!?:)”])/gm, "$1<b>$2</b>").replace(/(^|[\s(“])_([^_\n]+)_(?=$|[\s.,!?:)”])/gm, "$1<i>$2</i>")
  .replace(/[▓░]+/g, (bar) => [...bar].map((c) => '<span class="pb' + (c === "▓" ? " on" : "") + '"></span>').join(""));
function phone(title, msgs) {
  const bubbles = msgs.map((m) => {
    if (m.img) return `<div class="b pip img"><div class="shot">${m.img}</div><div class="cap">${fmt(m.text)}</div><span class="t">${m.t}</span></div>`;
    const who = m.me ? "me" : "pip";
    return `<div class="b ${who}">${m.me ? "" : "🤖 "}${fmt(m.text)}<span class="t">${m.t}${m.me ? ' <span class="tick">✓✓</span>' : ""}</span></div>`;
  }).join("");
  return `<style>
  .ph{width:360px;border-radius:34px;background:#0b141a;padding:10px;box-shadow:0 0 0 2px #2b3338 inset;font-family:Segoe UI,system-ui,sans-serif}
  .top{display:flex;align-items:center;gap:10px;background:#1f2c34;color:#e9edef;padding:14px 14px 12px;border-radius:26px 26px 0 0}
  .av{width:34px;height:34px;border-radius:50%;background:#00a884;display:grid;place-items:center;font-size:18px}
  .nm{font-weight:600;font-size:15px}.sub{font-size:12px;color:#8696a0}
  .chat{background:#0b141a;background-image:radial-gradient(#13212a 1px,transparent 1px);background-size:14px 14px;padding:12px 10px 16px;display:flex;flex-direction:column;gap:6px;border-radius:0 0 26px 26px;min-height:420px}
  .b{max-width:82%;min-width:62px;padding:7px 9px 18px;white-space:pre-wrap;border-radius:9px;font-size:13.5px;line-height:1.38;color:#e9edef;position:relative;word-wrap:break-word}
  .me{align-self:flex-end;background:#005c4b;border-top-right-radius:2px}
  .pip{align-self:flex-start;background:#202c33;border-top-left-radius:2px}
  .t{position:absolute;right:8px;bottom:4px;font-size:10.5px;color:#8696a0}.tick{color:#53bdeb}
  .pb{display:inline-block;width:9px;height:12px;margin-right:2px;border-radius:2px;background:#3b4a54;vertical-align:-1px}.pb.on{background:#25d366}
  .img{padding:4px 4px 18px}.shot{border-radius:7px;overflow:hidden;line-height:0}.cap{padding:6px 5px 0}
  .day{align-self:center;background:#182229;color:#8696a0;font-size:11.5px;padding:4px 10px;border-radius:7px;margin:2px 0 4px}
  </style><div class="ph"><div class="top"><div class="av">🐱</div><div><div class="nm">Alex (You)</div><div class="sub">Message yourself · ${esc(title)}</div></div></div>
  <div class="chat"><div class="day">TODAY</div>${bubbles}</div></div>`;
}
const snake = (() => {
  // A tiny made-up "screenshot" of the game a job built.
  let cells = "";
  const body = [[3, 4], [4, 4], [5, 4], [6, 4], [6, 5], [6, 6], [7, 6], [8, 6]];
  for (let y = 0; y < 9; y++) {
    for (let x = 0; x < 14; x++) {
      const on = body.some(([bx, by]) => bx === x && by === y);
      const food = x === 11 && y === 2;
      cells += `<i style="background:${food ? "#f43f5e" : on ? "#4ade80" : (x + y) % 2 ? "#1e293b" : "#172033"}"></i>`;
    }
  }
  return `<div style="background:#0f172a;padding:10px"><div style="color:#94a3b8;font:600 11px Segoe UI;margin-bottom:6px;line-height:1.2">🐍 Snake · score 7</div><div style="display:grid;grid-template-columns:repeat(14,1fr);grid-auto-rows:16px;gap:1px">${cells}</div></div>`;
})();

const mockups = {
  "wa-tasks": phone("tasks & reminders", [
    { me: true, t: "09:12", text: "dentist thu 3pm, submit ML assignment tonight, gym every morning 7am" },
    { t: "09:12", text: "Got it, 3 tasks 📝\n✅ #1 Dentist · Thu 15:00 ⏰ 14:30\n✅ #2 Submit ML assignment · today 23:59 ⏰ 20:00\n✅ #3 Gym · tomorrow 07:00 ↻ daily" },
    { me: true, t: "09:13", text: "remind me in 10 min to call mom" },
    { t: "09:13", text: "⏰ Got it.\n✅ #4 Call mom · today 09:23 ⏰ 09:23" },
    { t: "09:23", text: "⏰ *Reminder*\n#4 Call mom · today 09:23" },
    { t: "20:00", text: "⏰ *Reminder*\n#2 Submit ML assignment · today 23:59\n_Upload the notebook + PDF report_" },
  ]),
  "wa-drafts": phone("drafts need your yes", [
    { me: true, t: "18:41", text: "tell sam i'm running 10 min late" },
    { t: "18:41", text: "📝 *Draft #1 to Sam:*\n“Hey Sam, running 10 min late, save me a seat! 🙏”\nNot sent yet. Say *send it* when you're happy (or *discard #1*)." },
    { me: true, t: "18:42", text: "make it a bit funnier" },
    { t: "18:42", text: "📝 *Draft #1 to Sam (updated):*\n“Running 10 min late 🏃 guard my seat with your life”\nSay *send it* when you're happy." },
    { me: true, t: "18:42", text: "send it" },
    { t: "18:42", text: "📤 Send draft #1 to *Sam*?\n“Running 10 min late 🏃 guard my seat with your life”\nReply *yes* to send it, or *no*." },
    { me: true, t: "18:43", text: "yes" },
    { t: "18:43", text: "📤 Sent draft #1 to Sam." },
  ]),
  "wa-jobs": phone("laptop jobs", [
    { me: true, t: "16:05", text: "make a snake game on my desktop, open it and take a screenshot" },
    { t: "16:05", text: "Sure, just confirm below 🎮\n🖥️ *Run a job on the laptop (Codex Sol): “Create a snake game in C:\\Users\\alex\\Desktop\\Snake, then open it”?*\nReply *yes* to go ahead, or *no*.\n📸 I'll send you a screenshot when it's done." },
    { me: true, t: "16:05", text: "yes" },
    { t: "16:05", text: "🛠️ *Job #7 started* (Codex Sol is on it). I'll message you when it's done; you can keep chatting meanwhile.\n*/jobs* to check · */stop 7* to cancel" },
    { t: "16:07", text: "⏳ *Job #7* · 2 min\n▓▓▓▓▓▓░░░░ 62% · building: writing snake.js" },
    { t: "16:09", text: "🛠️ *Job #7 done* (Codex Sol · 4 min): Made a snake game with arrow-key controls, a score and speed-up. Opened it for you.\n✅ Checked: Snake is there." },
    { img: snake, t: "16:09", text: "🤖 Screenshot after job #7" },
  ]),
  "wa-whatsnew": phone("what's new & search", [
    { me: true, t: "13:30", text: "check whatsapp" },
    { t: "13:30", text: "💬 *New on WhatsApp since 10:15*\n• *Study group* (14 new, 13:28)\n   Priya: deadline moved to friday!!\n• *Mia* (2 new, 12:51)\n   are we still on for saturday?\n• *Mom* (1 new, 11:02)\n   📎 photo — look who's visiting 😄\nSay */chat name* to open one." },
    { me: true, t: "13:31", text: "what did priya say about the deadline" },
    { t: "13:31", text: "🔎 *3 result(s) for “priya deadline”*\n[13:28] Study group · Priya: deadline moved to friday!!\n[09:40] Study group · Priya: the deadline is 11:59 pm sharp\n[Mon] Priya: did you see the new deadline?" },
    { me: true, t: "13:32", text: "send me the ML handout" },
    { t: "13:32", text: "📎 Sent *ML_course_handout.pdf* to your chat (from Study group)." },
  ]),
};
for (const [name, html] of Object.entries(mockups)) await png(name, html, 380);

await browser.close();
console.log("Done. Pictures are in docs/img/ (made-up demo data only).");
process.exit(0);
