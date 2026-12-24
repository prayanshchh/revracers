const files = import.meta.glob<string>(
  "../../../../content/tracks/*/show/*.{webp,mp4}",
  { eager: true, query: "?url&no-inline", import: "default" },
);

const av1 = 'video/mp4; codecs="av01.0.05M.08"';

export interface Footage {
  still: string;
  clip: string;
}

let fallback: boolean | null = null;

function needsFallback(): boolean {
  fallback ??= document.createElement("video").canPlayType(av1) === "";
  return fallback;
}

function clipFile(name: string): string {
  return needsFallback() ? `${name}-h264.mp4` : `${name}.mp4`;
}

function showFile(track: string, name: string): string {
  return files[`../../../../content/tracks/${track}/show/${name}`] ?? "";
}

export function thumbOf(track: string): string {
  return showFile(track, "thumb.webp");
}

export function footageOf(track: string, name: "hero" | "reel"): Footage {
  return {
    still: showFile(track, `${name}.webp`),
    clip: showFile(track, clipFile(name)),
  };
}

export function openingFootage(): Footage {
  const folder = `${import.meta.env.BASE_URL}loading/`;
  return { still: `${folder}reel.webp`, clip: `${folder}${clipFile("reel")}` };
}
