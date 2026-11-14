// Voice notes (src/voice.js + classify in src/incoming.js). No AI calls, no real speech model (one is injected).
// Run: node test/voice.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-voice-"));
delete process.env.ANTHROPIC_API_KEY;
const V = await import("../src/voice.js");
const { classify } = await import("../src/incoming.js");

// 1. Only YOUR OWN voice note in the self-chat becomes an instruction; everything else stays data or a file.
const me = { chatId: "me@c.us", myIds: new Set(["me@c.us"]) };
const ptt = (over = {}) => ({ fromMe: true, type: "ptt", id: { id: "3A0001" }, ...over });
assert.equal(classify(ptt(), me).kind, "voice", "your voice note speaks for you");
assert.equal(classify(ptt({ isForwarded: true }), me).kind, "file", "a forwarded voice note is someone else's voice");
assert.equal(classify(ptt({ type: "audio" }), me).kind, "file", "an audio FILE (a song) is still a file");
assert.equal(classify(ptt({ fromMe: false }), { ...me, chatId: "other@c.us" }).kind, "data", "other chats stay data");
assert.equal(classify(ptt({ id: { id: "ABCDEF" } }), { ...me, agentTyping: true }).kind, "untrusted", "while a job can type, anything from a computer is untrusted — a phone voice note (3A id) still works");

// 2. The gate: a spoken yes/no never answers a waiting send/job/shutdown (the final yes must be typed, rule 1).
assert.match(V.voiceGate("", {}).block, /couldn'?t make out/);
assert.equal(V.voiceGate("yes", { confirmPending: false }).run, "yes", "a spoken yes to a plain question is fine");
assert.match(V.voiceGate("yes", { confirmPending: true }).block, /typed/, "a spoken yes to a waiting gate is refused");
assert.match(V.voiceGate("send it", { confirmPending: true }).block, /typed/);
assert.match(V.voiceGate("no", { confirmPending: true }).block, /typed/);
assert.equal(V.voiceGate("open pixelscrive in vscode", { confirmPending: true }).run, "open pixelscrive in vscode", "a new request is not a yes");

// 3. transcribe() uses the injected transcriber (real runs: python tools/transcribe.py, tested live by hand).
V.__setTranscriber(() => "  remind me in 10 min to stretch  ");
assert.equal(V.voiceOn(), true);
assert.equal(await V.transcribe("whatever.ogg"), "remind me in 10 min to stretch");

// 4. deleteQuietly never throws.
V.deleteQuietly(path.join(process.env.ASSISTANT_DATA_DIR, "nope.ogg"));

console.log("All voice tests passed.");
process.exit(0);
