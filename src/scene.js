// The little world behind Pip (owner's request, 2026-11-11: "add a bg to the cats, its too plain… more creative and
// imaginative"). A pixel landscape that follows your real clock and the season:
//   morning  soft dawn sky, a rising sun, birds
//   day      blue sky, drifting clouds, birds
//   evening  a purple-orange sunset, the sun going down, fireflies
//   night    dark sky, a crescent moon, twinkling stars, now and then a shooting star, fireflies
//   autumn (Sep–Nov) leaves drift down · winter (Dec–Feb) it snows
// Hills and grass along the bottom, where Pip sits. Everything is drawn from the clock alone (no internet, no AI).
// /scene day | night | evening | morning | auto | off in Pip's window picks one (kept in data/state.json).

export const PERIODS = ["morning", "day", "evening", "night"];

export function periodAt(date = new Date()) {
  const h = date.getHours();
  if (h >= 5 && h < 9) return "morning";
  if (h >= 9 && h < 17) return "day";
  if (h >= 17 && h < 20) return "evening";
  return "night";
}

export function seasonAt(date = new Date()) {
  const m = date.getMonth(); // 0 = Jan
  if (m >= 8 && m <= 10) return "autumn";
  if (m === 11 || m <= 1) return "winter";
  return m <= 4 ? "spring" : "summer";
}

const LOOK = {
  morning: { sky: ["#8ab6e8", "#ffd9b0"], far: "#7fa58b", near: "#5e8f69", grass: ["#5fae5a", "#4a9147"], cloud: ["#fff6ea", "#f3dcc6"], sun: ["#ffc46b", "#ffe2a8"] },
  day: { sky: ["#4f9fe6", "#bfe2ff"], far: "#78b07a", near: "#5a9b5c", grass: ["#56b34f", "#43963f"], cloud: ["#ffffff", "#dfeaf5"], sun: ["#ffd34d", "#fff0a0"] },
  evening: { sky: ["#3b2a5c", "#ff8f5a"], far: "#5b4466", near: "#43344f", grass: ["#3f5d3b", "#324c30"], cloud: ["#ffb39e", "#e9877c"], sun: ["#ff7043", "#ffab76"] },
  night: { sky: ["#0a0f24", "#1f2a55"], far: "#18213d", near: "#121a30", grass: ["#1f3a2a", "#173022"], cloud: ["#2a3358", "#222a49"], sun: null },
};

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const toHex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const mix = (a, b, f) => toHex(hex(a).map((v, i) => v + (hex(b)[i] - v) * f));
const hash = (x, y) => (((x * 73856093) ^ (y * 19349663)) >>> 0) % 100003;

const CLOUD = ["..xxx...", ".xxxxxx.", "xxxxxxxx", ".yyyyyy."];
const SMALL_CLOUD = [".xx..", "xxxxx", ".yyy."];
const SUN = [".xxx.", "xxyxx", "xyyyx", "xxyxx", ".xxx."];
const MOON = [".xx..", "xx...", "xx...", "xx...", ".xx.."];

// The plain sky colour at pixel row y (for text written over the scene, so no star or cloud shows through it).
export function skyColor(period, y, height) {
  const L = LOOK[period] || LOOK.day;
  return mix(L.sky[0], L.sky[1], y / Math.max(1, height - 1));
}

// The scene as a pixel grid: rows × width colours (null = nothing). t = frame counter (~5 a second).
export function sceneGrid(width, height, t = 0, { period = periodAt(), season = seasonAt() } = {}) {
  const L = LOOK[period] || LOOK.day;
  const grid = Array.from({ length: height }, (_, y) => Array(width).fill(mix(L.sky[0], L.sky[1], y / Math.max(1, height - 1))));
  const put = (y, x, c) => {
    if (c && y >= 0 && y < height && x >= 0 && x < width) grid[y][x] = c;
  };
  const sprite = (rows, y0, x0, colors) => rows.forEach((row, r) => [...row].forEach((k, c) => k !== "." && put(y0 + r, x0 + c, colors[k])));

  // Stars (night, and faintly at dusk), twinkling.
  if (period === "night" || period === "evening") {
    for (let y = 0; y < Math.min(height - 8, 11); y++) {
      for (let x = 0; x < width; x++) {
        const h = hash(x, y);
        if (h % (period === "night" ? 41 : 97) !== 0) continue;
        const bright = (h + (t >> 2)) % 6 === 0;
        put(y, x, period === "night" ? (bright ? "#ffffff" : "#9fb0e0") : "#ffe3c4");
      }
    }
  }
  // A shooting star now and then (night).
  if (period === "night") {
    const p = t % 450;
    if (p < 14) {
      const sx = Math.round(width * 0.65) - p * 2;
      for (let i = 0; i < 4; i++) put(1 + ((p + i) >> 1), sx + i * 2, i === 0 ? "#ffffff" : "#8fa6e8");
    }
  }

  // Sun or moon, high in the day, low in the morning and at sunset.
  const sx = Math.max(2, Math.round(width * 0.84));
  if (period === "night") sprite(MOON, 1, sx, { x: "#f4f0d0" });
  else sprite(SUN, period === "day" ? 1 : period === "morning" ? 6 : 8, sx, { x: L.sun[0], y: L.sun[1] });

  // Clouds drifting slowly to the right.
  const clouds = [[1, 0.06, CLOUD], [4, 0.04, SMALL_CLOUD], [2, 0.05, SMALL_CLOUD], [5, 0.035, CLOUD]];
  clouds.forEach(([y, speed, shape], i) => {
    const span = width + 20;
    const x = Math.round((i * span) / clouds.length + t * speed) % span - 10;
    sprite(shape, y, x, { x: L.cloud[0], y: L.cloud[1] });
  });

  // Birds crossing (morning and day).
  if (period === "day" || period === "morning") {
    const p = t % 320;
    if (p < width + 10) {
      for (const [dx, dy] of [[0, 0], [5, 1]]) {
        const bx = p - 6 + dx;
        const by = 4 + dy + Math.round(Math.sin(p / 6));
        const wing = (t >> 1) % 2;
        put(by + wing, bx, "#2f3442");
        put(by, bx + 1, "#2f3442");
        put(by + wing, bx + 2, "#2f3442");
      }
    }
  }

  // Hills: a far row and a near row, then grass with a few flowers.
  const farTop = height - 8;
  const nearTop = height - 5;
  for (let x = 0; x < width; x++) {
    const far = farTop + Math.round(1.6 * Math.sin(x / 9) + 1.2 * Math.sin(x / 4.3 + 1));
    const near = nearTop + Math.round(1.2 * Math.sin(x / 6 + 2));
    for (let y = far; y < height; y++) put(y, x, L.far);
    for (let y = near; y < height; y++) put(y, x, L.near);
    put(height - 2, x, L.grass[0]);
    put(height - 1, x, L.grass[1]);
    if (hash(x, 7) % 23 === 0 && period !== "night") put(height - 2, x, ["#ffd34d", "#ff8fa6", "#ffffff"][hash(x, 3) % 3]);
  }

  // A little mouse friend scurries across the grass now and then (right to left, with a hop every few steps),
  // deterministic like everything else here (same frame → same picture).
  {
    const p = t % 560;
    if (p < width + 10) {
      const mx = width + 4 - p;
      const hop = (t >> 1) % 4 === 0 ? 1 : 0;
      const my = height - 3 - hop;
      put(my, mx, "#9aa0ad"); // nose (it runs leftward)
      put(my, mx + 1, "#b9bdc9"); // body
      put(my, mx + 2, "#b9bdc9");
      put(my - 1, mx + 2, "#ff9fb2"); // ear
      put(my + (hop ? 1 : 0), mx + 3, "#8b8f9c"); // tail
    }
  }

  // Fireflies (evening and night, not in winter), blinking just above the grass.
  if ((period === "evening" || period === "night") && season !== "winter") {
    for (let i = 0; i < Math.max(3, Math.round(width / 18)); i++) {
      if ((t + i * 7) % 22 >= 7) continue;
      const fx = (hash(i, 11) % width) + Math.round(Math.sin((t + i * 13) / 9) * 2);
      const fy = height - 4 - (hash(i, 5) % 4) + Math.round(Math.cos((t + i * 5) / 7));
      put(fy, fx, "#fff59d");
    }
  }

  // Season: leaves drifting down in autumn, snow in winter.
  if (season === "autumn" || season === "winter") {
    const n = season === "winter" ? Math.max(8, Math.round(width / 6)) : Math.max(4, Math.round(width / 16));
    const fall = height - 2;
    for (let i = 0; i < n; i++) {
      const speed = season === "winter" ? 3 : 4;
      const y = Math.floor((t / speed + hash(i, 1) % fall) % fall);
      const x = (hash(i, 2) % width) + Math.round(Math.sin((t + i * 9) / 6) * 2);
      put(y, x, season === "winter" ? "#ffffff" : ["#e07a2f", "#c94f2a", "#f2b134"][i % 3]);
    }
  }
  return grid;
}

// Pip's own pixels laid over the scene at (x0, y0). Pixels Pip doesn't draw show the scene behind.
export function overlay(scene, sprite, x0, y0) {
  const out = scene.map((row) => [...row]);
  sprite.forEach((row, y) => row.forEach((c, x) => {
    if (c && out[y0 + y] && x0 + x >= 0 && x0 + x < out[y0 + y].length) out[y0 + y][x0 + x] = c;
  }));
  return out;
}
