// Pip: the assistant's pixel mascot — an original grey tabby cat. Drawn with half-block characters (2 pixels per cell).
//
// Moods:     idle · walk · think · work · happy · alert · pet · sleep
// Idle fun:  bats its yarn · grooms its paw · chases a butterfly · yawns & stretches · waves · purrs · looks around
// Little life: blinks, ear twitches, tail swishes, sparkles when happy, a lightbulb when it gets an idea,
//              sweats and types on a tiny laptop while working, gets sleepy at night.

// ---- canvas layout (pixels) ----
const YARN_W = 8; // play area on the left
const CX = YARN_W + 2; // cat's left edge (2 px of room for a raised paw)
const CAT_W = 18;
export const W = CX + CAT_W + 4; // + room for the tail
export const H = 20; // 4 rows of headroom (butterfly, hearts, bulb) + 16 rows of cat
const CY = 4; // cat's top row (one less while jumping)

const PALETTE = {
  o: "#2b2b36", // outline
  g: "#a7a8b7", // fur
  G: "#82838f", // fur shade
  d: "#60616f", // stripes
  w: "#f7f7fa", // white
  W: "#dcdde6", // white shade
  P: "#ff8fa6", // inner ear
  p: "#ff9fb2", // tongue / open mouth
  n: "#ff7f99", // nose
  c: "#ffbccb", // blush
  k: "#15151b", // eyes / mouth
  e: "#ffffff", // eye shine
  s: "#7cc7ff", // sweat
  S: "#d2ecff", // sweat highlight
  y: "#ff7096", // yarn
  Y: "#c2406a", // yarn strands
  h: "#ff4d6d", // hearts
  b: "#ffd166", // bulb glow
  B: "#fff3b0", // bulb shine / sparkles
  f: "#ffb347", // butterfly wings
  F: "#ff7fbf", // butterfly wing tips
  l: "#3a3f4b", // laptop lid
  L: "#c9ccd6", // laptop base
  m: "#9bf6a3", // laptop light
  v: "#8b7cf7", // night cap
  V: "#6f5ce8", // night cap shade
  r: "#ff6b81", // scarf
  R: "#e8556d", // scarf shade
};

// Sitting cat, 18×16. E = eyes (2×2 each), M = mouth (2×1), N = nose, C = cheeks, L/R = front paws.
const half = [
  "...oo....",
  "..oggo...",
  "..ogPgo..",
  ".ogPPgooo",
  ".oggggdgd",
  "ogggggggg",
  "oGgEEgggg",
  "oGgEEgggg",
  "oGCgwwwwN",
  "oGggwwwwM",
  ".oGgwwwww",
  "..ooGgwww",
  ".oGgggwWw",
  ".oGggwwww",
  ".oGgLLwww",
  "..ooooooo",
];
const CAT = half.map((row) => row + [...row].reverse().join("").replace(/L/g, "R"));

const EYES = {
  open: ["ek", "kk"],
  right: ["ke", "kk"],
  blink: ["gg", "kk"],
  happy: ["kk", "gg"],
  sleep: ["gg", "kk"],
  think: ["kk", "kg"],
  wide: ["kk", "kk"],
  heart: ["hh", "hh"],
  effort: ["kg", "gk"], // mirrored for the right eye → > <
};
const MOUTH = { smile: "kk", open: "pp", effort: "kw", sleep: "ww", tongue: "kp", hmm: "wk" };

// overlays: [row, col, key] in cat coordinates (col may be <0 or >17)
const TAIL = [
  [[9, 19, "o"], [10, 18, "o"], [10, 19, "g"], [10, 20, "o"], [11, 18, "o"], [11, 19, "d"], [11, 20, "o"], [12, 17, "o"], [12, 18, "g"], [12, 19, "o"], [13, 17, "g"], [13, 18, "o"]],
  [[10, 20, "o"], [11, 19, "o"], [11, 20, "g"], [11, 21, "o"], [12, 18, "o"], [12, 19, "d"], [12, 20, "o"], [13, 17, "g"], [13, 18, "g"], [13, 19, "o"]],
  [[11, 21, "o"], [12, 19, "o"], [12, 20, "g"], [12, 21, "o"], [13, 18, "o"], [13, 19, "g"], [13, 20, "d"], [13, 21, "o"], [14, 17, "g"], [14, 18, "g"], [14, 19, "o"]],
];
const PAWS = {
  up: [[7, -1, "o"], [7, 0, "o"], [8, -2, "o"], [8, -1, "w"], [8, 0, "w"], [8, 1, "o"], [9, -2, "o"], [9, -1, "w"], [9, 0, "w"], [9, 1, "o"], [10, -1, "o"], [10, 0, "G"], [11, 1, "G"]],
  reach: [[13, -2, "o"], [13, -1, "w"], [13, 0, "w"], [14, -2, "o"], [14, -1, "w"], [14, 0, "o"], [15, -1, "o"]],
  chin: [[10, 5, "w"], [10, 6, "w"], [11, 4, "o"], [11, 5, "w"], [11, 6, "W"], [12, 5, "o"], [12, 6, "o"]],
  lick: [[9, 6, "w"], [9, 7, "w"], [10, 6, "w"], [10, 7, "W"], [11, 6, "o"], [11, 7, "o"], [10, 5, "o"]],
  stretch: [[14, -2, "o"], [14, -1, "w"], [14, 0, "w"], [15, -2, "o"], [15, -1, "o"], [14, 18, "w"], [14, 19, "w"], [14, 20, "o"], [15, 19, "o"], [15, 20, "o"]],
};
const LAPTOP = [
  ...[3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].flatMap((c) => [[12, c, "l"], [13, c, "l"]]),
  [12, 8, "m"], [12, 9, "m"],
  ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((c) => [14, c, "L"]),
];
const SWEAT = [
  [[2, -1, "S"], [3, -1, "s"], [1, 18, "S"], [2, 18, "s"]],
  [[4, -1, "S"], [5, -1, "s"], [3, 19, "S"], [4, 19, "s"]],
  [[6, -2, "s"], [5, 19, "S"], [6, 19, "s"], [1, -1, "S"]],
];
const YARN = [
  [".yyy.", "yYyyy", "yyYyy", "yyyYy", ".yyy."],
  [".yyy.", "yyyYy", "yyYyy", "yYyyy", ".yyy."],
  [".yYy.", "yyYyy", "yyYyy", "yyYyy", ".yYy."],
  [".yyy.", "yyyyy", "YYYYY", "yyyyy", ".yyy."],
];
const HEART = [".h.h.", "hhhhh", ".hhh.", "..h.."];
const BULB = [".bb.", "bBBb", "bbbb", ".oo."];
const BUTTERFLY = [["ff.ff", "FfoFf", ".f.f."], [".fof.", "..o..", "....."], ["ff.ff", "FfoFf", ".f.f."]];
const WHISKERS = [[9, -2, "W"], [9, -1, "W"], [10, -1, "W"], [9, 18, "W"], [9, 19, "W"], [10, 18, "W"]];
// A soft night cap for sleeping (draped over the left ear, pompom hanging) and a scarf for winter days.
const CAP = [
  [-2, 1, "B"], [-1, 1, "V"], [-1, 2, "v"], [-1, 3, "v"], [-1, 4, "v"],
  [0, 2, "v"], [0, 3, "V"], [0, 4, "v"], [0, 5, "v"], [1, 3, "V"], [1, 4, "v"], [1, 5, "v"],
];
const SCARF = [
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map((c) => [10, c, c % 3 === 0 ? "R" : "r"]),
  [11, 2, "r"], [11, 3, "R"], [12, 2, "R"], [12, 3, "r"], [13, 3, "R"],
];

// pose: { eyes, mouth, jump, tail, paw, sweat, yarn{x,f}, laptop, typing, hearts, bulb, butterfly{x,y,f},
//         sparkle, blush, earTwitch, yawn, flip }
export function pixels(pose) {
  const grid = Array.from({ length: H }, () => Array(W).fill(null));
  const top = pose.jump ? CY - 1 : CY;
  const put = (r, c, key) => {
    if (r >= 0 && r < H && c >= 0 && c < W) grid[r][c] = key === "." ? null : PALETTE[key] || null;
  };
  const sprite = (rows, r0, c0) => rows.forEach((row, r) => [...row].forEach((k, c) => k !== "." && put(r0 + r, c0 + c, k)));
  const cat = (list) => list.forEach(([r, c, k]) => put(top + r, CX + c, k));

  if (pose.yarn) {
    sprite(YARN[pose.yarn.f % YARN.length], 15, pose.yarn.x);
    for (let c = pose.yarn.x + 5; c < CX; c++) put(19, c, "Y");
  }

  const eyes = EYES[pose.eyes] || EYES.open;
  const mirror = (s) => [...s].reverse().join("");
  const mouth = MOUTH[pose.mouth] || MOUTH.smile;
  const pawAway = ["up", "reach", "chin", "lick", "type"].includes(pose.paw);
  CAT.forEach((row, r) => {
    [...row].forEach((ch, c) => {
      let k = ch;
      if (ch === "E") k = c < 9 ? eyes[r - 6][c - 3] : mirror(pose.eyes === "effort" ? eyes[r - 6] : eyes[r - 6])[c - 13];
      else if (ch === "M") k = mouth[c - 8];
      else if (ch === "N") k = "n";
      else if (ch === "C") k = pose.blush ? "c" : "g";
      else if (ch === "L") k = pawAway ? (pose.paw === "type" ? (pose.typing % 2 ? "W" : "w") : "G") : "w";
      else if (ch === "R") k = pose.paw === "type" ? (pose.typing % 2 ? "w" : "W") : "w";
      if (k !== ".") put(top + r, CX + c, k);
    });
  });
  cat(WHISKERS);
  if (pose.earTwitch) cat([[0, 3, "."], [0, 4, "."], [1, 2, "."], [1, 3, "o"], [1, 4, "o"]]);
  if (pose.yawn) cat([[9, 7, "k"], [9, 8, "k"], [9, 9, "k"], [9, 10, "k"], [10, 8, "p"], [10, 9, "p"]]);

  cat(TAIL[(pose.tail || 0) % TAIL.length]);
  if (PAWS[pose.paw]) cat(PAWS[pose.paw]);
  if (pose.scarf) cat(SCARF);
  if (pose.cap) cat(CAP);
  if (pose.laptop) cat(LAPTOP);
  if (pose.sweat !== null && pose.sweat !== undefined) cat(SWEAT[pose.sweat % SWEAT.length]);

  if (pose.hearts !== undefined && pose.hearts !== null) {
    const rise = pose.hearts % 4;
    sprite(HEART, Math.max(0, 3 - rise), CX + 1 + (rise % 2));
    sprite(HEART, Math.max(0, 2 - ((rise + 2) % 4)), CX + 12 - (rise % 2));
  }
  if (pose.bulb) sprite(BULB, 0, CX + 15);
  if (pose.butterfly) sprite(BUTTERFLY[pose.butterfly.f % BUTTERFLY.length], pose.butterfly.y, pose.butterfly.x);
  if (pose.sparkle !== undefined && pose.sparkle !== null) {
    const spots = [[1, CX - 1], [0, CX + 17], [3, CX + 20], [2, CX + 3], [1, CX + 9]];
    for (let i = 0; i < spots.length; i++) if ((i + pose.sparkle) % 3 === 0) put(spots[i][0], spots[i][1], "B");
  }

  return pose.flip ? grid.map((row) => [...row].reverse()) : grid;
}

// Pixel grid → text rows of { ch, fg, bg } (half blocks: top pixel = foreground, bottom pixel = background).
export function toCells(grid) {
  const out = [];
  for (let y = 0; y < grid.length; y += 2) {
    const top = grid[y];
    const bottom = grid[y + 1] || [];
    const row = [];
    for (let x = 0; x < top.length; x++) {
      const t = top[x];
      const b = bottom[x] ?? null;
      if (!t && !b) row.push({ ch: " " });
      else if (t && !b) row.push({ ch: "▀", fg: t });
      else if (!t && b) row.push({ ch: "▄", fg: b });
      else row.push({ ch: "▀", fg: t, bg: b });
    }
    out.push(row);
  }
  return out;
}

export { PALETTE };

// ---- behaviour ----

import { seasonAt } from "./scene.js";

const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = (list) => list[rand(0, list.length - 1)];
const IDLE_FUN = ["yarn", "yarn", "groom", "butterfly", "butterfly", "yawn", "wave", "purr", "look"];
const IDLE_LINES = { yarn: "yarn! ♪", groom: "*lick lick*", butterfly: "ooh, a butterfly!", yawn: "*yaaawn*", wave: "hi hi! 👋", purr: "prrrr…", look: null, stargaze: "✦ so many stars…" };

export function createPip() {
  const now = Date.now();
  return {
    x: 2, target: 2, dir: 1,
    mode: "idle", modeUntil: 0, thinkSince: 0,
    fun: "yarn", funStart: 0, funUntil: now + 6000,
    nextMove: now + 9000, blinkAt: now + 2500, twitchAt: now + 4000,
    look: "open", lookUntil: 0, lastActivity: now,
    bubble: null, bubbleUntil: 0, frame: 0, bulbUntil: 0,
  };
}

export function say(pip, text, ms = 3500) {
  pip.bubble = text;
  pip.bubbleUntil = Date.now() + ms;
}

export function react(pip, mode, ms = 1800, text) {
  pip.mode = mode;
  pip.modeUntil = Date.now() + ms;
  pip.lastActivity = Date.now();
  if (text) say(pip, text, Math.max(ms, 2500));
}

export function poke(pip) {
  pip.lastActivity = Date.now();
  if (pip.mode === "sleep") {
    pip.mode = "alert";
    pip.modeUntil = Date.now() + 900;
    say(pip, "mrrp? I'm awake!", 2000);
  }
}

// One tick (~5 per second). thinking: waiting for Claude. working: indexing, jobs or a long Claude answer.
export function step(pip, { maxX, thinking, working }) {
  const now = Date.now();
  pip.frame++;
  if (pip.bubble && now > pip.bubbleUntil) pip.bubble = null;
  pip.x = Math.min(pip.x, Math.max(0, maxX));
  const night = new Date().getHours() >= 23 || new Date().getHours() < 6;

  if (thinking) {
    if (pip.mode !== "think" && pip.mode !== "work") pip.thinkSince = now;
    pip.mode = now - pip.thinkSince > 2500 ? "work" : "think"; // quick think; long answers → try really hard
    pip.lastActivity = now;
  } else if (working && !["happy", "alert", "pet"].includes(pip.mode)) {
    pip.mode = "work";
  } else if (pip.mode === "think" || pip.mode === "work") {
    pip.mode = "happy"; // got it!
    pip.modeUntil = now + 1600;
    pip.bulbUntil = now + 1600;
  } else if (["happy", "alert", "pet"].includes(pip.mode) && now > pip.modeUntil) {
    pip.mode = "idle";
  } else if (pip.mode === "sleep" && now < pip.modeUntil) {
    // a requested nap (/nap) keeps going
  } else if (pip.mode !== "sleep" && now - pip.lastActivity > (night ? 45_000 : 120_000)) {
    pip.mode = "sleep";
  }

  if (pip.mode === "idle") {
    if (now > pip.funUntil) {
      pip.fun = night && Math.random() < 0.5 ? pick(["yawn", "stargaze", "stargaze"]) : pick(IDLE_FUN);
      pip.funStart = pip.frame;
      pip.funUntil = now + rand(5000, 10000);
      if (IDLE_LINES[pip.fun] && Math.random() < 0.6 && !pip.bubble) say(pip, IDLE_LINES[pip.fun], 2200);
    }
    if (now > pip.nextMove && maxX > 4 && pip.fun === "look") {
      pip.target = rand(0, maxX);
      if (Math.abs(pip.target - pip.x) > 3) pip.mode = "walk";
      pip.nextMove = now + rand(10000, 20000);
    }
    if (now > pip.lookUntil && Math.random() < 0.02) {
      pip.look = pick(["open", "right", "open"]);
      pip.lookUntil = now + rand(1200, 3000);
    }
  }
  if (pip.mode === "walk") {
    if (pip.frame % 2 === 0) {
      pip.dir = pip.target > pip.x ? 1 : -1;
      pip.x += pip.dir;
    }
    if (pip.x === pip.target) {
      pip.mode = "idle";
      pip.dir = 1;
    }
  }
}

// Yarn game: bat it, it rolls away, rolls back, rest (40 ticks a round).
function yarnGame(t) {
  t %= 40;
  if (t < 6) return { paw: "up", yarn: { x: 3, f: 0 }, eyes: "open" };
  if (t < 9) return { paw: "reach", yarn: { x: 2, f: t }, eyes: "open", mouth: "open" };
  if (t < 14) return { paw: "down", yarn: { x: Math.max(0, 2 - (t - 9)), f: t }, eyes: "open" };
  if (t < 24) return { paw: "down", yarn: { x: Math.min(3, (t - 14) >> 1), f: t }, eyes: "open" };
  return { paw: "down", yarn: { x: 3, f: 0 } };
}

export function pose(pip, { typing }) {
  const now = Date.now();
  const blinking = now > pip.blinkAt;
  if (now > pip.blinkAt + 160) pip.blinkAt = now + rand(2500, 5500);
  const earTwitch = now > pip.twitchAt && now < pip.twitchAt + 250;
  if (now > pip.twitchAt + 250) pip.twitchAt = now + rand(4000, 9000);
  const f = pip.frame;
  const flip = pip.dir < 0;
  const tail = Math.floor(f / 3) % 3;
  const restingYarn = { x: 3, f: 0 };
  // A scarf on winter days (Dec–Feb), and a night cap while sleeping — just because it's cute.
  const base = { tail, earTwitch, flip, yarn: restingYarn, bulb: now < pip.bulbUntil, scarf: seasonAt() === "winter" };

  switch (pip.mode) {
    case "think":
      return { ...base, eyes: blinking ? "blink" : "think", mouth: "hmm", paw: "chin" };
    case "work":
      return { ...base, eyes: "effort", mouth: "effort", paw: "type", laptop: true, typing: f, sweat: Math.floor(f / 2) % 3, blush: true, jump: f % 10 === 0, tail: f % 3 };
    case "happy":
      return { ...base, eyes: "happy", mouth: "open", paw: f % 4 < 2 ? "up" : "down", blush: true, jump: f % 4 < 2, sparkle: f };
    case "alert":
      return { ...base, eyes: "wide", mouth: "open", paw: "down", jump: f % 6 < 3, tail: 0 };
    case "pet":
      return { ...base, eyes: f % 10 < 7 ? "happy" : "heart", mouth: "smile", paw: "down", blush: true, hearts: Math.floor(f / 2) };
    case "sleep":
      return { ...base, eyes: "sleep", mouth: "sleep", paw: "down", tail: 2, jump: false, yawn: false, cap: true };
    case "walk":
      return { ...base, eyes: blinking ? "blink" : "right", mouth: "smile", paw: f % 4 < 2 ? "reach" : "down", jump: f % 4 === 1, yarn: null };
    default: {
      const t = pip.frame - pip.funStart;
      const eyes = blinking ? "blink" : typing ? "open" : pip.look;
      switch (pip.fun) {
        case "yarn": {
          const g = yarnGame(t);
          return { ...base, ...g, eyes: blinking ? "blink" : g.eyes, mouth: g.mouth || "smile" };
        }
        case "groom":
          return { ...base, eyes: "happy", mouth: t % 4 < 2 ? "tongue" : "smile", paw: t % 8 < 6 ? "lick" : "down" };
        case "butterfly": {
          const bx = CX + 5 + Math.round(Math.sin(t / 4) * 9);
          const by = 1 + Math.round((Math.cos(t / 3) + 1) * 0.8);
          const swipe = t % 24 > 18;
          return { ...base, eyes: bx > CX + 8 ? "right" : "open", mouth: swipe ? "open" : "smile", paw: swipe ? "up" : "down", butterfly: { x: bx, y: by, f: t }, jump: swipe && t % 2 === 0 };
        }
        case "yawn": {
          const p = t % 30;
          if (p < 8) return { ...base, eyes: "sleep", yawn: true, paw: "down" };
          if (p < 16) return { ...base, eyes: "happy", mouth: "smile", paw: "stretch" };
          return { ...base, eyes, mouth: "smile", paw: "down" };
        }
        case "wave":
          return { ...base, eyes: "happy", mouth: "open", paw: t % 4 < 2 ? "up" : "down", blush: true };
        case "purr":
          return { ...base, eyes: "happy", mouth: "smile", paw: "down", blush: true, tail: Math.floor(t / 5) % 3 };
        case "stargaze": // head up, eyes wide, little sparkles — night only
          return { ...base, eyes: "wide", mouth: t % 14 < 4 ? "open" : "smile", paw: "down", sparkle: Math.floor(t / 2), jump: false };
        default:
          return { ...base, eyes, mouth: "smile", paw: "down" };
      }
    }
  }
}

// Text extras above Pip's head.
export function aura(pip) {
  const f = pip.frame;
  if (pip.mode === "pet") return { text: f % 6 < 3 ? "   prrr ♥" : "  ♥ prrr", color: PALETTE.h };
  if (pip.mode === "sleep") return { text: ["    z", "    zZ", "   zZz", ""][Math.floor(f / 5) % 4], color: "#9aa3ad" };
  if (pip.mode === "alert") return { text: "      !", color: "#ffd166" };
  if (pip.mode === "think") return { text: ["    ( ? )", "   ( ?? )", "  ( ... )", "   ( ! )"][Math.floor(f / 6) % 4], color: "#c4b5fd" };
  if (pip.mode === "work") return { text: ["   ;; nngh!", "  ;;; nngh!!", "   ;; hnng!"][Math.floor(f / 4) % 3], color: PALETTE.s };
  if (pip.mode === "idle" && pip.fun === "purr") return { text: "    ~ prrr ~", color: "#c4b5fd" };
  if (pip.mode === "idle" && pip.fun === "stargaze") return { text: ["   ✦ ˚ · ✦", "   · ✦ ˚ ·", "   ˚ · ✦ ˚"][Math.floor(f / 5) % 3], color: "#c4b5fd" };
  return null;
}
