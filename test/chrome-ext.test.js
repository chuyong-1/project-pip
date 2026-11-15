// The ChatGPT-extension check before a Chrome job (src/chrome-ext.js). Fake Chrome folders only; nothing real is read.
// Run: node test/chrome-ext.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

const C = await import("../src/chrome-ext.js");

const userData = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-chrome-"));
const addExt = (profile, id, manifest, locales = null) => {
  const dir = path.join(userData, profile, "Extensions", id, "1.0.0_0");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest));
  for (const [loc, msgs] of Object.entries(locales || {})) {
    fs.mkdirSync(path.join(dir, "_locales", loc), { recursive: true });
    fs.writeFileSync(path.join(dir, "_locales", loc, "messages.json"), JSON.stringify(msgs));
  }
};

// 1. No Chrome folder at all: Pip can't tell, so it doesn't block (null), as before.
assert.equal(C.chromeExtensionReady({ userData: path.join(userData, "nope") }), null, "no Chrome folder → can't tell");
assert.equal(C.chromeBlock({ userData: path.join(userData, "nope") }), null);

// 2. Mc Argon has other extensions (job #20's real case: Claude, AdBlock…) but no ChatGPT one → blocked, plainly.
addExt("Default", "fcoeoabgfenejglbffodgkkbkcdhcgfn", { name: "Claude", version: "1.0.107" });
addExt("Default", "gighmmpiobklfepjocnamgkkbiglidom", { name: "__MSG_extName__", default_locale: "en" }, { en: { extName: { message: "AdBlock" } } });
assert.equal(C.chromeExtensionReady({ userData }), false, "the Claude extension doesn't count");
assert.match(C.chromeBlock({ userData }), /ChatGPT extension isn't in your Mc Argon/);
assert.match(C.chromeBlock({ userData }), /not in Weiling Kwok/, "says which profile NOT to use");

// 3. Only in another profile (Weiling Kwok) → still blocked: Chrome jobs use Mc Argon only.
addExt("Profile 2", "openaiextensionid", { name: "ChatGPT", version: "2.0" });
assert.equal(C.chromeExtensionReady({ userData }), false, "another profile doesn't count");

// 4. In Mc Argon, named directly or through _locales → ready.
addExt("Default", "openaiextensionid", { name: "__MSG_appName__", default_locale: "en_US" }, { en_US: { APPNAME: { message: "ChatGPT for Chrome" } } });
assert.equal(C.chromeExtensionReady({ userData }), true, "a localised ChatGPT name is found");
assert.equal(C.chromeBlock({ userData }), null);

// 5. The owner's switch turns the check off.
process.env.PIP_CHROME_EXT_CHECK = "0";
assert.equal(C.chromeExtensionReady({ userData: path.join(userData, "nope") }), null);
delete process.env.PIP_CHROME_EXT_CHECK;

// 6. It only reads: the fake folder is exactly as it was written.
const before = fs.readdirSync(path.join(userData, "Default", "Extensions")).sort().join(",");
C.chromeExtensionReady({ userData });
assert.equal(fs.readdirSync(path.join(userData, "Default", "Extensions")).sort().join(","), before);

fs.rmSync(userData, { recursive: true, force: true });
console.log("chrome-ext: all checks passed");
