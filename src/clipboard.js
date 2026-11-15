// /copy on Pip's screen (owner's request on 2026-11-15: "have a provision where i can copy text from pip"). Selecting
// with Shift+drag on the full screen picks up wrapped lines, borders and Pip's art, so /copy puts the clean text of a
// reply on the Windows clipboard instead:
//   /copy        Pip's last reply        /copy 3     the 3rd-newest reply
//   /copy me     what you typed last     /copy all   the whole chat on screen, as plain text
// Only your own clipboard on this PC: nothing is sent anywhere, nothing goes to Claude. (On WhatsApp, long-press copies.)
import { spawn } from "child_process";

const plain = (s) => String(s ?? "").replace(/\*([^*\n]+)\*/g, "$1").replace(/(^|\s)_([^_\n]+)_/g, "$1$2").trim();
const hhmm = (ts) => (ts ? new Date(ts).toTimeString().slice(0, 5) : "");

// The chat, oldest first: [{ you, reply, ts }] from what the Chat tab shows (history + local command replies).
export function chatTimeline(history = [], local = [], parseAt = () => null) {
  return [
    ...history.map((h) => ({ you: h.you, reply: h.reply ?? h.assistant, ts: h.ts || parseAt(h.at)?.getTime() || 0 })),
    ...local.map((l) => ({ you: l.you, reply: l.reply ?? l.assistant, ts: l.ts || 0 })),
  ].sort((a, b) => a.ts - b.ts);
}

// What "/copy …" means: { text, what } or { error }.
export function pickCopy(arg, timeline) {
  const a = String(arg || "").trim().toLowerCase();
  const replies = timeline.filter((e) => plain(e.reply));
  if (a === "all") {
    if (!timeline.length) return { error: "The chat is empty, nothing to copy." };
    const text = timeline.map((e) => `You (${hhmm(e.ts)}): ${plain(e.you)}${plain(e.reply) ? `\nPip: ${plain(e.reply)}` : ""}`).join("\n\n");
    return { text, what: `the whole chat (${timeline.length} messages)` };
  }
  if (a === "me" || a === "mine") {
    const e = [...timeline].reverse().find((x) => plain(x.you));
    return e ? { text: plain(e.you), what: "what you typed last" } : { error: "You haven't typed anything yet." };
  }
  const n = a === "" ? 1 : /^\d{1,3}$/.test(a) ? Number(a) : NaN;
  if (!n) return { error: "Try /copy (Pip's last reply) · /copy 2 (the one before) · /copy me · /copy all" };
  const e = replies[replies.length - n];
  if (!e) return { error: replies.length ? `There are only ${replies.length} replies on screen.` : "Pip hasn't replied yet, nothing to copy." };
  return { text: plain(e.reply), what: n === 1 ? "Pip's last reply" : `Pip's reply #${n} from the bottom` };
}

// Puts text on the Windows clipboard. PowerShell's Set-Clipboard keeps emoji and other scripts (clip.exe garbles them);
// the text goes in on stdin, never on the command line. Resolves true / false.
export function toClipboard(text, { run = spawn } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
        "[Console]::InputEncoding=[Text.Encoding]::UTF8; Set-Clipboard -Value ([Console]::In.ReadToEnd())"], { windowsHide: true, stdio: ["pipe", "ignore", "ignore"] });
    } catch {
      return resolve(false);
    }
    const t = setTimeout(() => (child.kill?.(), resolve(false)), 10_000);
    child.on("error", () => (clearTimeout(t), resolve(false)));
    child.on("close", (code) => (clearTimeout(t), resolve(code === 0)));
    child.stdin.end(String(text), "utf8");
  });
}
