// Makes the animated SVGs at the top of README.md (docs/assets/*.svg). Run: node tools/readme-art.mjs
// Pip's pixel art comes from src/mascot.js, so the README cat is the real one. Demo data only, nothing from data/.
// GitHub shows SVGs through <img>: SMIL and CSS inside the file animate, scripts and outside files are dropped.
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { pixels } from "../src/mascot.js";

const OUT = fileURLToPath(new URL("../docs/assets/", import.meta.url));
mkdirSync(OUT, { recursive: true });

const SANS = "'Segoe UI', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Ubuntu, Arial, sans-serif";
const MONO = "ui-monospace, 'Cascadia Code', SFMono-Regular, Consolas, 'Liberation Mono', Menlo, monospace";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const r3 = (n) => Math.round(n * 1000) / 1000;

// ---- timing helpers (all animations share one loop of T seconds) ----
// Visible from t0 to t1 (seconds), fading in/out over `fade`.
function show(t0, t1, T, fade = 0.25) {
  const k = [0, t0, t0 + fade, t1 - fade, t1, T].map((t) => r3(Math.min(Math.max(t / T, 0), 1)));
  return `<animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="${k.join(";")}" dur="${T}s" repeatCount="indefinite"/>`;
}
// On exactly from t0 to t1, no fade (frame flipping).
function frame(t0, t1, T) {
  const vals = [];
  const keys = [];
  if (t0 > 0) vals.push(0), keys.push(0);
  vals.push(1), keys.push(r3(t0 / T));
  if (t1 < T) vals.push(0), keys.push(r3(t1 / T));
  return `<animate attributeName="opacity" values="${vals.join(";")}" keyTimes="${keys.join(";")}" calcMode="discrete" dur="${T}s" repeatCount="indefinite"/>`;
}
// Typewriter: a clip rect that grows one character at a time from t0, and is gone after t1.
let clipN = 0;
function typed({ x, y, text, size, color, t0, t1, T, cps = 28, weight = 400, font = MONO, charW = 0.6 }) {
  const id = `ty${++clipN}`;
  const cw = size * charW;
  const n = [...text].length;
  const vals = ["0"];
  const keys = ["0"];
  for (let i = 0; i <= n; i++) {
    vals.push(r3(i * cw + (i === n ? cw * 2 : 0)));
    keys.push(r3((t0 + i / cps) / T));
  }
  vals.push("0");
  keys.push(r3(t1 / T));
  const end = t0 + n / cps;
  const cursor = `<rect y="${y - size * 0.85}" width="${r3(size * 0.08 + 1)}" height="${size}" fill="${color}" opacity="0">
      <animate attributeName="x" values="${vals.slice(0, -1).map((v) => r3(x + Number(v))).join(";")};${x}" keyTimes="${keys.join(";")}" calcMode="discrete" dur="${T}s" repeatCount="indefinite"/>
      <animate attributeName="opacity" values="0;1;0;1;0;1;0" keyTimes="0;${r3(t0 / T)};${r3((end + 0.4) / T)};${r3((end + 0.8) / T)};${r3((end + 1.2) / T)};${r3((end + 1.6) / T)};${r3(Math.min(end + 2, t1) / T)}" calcMode="discrete" dur="${T}s" repeatCount="indefinite"/>
    </rect>`;
  return `<clipPath id="${id}"><rect x="${x}" y="${y - size * 1.2}" height="${size * 1.6}" width="0">
      <animate attributeName="width" values="${vals.join(";")}" keyTimes="${keys.join(";")}" calcMode="discrete" dur="${T}s" repeatCount="indefinite"/>
    </rect></clipPath>
    <text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="${color}" clip-path="url(#${id})" xml:space="preserve">${esc(text)}</text>
    ${cursor}`;
}

// ---- Pip as SVG rects (one rect per horizontal run of one colour) ----
function catRects(pose, px) {
  const grid = pixels(pose);
  let out = "";
  grid.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      const c = row[x];
      let e = x + 1;
      while (e < row.length && row[e] === c) e++;
      if (c) out += `<rect x="${x * px}" y="${y * px}" width="${(e - x) * px}" height="${px}" fill="${c}"/>`;
      x = e;
    }
  });
  return out;
}
// A looping flip-book of poses: [[pose, seconds], ...]
function catFlipbook(frames, px) {
  const T = r3(frames.reduce((s, [, d]) => s + d, 0));
  let t = 0;
  return {
    T,
    svg: frames
      .map(([pose, d], i) => {
        const g = `<g opacity="${i === 0 ? 1 : 0}" shape-rendering="crispEdges">${frame(r3(t), r3(t + d), T)}${catRects(pose, px)}</g>`;
        t += d;
        return g;
      })
      .join("\n"),
  };
}

const IDLE = { eyes: "open", mouth: "smile", tail: 0, yarn: { x: 0, f: 0 } };
const HERO_FRAMES = [
  [IDLE, 0.9],
  [{ ...IDLE, tail: 1 }, 0.35],
  [{ ...IDLE, tail: 2 }, 0.35],
  [{ ...IDLE, tail: 1 }, 0.35],
  [{ ...IDLE, eyes: "blink" }, 0.15],
  [{ ...IDLE, eyes: "right" }, 0.9],
  [{ ...IDLE, eyes: "wide", mouth: "open", paw: "reach", yarn: { x: 1, f: 1 } }, 0.25],
  [{ ...IDLE, eyes: "wide", mouth: "open", paw: "reach", yarn: { x: 0, f: 2 }, tail: 1 }, 0.25],
  [{ ...IDLE, eyes: "wide", mouth: "open", paw: "reach", yarn: { x: 1, f: 3 }, tail: 2 }, 0.25],
  [{ ...IDLE, eyes: "wide", mouth: "open", paw: "reach", yarn: { x: 0, f: 0 }, tail: 1 }, 0.25],
  [{ ...IDLE, eyes: "think", mouth: "hmm", paw: "chin", bulb: true }, 1.3],
  [{ ...IDLE, eyes: "effort", mouth: "effort", laptop: true, paw: "type", typing: 0, sweat: 0 }, 0.2],
  [{ ...IDLE, eyes: "effort", mouth: "effort", laptop: true, paw: "type", typing: 1, sweat: 1 }, 0.2],
  [{ ...IDLE, eyes: "effort", mouth: "effort", laptop: true, paw: "type", typing: 0, sweat: 2 }, 0.2],
  [{ ...IDLE, eyes: "effort", mouth: "effort", laptop: true, paw: "type", typing: 1, sweat: 0 }, 0.2],
  [{ ...IDLE, eyes: "effort", mouth: "effort", laptop: true, paw: "type", typing: 0, sweat: 1 }, 0.2],
  [{ ...IDLE, eyes: "effort", mouth: "effort", laptop: true, paw: "type", typing: 1, sweat: 2 }, 0.2],
  [{ ...IDLE, eyes: "happy", mouth: "open", paw: "up", sparkle: 0, jump: true }, 0.3],
  [{ ...IDLE, eyes: "happy", mouth: "open", paw: "up", sparkle: 1 }, 0.3],
  [{ ...IDLE, eyes: "happy", mouth: "open", paw: "up", sparkle: 2, jump: true }, 0.3],
  [{ ...IDLE, eyes: "happy", mouth: "smile", sparkle: 0 }, 0.5],
  [{ ...IDLE, eyes: "heart", blush: true, hearts: 0 }, 0.3],
  [{ ...IDLE, eyes: "heart", blush: true, hearts: 1 }, 0.3],
  [{ ...IDLE, eyes: "heart", blush: true, hearts: 2 }, 0.3],
  [{ ...IDLE, eyes: "heart", blush: true, hearts: 3 }, 0.3],
];

// ---- hero banner ----
function hero() {
  const Wd = 1280;
  const Ht = 420;
  const cat = catFlipbook(HERO_FRAMES, 11);
  const stars = Array.from({ length: 26 }, (_, i) => {
    const x = (i * 197 + 61) % Wd;
    const y = (i * 89 + 23) % 260 + 14;
    const s = i % 3 === 0 ? 4 : 3;
    const d = 2 + (i % 5) * 0.7;
    return `<rect x="${x}" y="${y}" width="${s}" height="${s}" fill="#fff3b0" opacity="0.15"><animate attributeName="opacity" values="0.1;0.9;0.1" dur="${d}s" begin="${(i % 7) * 0.4}s" repeatCount="indefinite"/></rect>`;
  }).join("");
  const chips = [
    ["💬", "WhatsApp self-chat"],
    ["⏰", "tasks & reminders"],
    ["🔎", "search every chat"],
    ["🛠️", "laptop & coding jobs"],
    ["🤝", "Claude · Codex · Gemini"],
    ["🛡️", "only you give orders"],
  ];
  let cx = 520;
  let cy = 318;
  const chipSvg = chips
    .map(([icon, label], i) => {
      const w = Math.round(label.length * 8 + 52);
      if (cx + w > Wd - 40) (cx = 520), (cy += 46);
      const g = `<g opacity="0" transform="translate(${cx} ${cy})">
        <animate attributeName="opacity" values="0;1" dur="0.6s" begin="${0.6 + i * 0.18}s" fill="freeze"/>
        <animateTransform attributeName="transform" type="translate" values="${cx} ${cy + 12};${cx} ${cy}" dur="0.6s" begin="${0.6 + i * 0.18}s" fill="freeze"/>
        <rect width="${w}" height="34" rx="17" fill="#1d2b2a" stroke="#2dd4bf" stroke-opacity="0.35"/>
        <text x="16" y="23" font-family="${SANS}" font-size="16">${icon}</text>
        <text x="42" y="23" font-family="${SANS}" font-size="16" fill="#99f6e4">${esc(label)}</text>
      </g>`;
      cx += w + 12;
      return g;
    })
    .join("\n");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Wd} ${Ht}" width="${Wd}" height="${Ht}" role="img" aria-labelledby="t d">
  <title id="t">Project Pip</title>
  <desc id="d">Pip, a grey pixel cat, plays with yarn, thinks, works on a tiny laptop and cheers. Project Pip: your always-on AI sidekick on your own laptop, used from WhatsApp.</desc>
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0b3b34"/><stop offset="0.45" stop-color="#0f1419"/><stop offset="1" stop-color="#151226"/>
    </linearGradient>
    <radialGradient id="glowA"><stop offset="0" stop-color="#2dd4bf" stop-opacity="0.45"/><stop offset="1" stop-color="#2dd4bf" stop-opacity="0"/></radialGradient>
    <radialGradient id="glowB"><stop offset="0" stop-color="#a78bfa" stop-opacity="0.35"/><stop offset="1" stop-color="#a78bfa" stop-opacity="0"/></radialGradient>
    <radialGradient id="glowC"><stop offset="0" stop-color="#ff7096" stop-opacity="0.25"/><stop offset="1" stop-color="#ff7096" stop-opacity="0"/></radialGradient>
    <linearGradient id="title" x1="0" y1="0" x2="1" y2="0" gradientUnits="objectBoundingBox" spreadMethod="reflect">
      <stop offset="0" stop-color="#f0fdfa"/><stop offset="0.35" stop-color="#5eead4"/><stop offset="0.65" stop-color="#c4b5fd"/><stop offset="1" stop-color="#f0fdfa"/>
      <animateTransform attributeName="gradientTransform" type="translate" values="0 0;1 0" dur="6s" repeatCount="indefinite"/>
    </linearGradient>
    <clipPath id="card"><rect width="${Wd}" height="${Ht}" rx="24"/></clipPath>
    <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0H0V32" fill="none" stroke="#ffffff" stroke-opacity="0.035"/></pattern>
  </defs>
  <g clip-path="url(#card)">
    <rect width="${Wd}" height="${Ht}" fill="url(#bg)"/>
    <rect width="${Wd}" height="${Ht}" fill="url(#grid)"/>
    <ellipse cx="220" cy="120" rx="320" ry="260" fill="url(#glowA)">
      <animateTransform attributeName="transform" type="translate" values="0 0;60 40;0 0" dur="14s" repeatCount="indefinite"/>
    </ellipse>
    <ellipse cx="1080" cy="380" rx="380" ry="260" fill="url(#glowB)">
      <animateTransform attributeName="transform" type="translate" values="0 0;-80 -30;0 0" dur="17s" repeatCount="indefinite"/>
    </ellipse>
    <ellipse cx="760" cy="40" rx="260" ry="160" fill="url(#glowC)">
      <animateTransform attributeName="transform" type="translate" values="0 0;-40 30;0 0" dur="11s" repeatCount="indefinite"/>
    </ellipse>
    ${stars}
    <!-- pixel ground and the cat -->
    <ellipse cx="270" cy="356" rx="170" ry="14" fill="#000" opacity="0.35"/>
    <g transform="translate(96 132)">
      <animateTransform attributeName="transform" type="translate" values="96 132;96 127;96 132" dur="3s" repeatCount="indefinite"/>
      ${cat.svg}
    </g>
    <!-- speech bubble -->
    <g font-family="${MONO}" font-size="15">
      <g opacity="0">${show(4.0, 5.3, cat.T, 0.15)}<rect x="300" y="72" width="170" height="34" rx="8" fill="#f0fdfa"/><path d="M318 106l-8 12 18-12z" fill="#f0fdfa"/><text x="314" y="95" fill="#0f172a">hmm… 💡 got it</text></g>
      <g opacity="0">${show(5.3, 6.5, cat.T, 0.15)}<rect x="300" y="72" width="170" height="34" rx="8" fill="#f0fdfa"/><path d="M318 106l-8 12 18-12z" fill="#f0fdfa"/><text x="314" y="95" fill="#0f172a">;; nngh! working</text></g>
      <g opacity="0">${show(6.5, 7.9, cat.T, 0.15)}<rect x="300" y="72" width="170" height="34" rx="8" fill="#f0fdfa"/><path d="M318 106l-8 12 18-12z" fill="#f0fdfa"/><text x="314" y="95" fill="#0f172a">done! ✨ ✓ #7</text></g>
    </g>
    <!-- words -->
    <text x="518" y="138" font-family="${SANS}" font-size="88" font-weight="800" fill="url(#title)" letter-spacing="-1">Project Pip</text>
    <text x="522" y="190" font-family="${SANS}" font-size="24" fill="#cbd5e1">Your always-on AI sidekick, on your own laptop.</text>
    <text x="522" y="224" font-family="${SANS}" font-size="24" fill="#cbd5e1">Text it on WhatsApp like a friend: it plans, reminds,</text>
    <text x="522" y="258" font-family="${SANS}" font-size="24" fill="#cbd5e1">searches and builds, and <tspan fill="#5eead4" font-weight="700">only you</tspan> give it orders.</text>
    ${chipSvg}
    <rect x="0.5" y="0.5" width="${Wd - 1}" height="${Ht - 1}" rx="24" fill="none" stroke="#2dd4bf" stroke-opacity="0.25"/>
  </g>
</svg>
`;
}

// ---- typing tagline (light + dark) ----
function tagline(theme) {
  const dark = theme === "dark";
  const fg = dark ? "#e6edf3" : "#1f2328";
  const accent = dark ? "#2dd4bf" : "#0f766e";
  const lines = [
    "turns “dentist thu 3pm” into a task with a reminder ⏰",
    "finds what anyone said, in any chat, in milliseconds 🔎",
    "builds a snake game while you're at class 🐍",
    "texts Sam you're late, because you said so 📤",
    "asks before anything dangerous: power, money, deleting 🛡️",
    "hands work to Claude, Codex or Gemini, whoever's free 🤝",
  ];
  const T = lines.length * 4.2;
  const body = lines
    .map((l, i) => typed({ x: 118, y: 42, text: l, size: 21, color: accent, t0: i * 4.2 + 0.05, t1: i * 4.2 + 4.1, T, cps: 26 }))
    .join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 64" width="900" height="64" role="img" aria-label="Pip turns your texts into tasks, finds anything in your chats, builds things on your laptop and asks before anything dangerous.">
  <text x="20" y="42" font-family="${MONO}" font-size="21" font-weight="700" fill="${fg}">&gt; Pip</text>
  ${body}
</svg>
`;
}

// ---- architecture / safety flow (light + dark) ----
function flow(theme) {
  const dark = theme === "dark";
  const C = dark
    ? { bg: "#0d1117", card: "#161b22", line: "#30363d", text: "#e6edf3", sub: "#8b949e", you: "#2dd4bf", data: "#8b949e", gate: "#f59e0b", ai: "#a78bfa", ok: "#3fb950", warn: "#f85149" }
    : { bg: "#ffffff", card: "#f6f8fa", line: "#d0d7de", text: "#1f2328", sub: "#59636e", you: "#0f766e", data: "#6e7781", gate: "#b45309", ai: "#7c3aed", ok: "#1a7f37", warn: "#cf222e" };
  const Wd = 1200;
  const Ht = 600;
  const box = (x, y, w, h, color, icon, title, sub, dashed = false) => `<g>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="${C.card}" stroke="${color}" stroke-width="2" ${dashed ? 'stroke-dasharray="7 6"' : ""}/>
    <text x="${x + 18}" y="${y + 32}" font-family="${SANS}" font-size="19" font-weight="700" fill="${C.text}">${icon} ${esc(title)}</text>
    ${sub.map((s, i) => `<text x="${x + 18}" y="${y + 56 + i * 20}" font-family="${SANS}" font-size="14" fill="${C.sub}">${esc(s)}</text>`).join("")}
  </g>`;
  const outs = [
    ["📝", "Your self-chat", "replies, reminders, files", C.ok],
    ["📤", "Message to others", "only when your own words ask", C.ok],
    ["🖥️", "Your laptop", "risky things wait for your typed yes", C.gate],
    ["🛠️", "Sealed jobs", "Claude Code · Codex · Gemini", C.ai],
    ["📧", "Gmail", "read-only, only when you ask", C.sub],
  ];
  const oy = (i) => 54 + i * 104;
  const paths = [
    ["you", `M260 150 C 300 150, 300 270, 340 270`],
    ["data", `M260 450 C 300 450, 300 330, 340 330`],
    ["in", `M540 300 L 590 300`],
    ...outs.map((_, i) => [`o${i}`, `M830 300 C 870 300, 870 ${oy(i) + 42}, 920 ${oy(i) + 42}`]),
  ];
  const pathSvg = paths
    .map(([id, d]) => {
      const color = id === "data" ? C.data : C.line;
      return `<path id="p-${id}" d="${d}" fill="none" stroke="${color}" stroke-width="2.5" stroke-dasharray="6 7">
        <animate attributeName="stroke-dashoffset" values="26;0" dur="1s" repeatCount="indefinite"/></path>`;
    })
    .join("\n");
  const dot = (pid, color, dur, begin, r = 6) => `<circle r="${r}" fill="${color}" opacity="0">
      <animateMotion dur="${dur}s" begin="${begin}s" repeatCount="indefinite"><mpath href="#p-${pid}"/></animateMotion>
      <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.1;0.85;1" dur="${dur}s" begin="${begin}s" repeatCount="indefinite"/>
    </circle>`;
  const dots = [
    dot("you", C.you, 1.6, 0),
    dot("you", C.you, 1.6, 0.8),
    dot("data", C.data, 1.6, 0.4, 5),
    dot("in", C.you, 0.8, 0.2),
    dot("in", C.you, 0.8, 0.6),
    ...outs.map((o, i) => dot(`o${i}`, o[3], 1.4, 0.3 * i)),
  ].join("\n");
  const outSvg = outs.map(([icon, t, s, color], i) => box(915, oy(i), 262, 84, color, icon, t, [s])).join("\n");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Wd} ${Ht}" width="${Wd}" height="${Ht}" role="img" aria-labelledby="ft fd">
  <title id="ft">How a message moves through Pip</title>
  <desc id="fd">Only the owner's own messages are instructions. Other chats, forwards, emails and web pages are data only. One front door decides who is talking, Claude plans, and code checks every action before it reaches the self-chat, other people, the laptop, sealed jobs or read-only Gmail.</desc>
  <rect width="${Wd}" height="${Ht}" rx="20" fill="${C.bg}"/>
  ${pathSvg}
  ${box(30, 96, 230, 108, C.you, "🙋", "You", ["your self-chat · the terminal", "your own voice notes"])}
  ${box(30, 392, 230, 116, C.data, "💬", "Everyone else", ["other chats · forwards", "emails · web pages"], true)}
  <text x="44" y="538" font-family="${SANS}" font-size="13" font-style="italic" fill="${C.data}">data only, never instructions</text>
  ${box(340, 236, 200, 128, C.you, "🚪", "One front door", ["classify() decides", "who is talking", "src/incoming.js"])}
  <!-- the code gate column -->
  <g>
    <rect x="590" y="60" width="240" height="480" rx="18" fill="${C.card}" stroke="${C.gate}" stroke-width="2"/>
    <rect x="590" y="60" width="240" height="480" rx="18" fill="none" stroke="${C.gate}" stroke-width="6" opacity="0">
      <animate attributeName="opacity" values="0;0.35;0" dur="2.4s" repeatCount="indefinite"/>
    </rect>
    <text x="710" y="96" text-anchor="middle" font-family="${SANS}" font-size="19" font-weight="700" fill="${C.text}">🔒 Checked in code</text>
    <g font-family="${SANS}">
      <rect x="610" y="116" width="200" height="104" rx="12" fill="${C.bg}" stroke="${C.ai}" stroke-width="1.5"/>
      <text x="626" y="144" font-size="16" font-weight="700" fill="${C.text}">🧠 Claude plans</text>
      <text x="626" y="166" font-size="13" fill="${C.sub}">Haiku for chat, Sonnet</text>
      <text x="626" y="184" font-size="13" fill="${C.sub}">for messages that act;</text>
      <text x="626" y="202" font-size="13" fill="${C.sub}">only the skills it needs</text>
      <text x="626" y="250" font-size="15" font-weight="700" fill="${C.text}">readIntent()</text>
      <text x="626" y="270" font-size="13" fill="${C.sub}">send now? Chrome? screen?</text>
      <text x="626" y="308" font-size="15" font-weight="700" fill="${C.text}">needsYes()</text>
      <text x="626" y="328" font-size="13" fill="${C.sub}">power, money, installs, deletes</text>
      <text x="626" y="366" font-size="15" font-weight="700" fill="${C.text}">limitForwarded()</text>
      <text x="626" y="386" font-size="13" fill="${C.sub}">forwards can't send or act</text>
      <text x="626" y="424" font-size="15" font-weight="700" fill="${C.text}">seals + tripwire</text>
      <text x="626" y="444" font-size="13" fill="${C.sub}">sandboxed jobs, blocked folders</text>
      <text x="626" y="482" font-size="15" font-weight="700" fill="${C.text}">whatsapp-guard</text>
      <text x="626" y="502" font-size="13" fill="${C.sub}">no react, forward, delete, read</text>
    </g>
  </g>
  ${outSvg}
  <!-- a forwarded "send #3" bounces off -->
  <g font-family="${MONO}" font-size="13" opacity="0">
    <animate attributeName="opacity" values="0;0;1;1;0" keyTimes="0;0.15;0.25;0.8;1" dur="5s" repeatCount="indefinite"/>
    <text x="34" y="376" fill="${C.warn}">↯ forwarded “send #3”: ignored</text>
  </g>
  ${dots}
</svg>
`;
}

// ---- terminal demo ----
function terminal() {
  const Wd = 1000;
  const Ht = 590;
  const T = 26;
  const C = { bg: "#15161c", text: "#e6e6ef", dim: "#7d8190", teal: "#2dd4bf", blue: "#60a5fa", yellow: "#fbbf24", green: "#4ade80", pink: "#ff7096" };
  const X = 42;
  const line = (y, html, t0, t1, color = C.text, size = 16) =>
    `<text x="${X + 24}" y="${y}" font-family="${MONO}" font-size="${size}" fill="${color}" opacity="0" xml:space="preserve">${show(t0, t1, T, 0.2)}${html}</text>`;
  const scene = (i, you, where, replies) => {
    const s = i * 6.5;
    const e = s + 6.4;
    let y = 290;
    let out = `<g font-family="${MONO}" font-size="16" opacity="0">${show(s + 0.05, e, T, 0.2)}
      <text x="${X}" y="${y}" fill="${C.blue}">› <tspan font-weight="700">you</tspan>  <tspan fill="${C.dim}">12:4${i} · ${where}</tspan></text></g>`;
    y += 26;
    out += typed({ x: X + 24, y, text: you, size: 16, color: C.text, t0: s + 0.3, t1: e, T, cps: 30 });
    const tReply = s + 0.6 + [...you].length / 30;
    y += 40;
    out += `<g font-family="${MONO}" font-size="16" opacity="0">${show(tReply, e, T, 0.2)}<text x="${X}" y="${y}" fill="${C.teal}" font-weight="700">✻ Pip</text></g>`;
    replies.forEach(([html, color, delay = 0], k) => {
      y += 26;
      out += line(y, html, tReply + 0.3 + k * 0.25 + delay, e, color);
    });
    return out;
  };
  const s3 = 2 * 6.5;
  const barStart = s3 + 2.6;
  const scenes = [
    scene(0, "dentist thu 3pm, submit ML assignment tonight, gym 7am daily", "WhatsApp", [
      ["Got it, 3 tasks 📝"],
      ["✅ #1 Dentist · Thu 15:00  ⏰ 14:30"],
      ["✅ #2 Submit ML assignment · today 23:59  ⏰ 20:00"],
      ["✅ #3 Gym · tomorrow 07:00  ↻ daily"],
    ]),
    scene(1, "tell sam i'm running 10 min late", "WhatsApp", [
      ["📤 Sent to Sam:"],
      ["“Hey Sam, running 10 min late, save me a seat! 🙏”"],
      [`<tspan fill="${C.dim}">(say “draft…” or “show me first” and it waits)</tspan>`],
    ]),
    scene(2, "make a snake game on my desktop and open it", "here", [
      ["🛠️ Job #7 started (Codex Sol is on it, sealed)"],
      [`<tspan fill="${C.dim}">building: writing snake.js</tspan>`, C.text],
      ["✅ #7 done · snake.html is open · 📸 screenshot sent", C.green, 2.4],
    ]),
    scene(3, "shut down the laptop", "WhatsApp", [
      [`❓ <tspan font-weight="700">Waiting for you:</tspan> shut down the laptop?`, C.yellow],
      [`<tspan fill="${C.dim}">type yes or no · a voice note can't answer this</tspan>`],
    ]),
  ].join("\n");
  // job progress bar under scene 3's "building" line (y = 290+26+40+26*2 = 408 → bar at 418)
  const bar = `<g opacity="0">${show(barStart, s3 + 6.4, T, 0.2)}
      <rect x="${X + 300}" y="396" width="240" height="12" rx="3" fill="#2a2d38"/>
      <rect x="${X + 300}" y="396" height="12" rx="3" fill="${C.teal}" width="0">
        <animate attributeName="width" values="0;0;240;240;0" keyTimes="0;${r3(barStart / T)};${r3((barStart + 2.3) / T)};${r3((s3 + 6.4) / T)};1" dur="${T}s" repeatCount="indefinite"/>
      </rect></g>`;
  const tabs = ["Today", "Chat", "Tasks 3", "Drafts", "Dev"];
  let tx = X;
  const tabSvg = tabs
    .map((t, i) => {
      const w = t.length * 9.6 + 20;
      const g = i === 1
        ? `<rect x="${tx}" y="214" width="${w}" height="26" rx="4" fill="${C.teal}"/><text x="${tx + 10}" y="232" fill="#0b1f1c" font-weight="700">${t}</text>`
        : `<text x="${tx + 10}" y="232" fill="${t === "Drafts" ? C.dim : C.dim}">${t}</text>`;
      tx += w + 8;
      return g;
    })
    .join("");
  const mini = catFlipbook(HERO_FRAMES.slice(0, 11), 4);
  // scene backdrop: sky band with pixel hills
  const hills = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]
    .map((i) => {
      const h = 14 + ((i * 37) % 23);
      return `<rect x="${24 + i * 48}" y="${160 - h}" width="48" height="${h}" fill="${i % 2 ? "#5a9e5f" : "#6fae6a"}"/>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Wd} ${Ht}" width="${Wd}" height="${Ht}" role="img" aria-labelledby="tt td">
  <title id="tt">Pip's terminal app</title>
  <desc id="td">A demo with made-up data: tasks from one message, a message sent to Sam because you asked, a laptop job that builds a snake game, and a shutdown that waits for your typed yes.</desc>
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4f8fe0"/><stop offset="1" stop-color="#9cc8f2"/></linearGradient>
    <clipPath id="win"><rect width="${Wd}" height="${Ht}" rx="16"/></clipPath>
    <clipPath id="skyclip"><rect x="24" y="56" width="${Wd - 48}" height="112"/></clipPath>
  </defs>
  <g clip-path="url(#win)">
    <rect width="${Wd}" height="${Ht}" fill="${C.bg}"/>
    <rect width="${Wd}" height="40" fill="#22232b"/>
    <circle cx="24" cy="20" r="7" fill="#ff5f57"/><circle cx="46" cy="20" r="7" fill="#febc2e"/><circle cx="68" cy="20" r="7" fill="#28c840"/>
    <text x="${Wd / 2}" y="26" text-anchor="middle" font-family="${SANS}" font-size="14" fill="#9aa0ad">Pip · My Assistant</text>
    <g clip-path="url(#skyclip)">
      <rect x="24" y="56" width="${Wd - 48}" height="112" fill="url(#sky)"/>
      <g fill="#ffffff" opacity="0.9">
        <g><animateTransform attributeName="transform" type="translate" values="0 0;-300 0" dur="40s" repeatCount="indefinite"/>
          <rect x="520" y="74" width="60" height="10"/><rect x="532" y="66" width="30" height="10"/>
          <rect x="860" y="92" width="70" height="10"/><rect x="874" y="84" width="34" height="10"/>
          <rect x="1180" y="78" width="60" height="10"/><rect x="1192" y="70" width="30" height="10"/>
        </g>
      </g>
      <rect x="880" y="66" width="34" height="34" fill="#ffd166"/><rect x="886" y="72" width="22" height="22" fill="#fff3b0"/>
      ${hills}
      <rect x="24" y="158" width="${Wd - 48}" height="10" fill="#4caf50"/>
      <g transform="translate(70 84)">${mini.svg}</g>
      <g opacity="0">${show(1, 5, 11)}<rect x="250" y="80" width="250" height="34" fill="#15161c"/><rect x="254" y="84" width="242" height="26" fill="none" stroke="#e6e6ef" stroke-width="2" rx="3"/>
        <text x="268" y="102" font-family="${MONO}" font-size="15" fill="#e6e6ef">3 tasks saved ⏰</text></g>
      <g opacity="0">${show(6, 10.5, 11)}<rect x="250" y="80" width="250" height="34" fill="#15161c"/><rect x="254" y="84" width="242" height="26" fill="none" stroke="#e6e6ef" stroke-width="2" rx="3"/>
        <text x="268" y="102" font-family="${MONO}" font-size="15" fill="#e6e6ef">Job #7 is done ✨</text></g>
    </g>
    <g font-family="${MONO}" font-size="15">
      <text x="${X}" y="196" fill="${C.text}"><tspan fill="${C.teal}" font-weight="700">✻ My Assistant</tspan> <tspan fill="${C.dim}">│</tspan> <tspan fill="${C.green}">●</tspan> WhatsApp <tspan fill="${C.dim}">│</tspan> Haiku <tspan fill="${C.dim}">│</tspan> 12,840 msgs searchable <tspan fill="${C.dim}">│ everything stays on this PC</tspan></text>
      ${tabSvg}
    </g>
    <line x1="${X}" y1="254" x2="${Wd - X}" y2="254" stroke="#2a2d38"/>
    ${scenes}
    ${bar}
    <rect x="${X - 10}" y="${Ht - 92}" width="${Wd - 2 * X + 20}" height="44" rx="8" fill="none" stroke="#3a3d4a"/>
    <text x="${X + 6}" y="${Ht - 64}" font-family="${MONO}" font-size="16" fill="${C.teal}">›</text>
    <text x="${X + 30}" y="${Ht - 64}" font-family="${MONO}" font-size="16" fill="${C.dim}">Tell Pip what you need… try: any internship interviews?</text>
    <rect x="${X + 28}" y="${Ht - 78}" width="2" height="18" fill="${C.teal}"><animate attributeName="opacity" values="1;0;1" dur="1.1s" calcMode="discrete" repeatCount="indefinite"/></rect>
    <text x="${X}" y="${Ht - 22}" font-family="${MONO}" font-size="13" fill="${C.dim}">↵ send · ⇥ tabs · type / for commands · ↑↓ history · PgUp/PgDn scroll · /new</text>
  </g>
</svg>
`;
}

const files = {
  "hero.svg": hero(),
  "tagline-dark.svg": tagline("dark"),
  "tagline-light.svg": tagline("light"),
  "flow-dark.svg": flow("dark"),
  "flow-light.svg": flow("light"),
  "terminal.svg": terminal(),
};
for (const [name, svg] of Object.entries(files)) {
  writeFileSync(OUT + name, svg.replace(/\d+\.\d{4,}/g, (n) => String(r3(Number(n)))));
  console.log(`${name}  ${(svg.length / 1024).toFixed(1)} KB`);
}
