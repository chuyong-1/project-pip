// Pip's background scene (src/scene.js, 2026-11-11). Offline. Run: node test/scene.test.js
import assert from "assert";
import { sceneGrid, overlay, periodAt, seasonAt, skyColor, PERIODS } from "../src/scene.js";

// Times of day and seasons from the clock.
const at = (h, m = 10) => new Date(2026, m, 11, h, 0);
assert.equal(periodAt(at(7)), "morning");
assert.equal(periodAt(at(13)), "day");
assert.equal(periodAt(at(18)), "evening");
assert.equal(periodAt(at(23)), "night");
assert.equal(periodAt(at(3)), "night");
assert.equal(seasonAt(at(12, 10)), "autumn");
assert.equal(seasonAt(at(12, 0)), "winter");
assert.equal(seasonAt(at(12, 3)), "spring");
assert.equal(seasonAt(at(12, 6)), "summer");

// Every period fills the whole stage with colour (no holes), any width, every frame.
for (const period of PERIODS) {
  for (const width of [50, 100, 160]) {
    for (const t of [0, 7, 123, 449]) {
      const g = sceneGrid(width, 22, t, { period, season: "autumn" });
      assert.equal(g.length, 22);
      assert.ok(g.every((row) => row.length === width && row.every((c) => /^#[0-9a-f]{6}$/.test(c))), `${period} ${width} ${t}`);
    }
  }
}
// It moves: clouds drift and stars twinkle between frames; the same frame is always drawn the same.
assert.notDeepEqual(sceneGrid(100, 20, 0, { period: "day" }), sceneGrid(100, 20, 200, { period: "day" }));
assert.deepEqual(sceneGrid(100, 20, 42, { period: "night" }), sceneGrid(100, 20, 42, { period: "night" }));
// Night is darker than day (the top of the sky).
const lum = (c) => parseInt(c.slice(1, 3), 16) + parseInt(c.slice(3, 5), 16) + parseInt(c.slice(5, 7), 16);
assert.ok(lum(skyColor("night", 0, 20)) < lum(skyColor("day", 0, 20)));
// Grass along the bottom, where Pip sits.
const day = sceneGrid(100, 20, 0, { period: "day", season: "summer" });
assert.ok(day[19].filter((c) => c === "#43963f").length > 90);

// Pip on top: Pip's pixels win, empty pixels show the scene behind.
const scene = [["#000000", "#000000", "#000000"], ["#000000", "#000000", "#000000"]];
const pip = [["#ffffff", null], [null, "#ff0000"]];
assert.deepEqual(overlay(scene, pip, 1, 0), [["#000000", "#ffffff", "#000000"], ["#000000", "#000000", "#ff0000"]]);
assert.deepEqual(overlay(scene, pip, 2, 1)[1], ["#000000", "#000000", "#ffffff"], "clipped at the edge");

// The cuter-and-futuristic touches (2026-11-17): every mascot pose still renders (night cap, scarf, stargazing
// included), and the aurora ground / pulse / spinner helpers give sane values at any time.
const m = await import("../src/mascot.js");
{
  const pip = m.createPip();
  for (const mode of ["idle", "walk", "think", "work", "happy", "alert", "pet", "sleep"]) {
    pip.mode = mode;
    for (const fun of ["yarn", "groom", "butterfly", "yawn", "wave", "purr", "look", "stargaze"]) {
      pip.fun = fun;
      const g = m.pixels({ ...m.pose(pip, { typing: 0 }), scarf: true, cap: mode === "sleep" });
      assert.equal(g.length, m.H, `${mode}/${fun}`);
      assert.ok(g.every((row) => row.length === m.W && row.every((c) => c === null || /^#[0-9a-f]{6}$/.test(c))), `${mode}/${fun} colours`);
    }
  }
}
const { auroraGround, pulseColor, spinner } = await import("../src/views/text.js");
for (const t of [0, 1234, 10 ** 12, Date.now()]) {
  assert.match(pulseColor(t), /^#[0-9a-f]{6}$/);
  assert.equal(typeof spinner(t), "string");
  for (const cols of [30, 79, 160]) {
    const parts = auroraGround(cols, t);
    assert.equal(parts.reduce((n, p) => n + p.text.length, 0), cols, `ground fills ${cols} cols`);
    assert.ok(parts.every((p) => /^#[0-9a-f]{6}$/.test(p.color)));
  }
}

console.log("scene tests passed");
