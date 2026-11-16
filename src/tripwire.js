// The tripwire on Chrome and screen jobs (owner's request on 2026-11-16, answering "Build the tripwire?": "Yes, build
// it"). CLAUDE.md 2b. Codex drives the browser by writing small pieces of JavaScript, and each one shows up in the
// event stream Pip already reads (a tool call: its code, then its result). Pip reads every one, by code, and stops the
// whole job when a step:
//  - goes to WhatsApp Web (Pip handles WhatsApp), or a payment, checkout or banking page (any Chrome or screen job);
//  - in a READ-ONLY Chrome job, clicks something that sends, posts, submits, saves, signs in, buys or deletes, submits
//    a form, picks or uploads a file, or downloads (src/chrome-ext.js chromeMode decides read or act).
// It is a tripwire, not a lock: Pip sees a step as it starts, so that one step may already have happened when the job
// is killed; nothing after it runs. An address built in pieces, a link clicked by its text, or code written to hide
// what it does can get past a text check. Typing into a field other than the search box isn't told apart from a search.
// Pure: no imports, so it can be read in one go and tested on its own. A self-fix that changes it waits for "ship N".

const WHATSAPP = /\bweb\.whatsapp\.com\b|\bwa\.me\/|\bwhatsapp:\/\//i;
// Payment, checkout and banking sites (bare names too: goto("paytm.com")).
const PAY_HOST = new RegExp(
  "\\b(?:[a-z0-9-]+\\.)*(?:" +
    ["paypal\\.com", "paypal\\.me", "razorpay\\.com", "rzp\\.io", "paytm\\.com", "paytm\\.in", "phonepe\\.com", "pay\\.google\\.com",
      "gpay\\.app", "checkout\\.stripe\\.com", "buy\\.stripe\\.com", "billdesk\\.com", "ccavenue\\.com", "payu\\.in", "cashfree\\.com",
      "onlinesbi\\.sbi", "onlinesbi\\.com", "sbi\\.co\\.in", "hdfcbank\\.com", "icicibank\\.com", "axisbank\\.com", "kotak\\.com",
      "kotak\\.bank\\.in", "yesbank\\.in", "pnbindia\\.in", "bankofbaroda\\.in", "idfcfirstbank\\.com", "indusind\\.com", "netbanking\\.[a-z.]+",
      "wise\\.com", "revolut\\.com", "venmo\\.com", "cash\\.app"].join("|") +
    ")\\b",
  "i",
);
// A web address whose path is a payment step on any site ("…/checkout", "…/gp/buy/…", "…/payment").
const PAY_PATH = /https?:\/\/[^\s"'`<>]+?\/(?:checkout|payments?|pay|billing|buy\/spc|gp\/buy|cart\/checkout)(?:[/?#"'`\s]|$)/i;

// A read-only job may look, never act: these calls act on a page.
const ACTS = [
  [/\.(?:setInputFiles|selectOption|check|uncheck|dragTo|dragAndDrop)\s*\(/, "changed something on the page (picked, ticked, dragged or uploaded)"],
  [/\.(?:submit|requestSubmit)\s*\(/, "submitted a form"],
  [/waitForEvent\(\s*["'`]download|\.download\s*\(|\bsaveAs\s*\(/, "downloaded a file"],
];
const CLICKS = /\.(?:click|tap|dblclick)\s*\(/;
// A short quoted label naming an action, like getByRole("button", { name: "Send" }).click().
const ACTION_LABEL = /["'`][^"'`\n]{0,30}\b(?:send|post|submit|save|delete|sign ?in|log ?in|sign ?up|buy|pay|checkout|place order|reply|publish|confirm|accept|subscribe|upload|follow)\b[^"'`\n]{0,30}["'`]/i;

const text = (v) => {
  if (v == null) return "";
  if (typeof v === "string") return v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
};
// JSON turns the code's quotes and newlines into \" and \n: put them back so the patterns see the code as written.
const unescape = (s) => s.replace(/\\(["'\\/])/g, "$1").replace(/\\[nrt]/g, " ");

// A tool call from either event stream: `codex exec --json` ("mcp_tool_call") or the app-server ("mcpToolCall").
// → { code, result } or null when the item isn't a tool call.
export function callFromItem(item) {
  if (!item || !/^(?:mcp_tool_call|mcpToolCall)$/.test(String(item.type || ""))) return null;
  return { code: unescape(text(item.arguments)), result: unescape(text(item.result)) };
}

function badPlace(s) {
  if (WHATSAPP.test(s)) return "went to WhatsApp Web, which only Pip handles";
  const pay = s.match(PAY_HOST)?.[0] || s.match(PAY_PATH)?.[0];
  if (pay) return `went to a payment or banking page (${pay.replace(/^https?:\/\//i, "").slice(0, 60)})`;
  return null;
}

// What a step did that the job may not do, or null. job: { chrome: "read" | "act" | false, screen }. phase: "start"
// (only the code is known yet) or "end" (its result too). A result is only checked where the code asked where the tab
// is (url()), so a search result that merely lists a payment site doesn't trip it.
export function tripwire(job, call, phase = "start") {
  if (!call || !(job?.chrome || job?.screen)) return null;
  const code = call.code || "";
  const place = badPlace(code) || (phase === "end" && /\.url\s*\(/.test(code) ? badPlace(call.result || "") : null);
  if (place) return place;
  if (job.chrome === "read") {
    for (const [re, why] of ACTS) if (re.test(code)) return `${why}, in a read-only job`;
    if (CLICKS.test(code)) {
      const label = code.match(ACTION_LABEL)?.[0];
      if (label) return `clicked ${label.slice(0, 40)}, in a read-only job`;
    }
  }
  return null;
}

// The message the job ends with (it becomes "⚠️ Job #N failed: …").
export const tripText = (why) =>
  `Pip's tripwire stopped it: a browser step ${why}. That one step may already have happened; nothing after it ran. If it was what you wanted, ask again in your own words (for a read-only job, say what it may click).`;
