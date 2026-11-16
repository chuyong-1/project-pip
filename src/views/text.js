// Text for the terminal screen: colours, widths, wrapping, and the "line" every view is built from.
// (Moved out of src/tui.js on 2026-11-16, as it was. No Ink or React here: plain strings and objects.)

export const TEAL = "#2bb5a0";
export const PRI = { high: "#ef4444", normal: "#f59e0b", low: "#22c55e" };

// A colour sweep across a word, teal → violet, one colour per letter.
export const SWEEP = [[43, 181, 160], [96, 165, 250], [167, 139, 250]];
export function sweep(text) {
  const chars = [...text];
  return chars.map((ch, i) => {
    const t = chars.length > 1 ? (i / (chars.length - 1)) * (SWEEP.length - 1) : 0;
    const a = SWEEP[Math.floor(t)];
    const b = SWEEP[Math.min(SWEEP.length - 1, Math.floor(t) + 1)];
    const mix = (k) => Math.round(a[k] + (b[k] - a[k]) * (t - Math.floor(t)));
    return [ch, `#${[0, 1, 2].map((k) => mix(k).toString(16).padStart(2, "0")).join("")}`];
  });
}
// A small gauge: gauge(40) → "▰▰▱▱▱".
export const gauge = (pct, cells = 5) => {
  const on = Math.max(0, Math.min(cells, Math.round((Math.max(0, Math.min(100, pct)) / 100) * cells)));
  return "▰".repeat(on) + "▱".repeat(cells - on);
};

// A slow breathing colour, teal → blue → violet and back (for the prompt border while Pip thinks).
const mixHex = (a, b, f) => {
  const ha = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const hb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `#${ha.map((v, i) => Math.round(v + (hb[i] - v) * f).toString(16).padStart(2, "0")).join("")}`;
};
const PULSE = ["#2bb5a0", "#60a5fa", "#a78bfa", "#60a5fa"];
export function pulseColor(tMs = Date.now()) {
  const t = (tMs / 700) % PULSE.length;
  return mixHex(PULSE[Math.floor(t)], PULSE[(Math.floor(t) + 1) % PULSE.length], t - Math.floor(t));
}
// The spinner next to the prompt while Pip thinks (braille frames: one column, everywhere).
const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
export const spinner = (tMs = Date.now()) => SPIN[Math.floor(tMs / 90) % SPIN.length];

// The ground under Pip as a faint aurora: dark teal → blue → violet, drifting slowly to the side.
const AURORA = ["#17463f", "#1c3a57", "#352c5c", "#1c3a57"];
export function auroraGround(cols, tMs = Date.now()) {
  const parts = [];
  const shift = tMs / 2400;
  const seg = 6;
  for (let x = 0; x < cols; x += seg) {
    const t = (x / 28 + shift) % AURORA.length;
    const color = mixHex(AURORA[Math.floor(t)], AURORA[(Math.floor(t) + 1) % AURORA.length], t - Math.floor(t));
    parts.push({ text: "▔".repeat(Math.min(seg, cols - x)), color });
  }
  return parts;
}

// ---- text helpers ----

// Columns a character takes in the terminal. Only real emoji (and CJK) are double width: symbols like ✻ ♥ ♪ │ are
// single width, as the terminal draws them. A text symbol turned into an emoji by U+FE0F (e.g. ⚠️) becomes 2.
export const WIDE_EMOJI = /\p{Emoji_Presentation}/u;
export function charWidth(ch) {
  const cp = ch.codePointAt(0);
  if (cp === 0x200d || (cp >= 0x300 && cp <= 0x36f) || (cp >= 0x1f3fb && cp <= 0x1f3ff)) return 0;
  if (cp === 0xfe0f) return 1; // emoji style: the symbol before it is drawn 2 wide
  if (cp < 0x1100) return 1;
  if (WIDE_EMOJI.test(ch) || (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xff00 && cp <= 0xff60)) return 2;
  return 1;
}
export const strWidth = (s) => [...s].reduce((n, c) => n + charWidth(c), 0);

export function wrap(text, width) {
  const out = [];
  for (const para of String(text).split("\n")) {
    let line = "";
    let w = 0;
    for (const word of para.split(/(\s+)/)) {
      const ww = strWidth(word);
      if (w + ww > width && line.trim()) {
        out.push(line.trimEnd());
        line = "";
        w = 0;
        if (!word.trim()) continue;
      }
      if (ww > width) {
        for (const c of word) {
          if (w + charWidth(c) > width) {
            out.push(line);
            line = "";
            w = 0;
          }
          line += c;
          w += charWidth(c);
        }
      } else {
        line += word;
        w += ww;
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

// WhatsApp formatting → plain terminal text.
export const plain = (s) => String(s || "").replace(/\*([^*\n]+)\*/g, "$1").replace(/(^|\s)_([^_\n]+)_/g, "$1$2");

// A line is { text, color?, dim?, bold?, bg? }
export const L = (text, style = {}) => ({ text, ...style });

export function block(text, width, style, prefix = "  ") {
  return wrap(plain(text), Math.max(10, width - strWidth(prefix))).map((t) => L(prefix + t, style));
}

export const hhmm = (ts) => new Date(ts).toTimeString().slice(0, 5);

// "in 25 min", "in 3 h", "in 2 days" (for the next reminder).
export function inTime(d, now = new Date()) {
  const min = Math.round((d - now) / 60000);
  if (min < 1) return "now";
  if (min < 90) return `in ${min} min`;
  if (min < 36 * 60) return `in ${Math.round(min / 60)} h`;
  return `in ${Math.round(min / 1440)} days`;
}
export const clipTo = (s, n) => {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  return [...t].length > n ? [...t].slice(0, n - 1).join("") + "…" : t;
};
