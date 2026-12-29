import { randomBytes } from "node:crypto";
import { chromium } from "@playwright/test";
import { installCamera } from "./camera.mjs";
import { virtualClock } from "./clock.mjs";

const loadLimit = 110_000;
const raceSeed = 2026;
const racing = {
  version: 3,
  session: "race",
  laps: 5,
  buildUp: false,
  engineerVoice: false,
  musicVolume: 0,
  safetyCar: "off",
  redFlags: false,
  difficulty: 90,
  startSlot: 6,
  racingLine: "off",
  clouds: "scarce clouds",
};

async function seedPlayer(context, base) {
  const key = randomBytes(32).toString("base64url");
  await context.request.post(`${base}/api/players`, { data: { key } });
  await context.request.put(`${base}/api/me`, {
    data: {
      firstName: "Asha",
      lastName: "Rao",
      nationality: "IN",
      number: 44,
      team: "corvus",
    },
    headers: { authorization: `Bearer ${key}` },
  });
  return key;
}

async function takeControl(page) {
  await page.waitForFunction(
    () =>
      document.body?.dataset["driveStatus"] === "running" &&
      document.querySelector("[data-testid=drive-status]")?.hidden,
    null,
    { timeout: loadLimit, polling: 200 },
  );
  await page.evaluate(() => {
    window.showClock.freeze();
  });
  await page.evaluate(installCamera);
}

export async function raceAgain(page, settings) {
  await page.evaluate((changes) => {
    const stored = JSON.parse(localStorage["revracers.settings"]);
    localStorage["revracers.settings"] = JSON.stringify({
      ...stored,
      ...changes,
    });
  }, settings);
  await page.reload({ waitUntil: "commit" });
  await takeControl(page);
}

export async function openStage({ base, track, scene, scale }) {
  const browser = await chromium.launch({
    channel: "chrome",
    args: [
      "--mute-audio",
      "--disable-speech-api",
      "--enable-unsafe-webgpu",
      "--ignore-gpu-blocklist",
      "--enable-gpu",
    ],
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: scale,
    });
    await context.addInitScript(virtualClock);
    await context.addInitScript(
      ({ key, settings }) => {
        localStorage.setItem("revracers.tutorial", "done");
        localStorage.setItem("revracers.player", key);
        localStorage["revracers.settings"] ??= JSON.stringify(settings);
      },
      {
        key: await seedPlayer(context, base),
        settings: { ...racing, track, ...scene.settings },
      },
    );
    const page = await context.newPage();
    const light = ["hour", "sky"]
      .filter((name) => scene[name])
      .map((name) => `&${name}=${scene[name]}`)
      .join("");
    await page.goto(
      `${base}/?autostart=1&autopilot&debug&fullres&seed=${raceSeed}${light}`,
      { waitUntil: "commit" },
    );
    await takeControl(page);
    return { browser, page };
  } catch (error) {
    await browser.close();
    throw error;
  }
}
