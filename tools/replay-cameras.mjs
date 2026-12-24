import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import {
  choosePlaces,
  covered,
  longRuns,
  runsOf,
} from "./replay-cameras/choose.mjs";

const rounds = 14;
const skyEvery = 2;
const enoughBare = 6;
const spareRoad = [10, 5, 2, 0];
const mayStayThin = 0.05;
const worthwhile = 0.005;
const mostIdle = 2;
const quietLooks = 8;
const mostLooks = 90;
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    check: { type: "boolean", default: false },
    base: { type: "string", default: "http://127.0.0.1:5173" },
  },
});
const [track] = positionals;
if (!track)
  throw new Error(
    "Use node tools/replay-cameras.mjs <circuit> [--check] [--base=<dev server>]",
  );
const folder = path.join("content/tracks", track);
const file = path.join(folder, "cameras.json");
const readJson = (name) => JSON.parse(readFileSync(name, "utf8"));
const say = (text) => process.stdout.write(`${track}: ${text}\n`);

async function openGame() {
  const browser = await chromium.launch({
    channel: "chrome",
    args: [
      "--mute-audio",
      "--disable-speech-api",
      "--enable-unsafe-webgpu",
      "--ignore-gpu-blocklist",
    ],
  });
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
  page.setDefaultTimeout(0);
  await page.routeWebSocket(/./, () => undefined);
  await page.addInitScript((id) => {
    performance.setResourceTimingBufferSize(10_000);
    localStorage.setItem("revracers.tutorial", "done");
    localStorage.setItem(
      "revracers.settings",
      JSON.stringify({ version: 3, track: id, buildUp: false }),
    );
  }, track);
  const school = track === "training-ground" ? "&tutorial" : "&autopilot";
  await page.goto(`${values.base}/?autostart=1&debug=1&fullres${school}`);
  await page.waitForFunction(
    () => document.body.dataset.driveStatus === "running",
    null,
    { timeout: 240_000 },
  );
  await allBuilt(page);
  await page.evaluate(() => {
    window.requestAnimationFrame = () => 0;
  });
  await page.addScriptTag({
    path: "tools/replay-cameras/page.mjs",
    type: "module",
  });
  await page.waitForFunction(() => window.tvSurvey !== undefined, null, {
    timeout: 20_000,
    polling: 200,
  });
  const { pit } = readJson(path.join(folder, "sd-frame.json"));
  await page.evaluate((pit) => {
    window.tvSurvey.pit = pit ?? null;
  }, pit);
  return { browser, page };
}

async function allBuilt(page) {
  const size = () =>
    page.evaluate(() => {
      let things = 0;
      window.f1Debug.scene.scene.traverse(() => things++);
      return things;
    });
  let before = -1;
  let same = 0;
  for (let k = 0; k < mostLooks && same < quietLooks; k++) {
    const now = await size();
    same = now === before ? same + 1 : 0;
    before = now;
    await page.waitForTimeout(1000);
  }
  say(`${String(before)} parts in the scene`);
}

const look = (page, cameras) =>
  page.evaluate((list) => window.tvSurvey.look(list), cameras);

async function survey(page) {
  const half = readJson(path.join(folder, "track.json")).width / 2;
  const found = await page.evaluate(
    (half) => window.tvSurvey.survey(half),
    half,
  );
  const { count, length } = found;
  found.places = found.places
    .map((place) => ({ ...place, spans: longRuns(place.sees, count) }))
    .filter(({ spans }) => spans.length > 0);
  say(`${String(found.places.length)} places can see the road`);
  const kept = [];
  const known = new Map();
  for (const spare of spareRoad) {
    for (const camera of kept)
      camera.spans = spansWith(camera.views, count, spare, spare);
    await place(page, found, { kept, known }, spare);
    if (thin(kept, count) <= count * mayStayThin) break;
  }
  write(kept, found, length / count);
}

const thin = (kept, count) => covered(kept, count).filter((n) => n < 2).length;

const spansWith = (views, count, left, right) =>
  longRuns(
    views
      .filter(([, sides]) => sides.some(([l, r]) => l >= left && r >= right))
      .map(([i]) => i),
    count,
  );

async function meet(page, picked, known) {
  const fresh = picked.filter((spot) => !known.has(spot));
  const seen = await look(page, fresh);
  fresh.forEach((spot, k) => known.set(spot, seen[k]));
}

async function place(page, found, { kept, known }, spare) {
  const { count } = found;
  const tried = new Set();
  let before = count;
  let idle = 0;
  for (let round = 0; round < rounds; round++) {
    const picked = choosePlaces(found, kept, tried);
    await meet(page, picked, known);
    for (const spot of picked) {
      tried.add(spot);
      const { views, buried } = known.get(spot);
      const spans = spansWith(views, count, spare, spare);
      if (spans.length > 0 && !buried) kept.push({ ...spot, views, spans });
    }
    const bare = thin(kept, count);
    say(
      `${String(kept.length)} cameras, ${String(bare * 10)} m still thin, ${String(spare)} m to spare`,
    );
    idle = before - bare < count * worthwhile ? idle + 1 : 0;
    if (picked.length === 0 || bare <= enoughBare || idle > mostIdle) break;
    before = bare;
  }
}

function holds([from, size, left, right], other, count) {
  const into = (((other[0] - from) % count) + count) % count;
  const inside = into + other[1] <= size || size === count;
  return inside && left >= other[2] && right >= other[3];
}

function windowsOf(views, count) {
  const kinds = new Map(
    views.flatMap(([, sides]) => sides).map((side) => [side.join(), side]),
  );
  const all = [...kinds.values()].flatMap(([left, right]) =>
    spansWith(views, count, left, right).map((span) => [...span, left, right]),
  );
  return all.filter(
    (span, k) =>
      !all.some(
        (other, n) =>
          n !== k &&
          holds(other, span, count) &&
          (n < k || !holds(span, other, count)),
      ),
  );
}

function skyRows(sky) {
  const { length } = sky;
  return sky
    .map((row, i) =>
      row.map((rise, k) =>
        Math.max(
          rise,
          sky[(i + length - 1) % length][k],
          sky[(i + 1) % length][k],
        ),
      ),
    )
    .filter((_, i) => i % skyEvery === 0);
}

function write(kept, { count, sky }, step) {
  const metres = (i) => Math.round((i % count) * step);
  const plan = {
    skyStep: Number((step * skyEvery).toFixed(4)),
    cameras: kept.map(({ eye, views }) => ({
      eye: eye.map((v) => Number(v.toFixed(2))),
      sees: windowsOf(views, count).map(([from, size, left, right]) => [
        metres(from),
        metres(from + size - 1),
        left,
        right,
      ]),
    })),
    sky: skyRows(sky),
  };
  writeFileSync(file, `${JSON.stringify(plan)}\n`);
}

async function check(page) {
  const { length, count } = await page.evaluate(() => {
    const { length, count } = window.tvSurvey;
    return { length, count };
  });
  const step = length / count;
  const cameras = readJson(file).cameras.flatMap(({ eye, sees }) =>
    sees.map(([from, to, left, right]) => {
      const start = Math.round(from / step);
      const size = Math.round(
        ((((to - from) % length) + length) % length) / step,
      );
      const spans = [[start % count, size + 1]];
      return { eye, left, right, spans };
    }),
  );
  const seen = await look(page, cameras);
  const bad = cameras.flatMap(({ eye, spans, left, right }, k) => {
    const where = `view ${String(k)} from ${eye.map(Math.round).join(", ")}`;
    if (seen[k].buried) return [`${where} is inside or under something`];
    const clear = new Set(
      seen[k].views
        .filter(([, sides]) => sides.some(([l, r]) => l >= left && r >= right))
        .map(([i]) => i),
    );
    const lost = spans.flatMap(([from, size]) =>
      Array.from({ length: size }, (_, n) => (from + n) % count).filter(
        (i) => !clear.has(i),
      ),
    );
    return runsOf(lost, count).map(
      ([from, size]) =>
        `${where} cannot see ${String(Math.round(from * step))} m to ${String(Math.round((from + size) * step))} m`,
    );
  });
  for (const line of bad) say(line);
  say(
    bad.length === 0
      ? `all ${String(cameras.length)} views are clear`
      : "run again without --check to place the cameras afresh",
  );
  if (bad.length > 0) process.exitCode = 1;
}

const { browser, page } = await openGame();
await (values.check ? check(page) : survey(page));
await browser.close();
