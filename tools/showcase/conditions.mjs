import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { still } from "./encode.mjs";
import { openStage, raceAgain } from "./stage.mjs";

const times = ["dawn", "morning", "noon", "afternoon", "dusk", "night"];
const skies = {
  clear: { clouds: "no cloud", rain: "none" },
  "light-cloud": { clouds: "scarce clouds", rain: "none" },
  overcast: { clouds: "full cover", rain: "none" },
  "light-rain": { clouds: "full cover", rain: "little" },
  "heavy-rain": { clouds: "full cover", rain: "medium" },
  storm: { clouds: "full cover", rain: "heavy" },
};

function wanted(raw, { only, resume, limit }) {
  const names = only?.split(",");
  return Object.entries(skies)
    .flatMap(([sky, weather]) =>
      times.map((timeOfDay) => ({
        name: `${timeOfDay}-${sky}`,
        settings: { ...weather, timeOfDay },
      })),
    )
    .filter(({ name }) => !names || names.includes(name))
    .filter(({ name }) => !resume || !existsSync(path.join(raw, `${name}.png`)))
    .slice(0, limit ? Number(limit) : undefined);
}

export async function filmConditions(
  { base, track, plan, raw, menu, say },
  options,
) {
  const jobs = wanted(raw, options);
  if (jobs.length === 0) return;
  mkdirSync(raw, { recursive: true });
  mkdirSync(path.join(menu, "thumb"), { recursive: true });
  const { browser, page } = await openStage({
    base,
    track,
    scene: { settings: { session: "practice", ...jobs[0].settings } },
    scale: 1,
  });
  try {
    for (const [index, { name, settings }] of jobs.entries()) {
      if (index > 0) await raceAgain(page, settings);
      const picture = await page.evaluate(
        (shot) => window.showCamera.portrait(shot),
        plan.conditions,
      );
      const source = path.join(raw, `${name}.png`);
      writeFileSync(source, Buffer.from(picture, "base64"));
      await still(source, path.join(menu, `${name}.webp`), [1280, 720], 74);
      await still(
        source,
        path.join(menu, "thumb", `${name}.webp`),
        [384, 216],
        72,
      );
      say(`${track} ${name}`);
    }
  } finally {
    await browser.close();
  }
}
