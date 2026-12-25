import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { asha, seedPlayer } from "../support/player.ts";
import { repoRoot } from "../support/repo.ts";
import { slowNetwork } from "../support/slow-network.ts";

interface Sample {
  label: string;
  value: number;
  colour: string;
}

declare global {
  interface Window {
    loadSamples: Sample[];
  }
}

const loaderRed = "rgb(255, 46, 46)";
const carsCheckedOut = !readFileSync(
  path.join(repoRoot, "content/cars", asha.team, "lod.glb"),
)
  .subarray(0, 40)
  .toString()
  .startsWith("version https://git-lfs");

function sampleLoadBars(): void {
  window.loadSamples = [];
  const labelOf = (box: Element) => {
    const label =
      box.querySelector("[data-status-text]") ?? box.querySelector("span");
    return label?.textContent.trim() ?? "";
  };
  const record = (box: Element | null) => {
    const bar = box?.querySelector("[role=progressbar]");
    if (!box?.isConnected || !bar) return;
    const fill = bar.querySelector("i");
    window.loadSamples.push({
      label: labelOf(box),
      value: Number(bar.getAttribute("aria-valuenow")),
      colour: fill
        ? (/rgb\([^)]*\)/.exec(getComputedStyle(fill).backgroundImage)?.[0] ??
          "")
        : "",
    });
  };
  setInterval(() => {
    record(
      document.querySelector(".status:not([hidden])") ??
        document.querySelector(".front-car-loading"),
    );
  }, 40);
  const setAttribute = Object.getOwnPropertyDescriptor(
    Element.prototype,
    "setAttribute",
  )?.value as (this: Element, name: string, value: string) => void;
  Element.prototype.setAttribute = function (name, value) {
    setAttribute.call(this, name, value);
    if (name === "aria-valuenow")
      record(this.closest(".status:not([hidden]), .front-car-loading"));
  };
}

function storedAssets(page: Page): Promise<string[]> {
  return page.evaluate(async () =>
    (await (await caches.open("revracers-assets")).keys()).map(
      (request) => new URL(request.url).pathname,
    ),
  );
}

async function hubReady(page: Page): Promise<void> {
  await expect(page.locator(".front-hub")).toBeVisible({ timeout: 120_000 });
  await expect(page.locator(".front-car-loading")).toHaveCount(0, {
    timeout: 120_000,
  });
}

function phases(samples: Sample[]): Sample[][] {
  const runs: Sample[][] = [];
  for (const sample of samples) {
    const run = runs.at(-1);
    const previous = run?.at(-1);
    if (run && previous && sample.value >= previous.value) run.push(sample);
    else runs.push([sample]);
  }
  return runs;
}

function longestPlateau(values: number[]): number {
  let longest = 0;
  let length = 0;
  values.forEach((value, index) => {
    length = value === values[index - 1] ? length + 1 : 1;
    longest = Math.max(longest, length);
  });
  return longest;
}

function colours(samples: Sample[]): Set<string> {
  return new Set(
    samples.filter((sample) => sample.value > 0).map((sample) => sample.colour),
  );
}

function partway(run: Sample[]): Set<number> {
  return new Set(
    run.map((sample) => sample.value).filter((value) => value % 100 !== 0),
  );
}

test.describe("loading progress", () => {
  test.setTimeout(240_000);

  test("the start and the hub cars show bars that fill with the download in red", async ({
    page,
    context,
  }) => {
    await seedPlayer(context);
    await page.addInitScript(() => {
      localStorage.setItem("revracers.tutorial", "skipped");
    });
    await page.goto("/?intro=off");
    await expect(page.locator(".front-hub")).toBeVisible({ timeout: 60_000 });
    await expect(page.locator(".front-car-loading")).toHaveCount(0, {
      timeout: 60_000,
    });

    await page.evaluate(() => caches.delete("revracers-assets"));
    await page.addInitScript(sampleLoadBars);
    await slowNetwork(page, 40);
    await page.goto("/?intro=off");
    await expect(page.locator(".front-hub")).toBeVisible({ timeout: 120_000 });
    await expect(page.locator(".front-car-loading")).toHaveCount(0, {
      timeout: 120_000,
    });
    const samples = await page.evaluate(() => window.loadSamples);

    expect(samples.map((sample) => sample.label)).not.toContainEqual(
      expect.stringMatching(/speed dreams|cars|webgpu/i),
    );
    expect(colours(samples)).toEqual(new Set([loaderRed]));
    const runs = phases(samples);
    expect(runs.length).toBeLessThanOrEqual(2);
    if (carsCheckedOut)
      expect(
        Math.max(...runs.map((run) => partway(run).size)),
      ).toBeGreaterThanOrEqual(10);
    for (const run of runs) expect(run.at(-1)?.value).toBe(100);
  });

  test("a second visit takes the game's files from the browser instead of downloading them again", async ({
    page,
    context,
  }) => {
    await seedPlayer(context);
    await page.addInitScript(() => {
      localStorage.setItem("revracers.tutorial", "skipped");
    });
    const fetched: string[] = [];
    page.on("request", (request) => {
      const { pathname } = new URL(request.url());
      if (request.resourceType() === "fetch" && pathname.startsWith("/assets/"))
        fetched.push(pathname);
    });
    await page.goto("/?intro=off");
    await hubReady(page);
    let files = 0;
    let parts = 0;
    await expect
      .poll(
        async () => {
          const seen = new Set(fetched).size;
          const stored = await storedAssets(page);
          const steady =
            seen === files &&
            stored.length === parts &&
            new Set(stored).size === seen;
          files = seen;
          parts = stored.length;
          return steady;
        },
        { intervals: [1500], timeout: 90_000 },
      )
      .toBe(true);
    expect(fetched.filter((file) => file.endsWith(".wasm"))).toHaveLength(1);
    if (carsCheckedOut) {
      for (const prefix of ["car", "crew", "landmarks", "road", "lod"])
        expect(
          fetched.filter(
            (file) =>
              file.startsWith(`/assets/${prefix}-`) && file.endsWith(".glb"),
          ),
        ).toHaveLength(1);
      expect(
        fetched.filter((file) => /\/grid-[\w-]+\.bin$/.test(file)),
      ).toHaveLength(1);
    } else {
      expect(
        fetched.filter((file) => file.endsWith(".glb")).length,
      ).toBeGreaterThan(5);
    }

    const first = new Set(fetched);
    fetched.length = 0;
    await page.reload();
    await hubReady(page);
    await page.waitForTimeout(3000);
    expect(fetched.filter((file) => first.has(file))).toEqual([]);
  });

  if (process.platform !== "linux") {
    test("loading the circuit fills the bars steadily instead of jumping at the end", async ({
      page,
      context,
    }) => {
      await seedPlayer(context);
      await page.addInitScript(sampleLoadBars);
      await slowNetwork(page, 160);
      await page.goto(`/?autostart&team=${asha.team}`);
      await expect(page.getByTestId("drive-status")).toBeHidden({
        timeout: 180_000,
      });
      const samples = await page.evaluate(() => window.loadSamples);

      const circuit = samples.filter((sample) =>
        sample.label.startsWith("Loading Austin"),
      );
      const values = circuit.map((sample) => sample.value);
      expect(values).toEqual(values.toSorted((a, b) => a - b));
      expect(Math.max(...values)).toBeGreaterThanOrEqual(80);
      const steps = new Set(values.filter((value) => value > 0));
      expect(steps.size).toBeGreaterThanOrEqual(20);
      expect(longestPlateau(values)).toBeLessThan(values.length * 0.35);
      expect(colours(circuit)).toEqual(new Set([loaderRed]));
    });
  }
});
