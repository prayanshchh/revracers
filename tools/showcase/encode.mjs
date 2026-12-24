import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

export const loopLead = 18;
const rate = 30;
const colour =
  "out_color_matrix=bt709:out_range=tv,format=yuv420p10le,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv";
const heroSize = [1920, 1080];
const reelSize = [1600, 900];

const codecs = {
  av1: {
    file: (name) => `${name}.mp4`,
    from: 30,
    args: (crf) => [
      "-c:v",
      "libsvtav1",
      "-preset",
      "4",
      "-crf",
      String(crf),
      "-pix_fmt",
      "yuv420p10le",
      "-svtav1-params",
      "tune=0:enable-variance-boost=1",
      "-g",
      "150",
    ],
  },
  h264: {
    file: (name) => `${name}-h264.mp4`,
    from: 21,
    args: (crf) => [
      "-c:v",
      "libx264",
      "-preset",
      "slow",
      "-crf",
      String(crf),
      "-pix_fmt",
      "yuv420p",
      "-profile:v",
      "high",
      "-g",
      "150",
    ],
  },
};

const ffmpeg = (args) =>
  execFileSync("ffmpeg", ["-y", "-v", "error", ...args], {
    stdio: "inherit",
    env: { ...process.env, SVT_LOG: "1" },
  });
const kilobytes = (file) => statSync(file).size / 1000;

async function fit(target, limit, steps, make) {
  let made = null;
  const sizeAt = async (step) => {
    if (made !== step) await make(steps[step]);
    made = step;
    return kilobytes(target);
  };
  let [low, high] = [0, steps.length - 1];
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if ((await sizeAt(middle)) <= limit) high = middle;
    else low = middle + 1;
  }
  const size = await sizeAt(low);
  if (size > limit) process.exitCode = 1;
  return `${target}: ${size.toFixed(0)} of ${limit} KB at ${steps[low]}`;
}

const stepped = (from, step, count) =>
  Array.from({ length: count }, (_, k) => from + k * step);

async function clip(name, out, limits, input, say) {
  for (const [codec, limit] of Object.entries(limits)) {
    const { file, args, from } = codecs[codec];
    const target = path.join(out, file(name));
    say(
      await fit(target, limit, stepped(from, 2, 16), (crf) => {
        ffmpeg([
          ...input,
          ...args(crf),
          "-an",
          "-movflags",
          "+faststart",
          target,
        ]);
      }),
    );
  }
}

export async function still(source, target, [width, height], quality) {
  await sharp(source)
    .resize(width, height)
    .webp({ quality, effort: 6, smartSubsample: true })
    .toFile(target);
}

async function fitStill(source, target, size, limit, say) {
  say(
    await fit(target, limit, stepped(90, -4, 16), (quality) =>
      still(source, target, size, quality),
    ),
  );
}

const frames = (folder) => ["-framerate", String(rate), "-i", folder];

function loopGraph(total, start) {
  const seam = total - loopLead;
  const cut = (name, from, to) =>
    `[${name}]trim=start_frame=${from}:end_frame=${to},setpts=PTS-STARTPTS[${name}t]`;
  const parts = [
    ["body", start, seam],
    ["tail", seam, total],
    ["lead", 0, loopLead],
    ["rest", loopLead, start],
  ].filter(([, from, to]) => to > from);
  const order = ["bodyt", "seam", ...(start > loopLead ? ["restt"] : [])];
  return [
    `[0:v]split=${parts.length}${parts.map(([name]) => `[${name}]`).join("")}`,
    ...parts.map((part) => cut(...part)),
    `[tailt][leadt]blend=all_expr='A+(B-A)*(N+1)/${loopLead + 1}'[seam]`,
    `${order.map((name) => `[${name}]`).join("")}concat=n=${order.length},scale=${heroSize.join(":")}:flags=lanczos:${colour}[v]`,
  ].join(";");
}

export async function encodeHero(folder, out, poster, say) {
  const start = loopLead + Math.round(poster * rate);
  const first = path.join(folder, `${String(start).padStart(4, "0")}.jpg`);
  await fitStill(first, path.join(out, "hero.webp"), heroSize, 350, say);
  await fitStill(first, path.join(out, "thumb.webp"), [480, 270], 25, say);
  await clip(
    "hero",
    out,
    { av1: 2500, h264: 4000 },
    [
      ...frames(path.join(folder, "%04d.jpg")),
      "-filter_complex",
      loopGraph(readdirSync(folder).length, start),
      "-map",
      "[v]",
    ],
    say,
  );
}

async function cutTogether(folders, out, limits, say) {
  const inputs = folders.flatMap((folder) =>
    frames(path.join(folder, "%04d.jpg")),
  );
  const parts = folders.map((_, k) => `[${k}:v]setpts=PTS-STARTPTS[c${k}]`);
  const joined = folders.map((_, k) => `[c${k}]`).join("");
  const graph = [
    ...parts,
    `${joined}concat=n=${folders.length},scale=${reelSize.join(":")}:flags=lanczos:${colour}[v]`,
  ].join(";");
  await fitStill(
    path.join(folders[0], "0000.jpg"),
    path.join(out, "reel.webp"),
    reelSize,
    200,
    say,
  );
  await clip(
    "reel",
    out,
    limits,
    [...inputs, "-filter_complex", graph, "-map", "[v]"],
    say,
  );
}

export async function encodeReel(folder, cuts, out, say) {
  const folders = cuts.map((id) => path.join(folder, id));
  await cutTogether(folders, out, { av1: 2800, h264: 4000 }, say);
}

export async function encodeMontage(footage, cuts, out, say) {
  mkdirSync(out, { recursive: true });
  const folders = cuts.map((cut) => path.join(footage, cut));
  await cutTogether(folders, out, { av1: 5000, h264: 8000 }, say);
}

export async function encodePictures(footage, pictures, out, say) {
  for (const [name, { shot, size, frame = 0 }] of Object.entries(pictures)) {
    const target = path.join(out, name);
    const source = `${String(frame).padStart(4, "0")}.jpg`;
    await sharp(path.join(footage, shot, source))
      .resize(...size)
      .jpeg({ quality: 88, mozjpeg: true })
      .toFile(target);
    say(`${target}: ${kilobytes(target).toFixed(0)} KB`);
  }
}
