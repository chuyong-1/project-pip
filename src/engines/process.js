// What every engine run has in common (2026-12-03: claude.js, codex.js and gemini.js each had their own copy of this,
// and a fix to one copy's time limit or kill didn't reach the others): start the program with the prompt on stdin,
// read its stdout as JSON lines, keep the end of stderr, end the whole process tree at the time limit, and know when
// the owner stopped the job. Each engine passes only its own parts: how to read a line and what the result is.
import { spawn } from "child_process";
import { killTree } from "../kill.js";

// exe/args/cwd/env: the program. input: written to stdin, which is then closed. job: its children set (for /stop) and
// `cancelled`. timeoutMs: the time limit; graceMs: extra time before it's enforced (an engine with its own limit).
// onEvent(ev, ctl): each stdout line that is JSON; ctl.kill() ends the process tree (the tripwire uses it).
// onClose({ code, stderr }): after the program ends (and the last unfinished line was read), unless the owner stopped
// the job; returns the result, or throws to fail the run.
export function runProcess({ exe, args, cwd, env, input, job, timeoutMs, graceMs = 0, onEvent, onClose, spawnFn = spawn, killFn = killTree }) {
  return new Promise((resolve, reject) => {
    const child = spawnFn(exe, args, { cwd, env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    if (job) job.children.add(child);
    let buf = "";
    let stderr = "";
    const ctl = { kill: () => killFn(child) };
    const line = (l) => {
      let ev;
      try {
        ev = JSON.parse(l);
      } catch {
        return;
      }
      onEvent?.(ev, ctl);
    };
    const timer = setTimeout(() => {
      killFn(child);
      reject(new Error(`time limit reached (${Math.round(timeoutMs / 60000)} min)`));
    }, timeoutMs + graceMs);
    child.stdout.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        line(buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
    });
    child.stderr.on("data", (d) => (stderr = (stderr + d).slice(-8000)));
    child.on("error", (e) => {
      clearTimeout(timer);
      job?.children.delete(child);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      job?.children.delete(child);
      if (buf.trim()) line(buf);
      if (job?.cancelled) return reject(new Error("stopped by you"));
      try {
        resolve(onClose({ code, stderr }));
      } catch (e) {
        reject(e);
      }
    });
    child.stdin.on("error", () => {}); // a program that exits before reading its prompt
    child.stdin.end(input);
  });
}
