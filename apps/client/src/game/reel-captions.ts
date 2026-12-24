import type { MomentKind, Pass, StoryClip } from "./highlights.ts";

interface Caption {
  headline: string;
  name: string;
}

function placesOf(passes: Pass[], kind: MomentKind): string {
  const first = passes[0]?.position ?? 0;
  const last = passes.at(-1)?.position ?? 0;
  return kind === "slip"
    ? `P${String(first)} → P${String(last + 1)}`
    : `P${String(first + 1)} → P${String(last)}`;
}

export function captionOf(clip: StoryClip, names: string[]): Caption {
  const { kind, passes, detail, car, rival } = clip;
  const driver = names[car] ?? "";
  const target = (who: number) => (who === 0 ? "you" : (names[who] ?? ""));
  const passed = [...new Set(passes.map((p) => target(p.passed)))];
  const others =
    passed.length > 2 ? `${String(passed.length)} cars` : passed.join(", ");
  const finished = detail === "P1" ? "Winner" : detail || "Out of the race";
  const captions: Record<MomentKind, Caption> = {
    start: { headline: detail, name: "" },
    incident: {
      headline: detail,
      name: passes.length > 0 ? placesOf(passes, "slip") : "",
    },
    best: { headline: detail, name: "Best lap" },
    pit: { headline: "Pit stop", name: detail },
    winner: { headline: finished, name: driver },
    finish: { headline: finished, name: driver },
    slip: { headline: placesOf(passes, kind), name: driver },
    pass: {
      headline: placesOf(passes, kind),
      name: `${driver} ${car === 0 ? "pass" : "passes"} ${others}`,
    },
    defence: {
      headline: detail,
      name: `${driver} hold off ${target(rival ?? 0)}`,
    },
  };
  return captions[kind];
}
