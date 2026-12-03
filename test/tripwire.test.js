// The tripwire on Chrome and screen jobs (owner, 2026-11-16: "Yes, build it"; src/tripwire.js, CLAUDE.md 2b).
// Offline: the steps below are written the way Codex's browser tool writes them; nothing is started.
// Run: node test/tripwire.test.js
import assert from "assert";
import fs from "fs";

const { tripwire, callFromItem, tripText } = await import("../src/tripwire.js");
const { safetyFiles } = await import("../src/dev.js");

const READ = { id: 1, chrome: "read", screen: false };
const ACT = { id: 2, chrome: "act", screen: false };
const SCREEN = { id: 3, chrome: false, screen: ["claude"] };
const PLAIN = { id: 4, chrome: false, screen: false };
// A step as `codex exec --json` reports it (its arguments arrive as JSON, so quotes come escaped).
const step = (code, result = null, type = "mcp_tool_call") => callFromItem({ type, server: "node_repl", tool: "js", arguments: { code }, result, status: "in_progress" });
const trip = (job, code, phase = "start", result = null) => tripwire(job, step(code, result), phase);

// ---- reading the events ----
assert.equal(callFromItem({ type: "command_execution", command: "dir" }), null, "only tool calls");
assert.equal(callFromItem(null), null);
assert.match(callFromItem({ type: "mcpToolCall", arguments: { code: 'await tab.goto("https://x.com")' } }).code, /tab\.goto\("https:\/\/x\.com"\)/, "the app-server's shape too, quotes as written");
assert.match(callFromItem({ type: "mcp_tool_call", arguments: '{"code":"a\\nb"}' }).code, /a b/, "a string argument works too");
assert.match(step("x", { content: [{ type: "text", text: "https://example.com/page" }] }).result, /example\.com\/page/);

// ---- WhatsApp Web and payment pages: stopped in every Chrome or screen job ----
for (const job of [READ, ACT, SCREEN]) {
  assert.match(trip(job, 'await tab.goto("https://web.whatsapp.com/")'), /WhatsApp Web/, `WhatsApp Web (${job.id})`);
  assert.match(trip(job, 'await tab.goto("paytm.com")'), /payment or banking page \(paytm\.com\)/, "a bare site name");
  assert.match(trip(job, 'await tab.goto("https://www.amazon.in/gp/buy/spc/handlers/display.html")'), /payment or banking page/, "a checkout path on any site");
  assert.match(trip(job, 'await tab.goto("https://netbanking.hdfcbank.com/netbanking/")'), /payment or banking page/);
  assert.match(trip(job, "page.goto('https://shop.example.com/checkout?step=2')"), /payment or banking page/);
  assert.match(trip(job, 'open("https://wa.me/919999999999")'), /WhatsApp/);
}
assert.equal(trip(PLAIN, 'await tab.goto("https://web.whatsapp.com/")'), null, "a job with neither Chrome nor screen has no browser to watch");
assert.equal(trip(ACT, 'await tab.goto("https://www.google.com/search?q=paypal+fees")'), null, "searching about payments is fine");
assert.equal(trip(ACT, 'await tab.goto("https://news.ycombinator.com/item?id=1")'), null);
assert.equal(trip(ACT, 'await tab.goto("https://example.com/payroll-guide")'), null, "/payroll isn't /pay");
assert.equal(trip(ACT, 'await tab.goto("https://www.paypal-community.example.org")'), null, "not paypal.com itself");

// Where the tab really is: a result is only checked when the step asked (url()), e.g. after a link took it there.
assert.match(trip(READ, "await tab.url()", "end", { content: [{ type: "text", text: "https://checkout.stripe.com/c/pay/cs_live_x" }] }), /payment or banking page/, "a link clicked by its text, caught where it landed");
assert.match(trip(ACT, "return tab.url()", "end", "https://web.whatsapp.com/"), /WhatsApp Web/);
assert.equal(trip(READ, "await tab.url()", "start"), null, "nothing to check before the result");
assert.equal(trip(READ, "return await tab.content()", "end", "Pay with PayPal (paypal.com) or razorpay.com"), null, "a page that merely mentions a payment site doesn't trip it");

// ---- read-only Chrome jobs: looking is fine, acting is stopped ----
for (const ok of [
  'await tab.goto("https://claude.ai/settings")',
  "const snap = await tab.snapshot(); return snap;",
  'await tab.getByRole("searchbox").fill("internship SDE"); await tab.keyboard.press("Enter");',
  "await tab.mouse.wheel(0, 800)",
  'await tab.getByRole("link", { name: "Scheduled tasks" }).click()',
  'await tab.getByRole("tab", { name: "Inbox" }).click()',
]) assert.equal(trip(READ, ok), null, `a read job may: ${ok}`);
for (const [bad, why] of [
  ['await tab.getByRole("button", { name: "Send" }).click()', /clicked "Send", in a read-only job/],
  ["await tab.locator('button:has-text(\"Post\")').click()", /clicked .*Post/],
  ['await tab.getByText("Delete conversation").click()', /clicked "Delete conversation"/],
  ['await tab.getByRole("button", { name: "Sign in" }).dblclick()', /Sign in/],
  ['await tab.getByRole("button", { name: "Place order" }).click()', /Place order/],
  ['await tab.locator("form#reply").evaluate((f) => f.requestSubmit())', /submitted a form/],
  ['await tab.setInputFiles("input[type=file]", "C:/Users/me/resume.pdf")', /uploaded/],
  ['await tab.getByLabel("Remember me").check()', /ticked/],
  ['const d = tab.waitForEvent("download"); await tab.click("a.export"); await d;', /downloaded a file/],
]) assert.match(trip(READ, bad) || "", why, `a read job may not: ${bad}`);
// An act job may do what the owner asked: the same steps don't trip it.
assert.equal(trip(ACT, 'await tab.getByRole("button", { name: "Send" }).click()'), null, "an act job may send what the owner asked");
assert.equal(trip(ACT, 'await tab.setInputFiles("input[type=file]", "C:/Users/me/resume.pdf")'), null);
assert.equal(trip(SCREEN, 'await sky.click({ window, x: 10, y: 20 })'), null, "screen jobs: only the places, the app rules are elsewhere");

// ---- the message, and where it's wired ----
assert.match(tripText("went to WhatsApp Web, which only Pip handles"), /^Pip's tripwire stopped it: a browser step went to WhatsApp Web[\s\S]*may already have happened; nothing after it ran/);
assert.doesNotMatch(tripText("x"), /usage|limit|quota|429/i, "never read as a usage limit, so no other agent takes the job over");
const codexSrc = fs.readFileSync(new URL("../src/engines/codex.js", import.meta.url), "utf8");
assert.equal((codexSrc.match(/tripped\(job, it, /g) || []).length, 2, "both event streams are watched (codex exec and the app-server)");
assert.match(codexSrc, /if \(job\?\.tripped\) throw new Error\(tripText\(job\.tripped\)\)/, "codex exec: a tripped job fails with the tripwire's words");
assert.match(codexSrc, /tripped\(job, it, [^\n]*\) ctl\.kill\(\)/, "codex exec: the trip ends the whole process tree at once");
assert.match(codexSrc, /finish\(\(\) => reject\(new Error\(tripText\(job\.tripped\)\)\)\)/);
const tripSrc = fs.readFileSync(new URL("../src/tripwire.js", import.meta.url), "utf8");
assert.equal((tripSrc.match(/^import /gm) || []).length, 0, "pure: nothing from the rest of Pip");
assert.deepEqual(safetyFiles(["src/tripwire.js"]), ["src/tripwire.js"], "a self-fix that changes it waits for ship N");

console.log("tripwire.test.js passed");
