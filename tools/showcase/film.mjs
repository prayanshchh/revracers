import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { filmConditions } from "./conditions.mjs";
import {
  encodeHero,
  encodeMontage,
  encodePictures,
  encodeReel,
  loopLead,
} from "./encode.mjs";
import { serveGame } from "./server.mjs";
import { openStage } from "./stage.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const footage = path.join(root, "build/showcase");
const lists = path.join(import.meta.dirname, "shots");
const rate = 30;
const { values: options } = parseArgs({
  options: {
    track: { type: "string" },
    only: { type: "string" },
    base: { type: "string" },
    look: { type: "boolean", default: false },
    footage: { type: "boolean", default: false },
    encode: { type: "boolean", default: false },
    montage: { type: "boolean", default: false },
    readme: { type: "boolean", default: false },
    conditions: { type: "boolean", default: false },
    resume: { type: "boolean", default: false },
    limit: { type: "string" },
  },
});

const read = (name) =>
  JSON.parse(readFileSync(path.join(lists, `${name}.json`), "utf8"));
const say = (text) => process.stdout.write(`${text}\n`);
const picked = options.only?.split(",");
const assembling = options.montage || options.readme;
const everything = !assembling && !options.track && !picked;
const chosen = (plan, id) =>
  !picked ||
  picked.includes(id) ||
  (picked.includes("reel") && plan.reel.includes(id));

function circuits() {
  if (options.track) return options.track.split(",");
  return readdirSync(lists)
    .map((file) => path.basename(file, ".json"))
    .filter((name) => read(name).hero);
}

async function filmShot(page, folder, { id, shot, lead }) {
  const out = path.join(folder, id);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const every = options.look ? 10 : 1;
  const frames = Math.round(shot.seconds * rate);
  const take = (frame, seconds, samples) =>
    page.evaluate((order) => window.showCamera.take(order), {
      id,
      shot,
      frame,
      frames,
      seconds,
      samples,
      width: 1920,
      height: 1080,
    });
  const time = await page.evaluate(
    ([place, distance]) => window.showCamera.until(place, distance),
    shot.at,
  );
  if (time === null) return false;
  const race = await page.evaluate(() => window.showCamera.field());
  for (let k = 0; k < 4; k++) await take(-lead, 1e-4, 1);
  for (let frame = -lead; frame < frames; frame += every) {
    const picture = await take(
      frame,
      (every / rate) * (shot.speed ?? 1),
      options.look ? 1 : (shot.samples ?? 6),
    );
    const name = `${String(frame + lead).padStart(4, "0")}.jpg`;
    writeFileSync(path.join(out, name), Buffer.from(picture, "base64"));
  }
  say(`${id}: from ${time.toFixed(3)} s, ${frames} frames, field ${race}`);
  return true;
}

async function filmScene(base, track, plan, shots) {
  const { browser, page } = await openStage({
    base,
    track,
    scene: plan.scenes[shots[0].shot.scene ?? "race"],
    scale: options.look ? 1 : 1.5,
  });
  const missed = [];
  try {
    for (const shot of shots)
      if (!(await filmShot(page, path.join(footage, track), shot)))
        missed.push(shot);
  } finally {
    await browser.close();
  }
  if (missed.length === shots.length)
    throw new Error(`${track}: no shot of this pass could be filmed`);
  return missed;
}

async function film(base, track, plan) {
  const shots = Object.entries(plan.shots)
    .filter(([id]) => chosen(plan, id))
    .map(([id, shot]) => ({ id, shot, lead: id === plan.hero ? loopLead : 0 }));
  const passes = [
    shots.filter(({ id }) => id === plan.hero),
    ...Object.keys(plan.scenes).map((name) =>
      shots.filter(
        ({ id, shot }) => id !== plan.hero && (shot.scene ?? "race") === name,
      ),
    ),
  ];
  for (const pass of passes) {
    let left = pass;
    while (left.length > 0) left = await filmScene(base, track, plan, left);
  }
}

async function encode(track, plan) {
  const folder = path.join(footage, track);
  const show = path.join(root, "content/tracks", track, "show");
  mkdirSync(show, { recursive: true });
  if (chosen(plan, plan.hero))
    await encodeHero(
      path.join(folder, plan.hero),
      show,
      plan.shots[plan.hero].poster ?? 0,
      say,
    );
  if (plan.reel.some((id) => chosen(plan, id)))
    await encodeReel(folder, plan.reel, show, say);
}

async function record(tracks) {
  const own = options.base
    ? null
    : await serveGame(root, path.join(footage, "players"));
  const base = options.base ?? own.base;
  try {
    for (const track of tracks) {
      const plan = read(track);
      say(track);
      if (options.conditions)
        await filmConditions(
          {
            base,
            track,
            plan,
            raw: path.join(footage, track, "conditions"),
            menu: path.join(root, "content/tracks", track, "menu"),
            say,
          },
          options,
        );
      else await film(base, track, plan);
    }
  } finally {
    await own?.close();
  }
}

async function finish({ montage, readme }) {
  if (montage)
    await encodeMontage(
      footage,
      read("montage").cuts,
      path.join(root, "apps/client/public/loading"),
      say,
    );
  if (readme)
    await encodePictures(
      footage,
      Object.fromEntries(
        Object.entries(read("readme")).filter(
          ([name]) => !picked || picked.includes(name),
        ),
      ),
      path.join(root, "docs/readme"),
      say,
    );
}

async function run(tracks) {
  if (tracks.length > 0 && !options.encode) await record(tracks);
  if (options.look || options.footage || options.conditions) return;
  for (const track of tracks) await encode(track, read(track));
  await finish(everything ? { montage: true, readme: true } : options);
}

await run(assembling && !options.track ? [] : circuits());
process.exit();
