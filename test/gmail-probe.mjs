// Checks whether headless Claude Code (the way Pip runs it) can reach your Gmail connector. Read-only.
import { spawn } from "child_process";
import os from "os";
import path from "path";

const exe = path.join(os.homedir(), ".local", "bin", "claude.exe");
const env = { ...process.env };
delete env.ANTHROPIC_API_KEY;
const args = ["-p", "--output-format", "stream-json", "--verbose", "--model", "haiku", "--allowedTools", "mcp__claude_ai_Gmail", "--no-session-persistence"];
const child = spawn(exe, args, { env, cwd: os.tmpdir(), stdio: ["pipe", "pipe", "pipe"] });
let buf = "";
const used = [];
child.stdout.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    let j;
    try { j = JSON.parse(line); } catch { continue; }
    if (j.type === "system" && j.subtype === "init") {
      console.log("MCP servers:", (j.mcp_servers || []).filter((s) => /claude\.ai/.test(s.name)).map((s) => `${s.name}=${s.status}`).join(", "));
      console.log("Gmail tools:", (j.tools || []).filter((t) => /gmail/i.test(t)).join(", ") || "(none listed up front)");
    }
    if (j.type === "assistant") for (const c of j.message?.content || []) if (c.type === "tool_use") used.push(c.name);
    if (j.type === "result") console.log("RESULT:", String(j.result).slice(0, 160), "| tools used:", used.join(", ") || "none", "| cost", j.total_cost_usd);
  }
});
child.stderr.on("data", (d) => process.stderr.write(d));
child.stdin.end("Using the Gmail tools, find the single newest email in my inbox and reply with only its subject line. If you can't reach Gmail, say exactly why.");
