export interface Stage {
  kind: "opening" | "corner" | "landing";
  index: number;
  start: number;
  end: number;
}

export interface StagePosition {
  stage: Stage;
  time: number;
  progress: number;
}

const beats = [0, 3.23, 5.41, 6.94, 8.62, 10.8, 12.31, 16.2];

export function buildUpStages(): Stage[] {
  const last = beats.length - 2;
  return beats.slice(0, -1).map((start, index) => ({
    kind: index === 0 ? "opening" : index === last ? "landing" : "corner",
    index,
    start,
    end: beats[index + 1] ?? start,
  }));
}

export function stageAt(stages: Stage[], time: number): StagePosition | null {
  const stage = stages.find((s) => time >= s.start && time < s.end);
  if (!stage) return null;
  return {
    stage,
    time: time - stage.start,
    progress: (time - stage.start) / (stage.end - stage.start),
  };
}
