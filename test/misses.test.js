// Real misses from 2026-11-10's chats, fixed in code and checked here offline (no AI, no WhatsApp).
// Run: node test/misses.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-misses-"));
const index = await import("../src/messages.js");
const { parseFast } = await import("../src/fastpath.js");
const { EVERYONE, actions, isInstant } = await import("../src/commands.js");
const { downloadFirst, fileLabel } = await import("../src/files.js");
const { WANTS_CHROME } = await import("../src/brain.js");
const { pickLanes } = await import("../src/skills.js");

const now = Math.floor(Date.now() / 1000);
const ml = { id: "ml", name: "Ml_Lab_proj", isGroup: true };
const web = { id: "web", name: "Web Technologies", isGroup: true };
const boxing = { id: "box", name: "All india boxing group", isGroup: true };
const ling = { id: "ling", name: "Ling", isGroup: false };
[ml, web, boxing, ling].forEach(index.rememberChat);

// 1. "pull ml handout from whatsapp": the handout pdf beats a photo captioned "ML handout".
index.add({ id: "photo", body: "ML handout", t: now - 100, type: "image", hasMedia: true, notifyName: "Raj" }, ml);
index.add({ id: "pdf", body: "", t: now - 9000, type: "document", hasMedia: true, filename: "aim3140_revised_ handout.pdf" }, web);
assert.equal(index.findFiles("ml handout")[0].id, "pdf", "a document wins when they ask for a handout");
assert.equal(index.findFiles("ml photo handout image")[0].id, "photo", "but a photo can still be asked for");

// 2. A file that won't download is skipped for the next match, and a nameless file gets a real name.
{
  const tried = [];
  const download = async (id) => {
    tried.push(id);
    if (id === "photo") throw new Error("download failed (Unexpected mimetype application/octet-stream for media type image)");
    return { data: "QQ==", mimetype: "application/pdf", filename: null };
  };
  const got = await downloadFirst([index.get("photo"), index.get("pdf")], 3, download);
  assert.equal(got.entry.id, "pdf");
  assert.deepEqual(tried, ["photo", "pdf"]);
  assert.equal(got.skipped.length, 1);
  await assert.rejects(downloadFirst([index.get("photo")], 3, download), /Unexpected mimetype/);
  assert.equal(fileLabel(index.get("photo")), "the image from Ml_Lab_proj", "never “that file”");
}

// 3. "All Over whatsapp" / "check whatsapp": the what's-new overview, never a chat that happens to start with "all".
for (const t of ["check whatsapp", "Chrck whatsapp", "All Over whatsapp", "any new messages?", "what's new on whatsapp", "anything new on wa", "check my messages", "whatsapp updates"]) {
  assert.equal(parseFast(t)?.kind, "whats_new", `instant overview: "${t}"`);
}
for (const t of ["what's new", "check the whatsapp group for the deadline", "check my messages from sam"]) {
  assert.notEqual(parseFast(t)?.kind, "whats_new", `not an overview: "${t}"`);
}
for (const n of ["all", "All", "everyone", "whatsapp", "all chats", "all over whatsapp", "everything", "my chats", "anything new"]) assert.ok(EVERYONE.test(n), n);
for (const n of ["Ling", "All india boxing group", "Allen", "mom"]) assert.ok(!EVERYONE.test(n), n);

index.add({ id: "b1", body: "Training at 6", t: now - 600, type: "chat", notifyName: "Coach" }, boxing);
index.add({ id: "l1", body: "are we on for tonight?", t: now - 60, type: "chat" }, ling);
index.add({ id: "l2", body: "see you", t: now - 30, type: "chat", fromMe: true }, ling);
index.add({ id: "old", body: "old news", t: now - 3 * 86400, type: "chat" }, ling);
const recent = index.recentActivity(now - 3600);
assert.deepEqual(recent.map((r) => r.chat.name), ["Ling", "Ml_Lab_proj", "All india boxing group"], "newest first; only others' messages; only recent");
assert.equal(recent[0].count, 1, "your own messages don't count as new");

const overview = await actions.whatsNew();
assert.ok(overview.includes("Ling") && overview.includes("All india boxing group"), "overview names the chats");
const viaName = await actions.readChat("all");
assert.ok(/New on WhatsApp|Nothing new on WhatsApp/.test(viaName), "read_chat 'all' gives the overview, not the boxing group");

// 4. "Google X and tell me": the laptop skill is loaded and the job may use Chrome.
for (const t of ["Google shaaesh bhowmik from muj and tell me", "search the web for MUJ fees", "look him up online"]) {
  assert.ok(WANTS_CHROME.test(t), `Chrome: "${t}"`);
  assert.ok(pickLanes(t).includes("laptop"), `laptop skill: "${t}"`);
}
assert.ok(WANTS_CHROME.test("Use chrome"));

// 5. "/job" is /jobs.
assert.ok(isInstant("/job") && isInstant("/jobs"));
assert.equal(await (await import("../src/commands.js")).command("/job"), "No jobs running.");

index.flush();
console.log("All real-miss tests passed.");
