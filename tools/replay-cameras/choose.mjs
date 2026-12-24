const first = 76;
const refill = 24;
const cells = 18;
const shortest = 7;
const spacing = 14;
const eager = [1, 1.6, 1.1, 1.7, 1, 0.3, 0.5, 0.3, 0];
const anyView = [1, 1.6, 1.1, 1.7, 1.2, 0.7, 0.9, 0.8, 0.5];

export function runsOf(points, count) {
  const on = new Set(points);
  const from = Array.from({ length: count }, (_, i) => i).find(
    (i) => !on.has(i),
  );
  if (from === undefined) return [[0, count]];
  const runs = [];
  let run = null;
  for (let k = 0; k <= count; k++) {
    const i = (from + k) % count;
    if (k < count && on.has(i)) {
      run ??= [i, 0];
      run[1]++;
    } else if (run) {
      runs.push(run);
      run = null;
    }
  }
  return runs;
}

export function pointsOf(spans, count) {
  return spans.flatMap(([from, size]) =>
    Array.from({ length: size }, (_, k) => (from + k) % count),
  );
}

function band(value, near, far) {
  if (value < near) return 0;
  return value < far ? 1 : 2;
}

function heightWorth(height) {
  if (height < 3) return 1.13;
  if (height < 6) return 1;
  return height < 10 ? 0.85 : 0.75;
}

function cellsOf({ eye, height, spans }, { road, count }, worth) {
  const found = [];
  for (const i of pointsOf(spans, count)) {
    const at = road[i];
    const [ax, ay] = road[(i + count - 1) % count];
    const [bx, by] = road[(i + 1) % count];
    const dx = eye[0] - at[0];
    const dy = eye[1] - at[1];
    const range = Math.hypot(dx, dy);
    if (range < 9) continue;
    const toward =
      (dx * (bx - ax) + dy * (by - ay)) / range / Math.hypot(bx - ax, by - ay);
    const angle = 2 - band(toward, -0.3, 0.55);
    const kind = angle * 3 + band(range, 50, 130);
    const value = worth[kind] * heightWorth(height);
    if (value > 0)
      found.push([i * cells + kind + (height >= 8 ? 9 : 0), value]);
  }
  return found;
}

export function covered(cameras, count) {
  const cover = new Uint8Array(count);
  for (const { spans } of cameras)
    for (const i of pointsOf(spans, count)) cover[i]++;
  return cover;
}

function wanted(kept, survey) {
  const need = new Float32Array(survey.count * cells).fill(1);
  if (kept.length === 0) return need;
  const cover = covered(kept, survey.count);
  return need.map((_, k) => (cover[Math.floor(k / cells)] < 2 ? 1 : 0.003));
}

function apart(a, b) {
  return Math.hypot(a.eye[0] - b.eye[0], a.eye[1] - b.eye[1]) > spacing;
}

function finest(pool, gain) {
  pool.sort((a, b) => b.gain - a.gain);
  let best = null;
  for (const entry of pool) {
    if (best && entry.gain <= best.gain) break;
    entry.gain = gain(entry.found);
    if (!best || entry.gain > best.gain) best = entry;
  }
  return best;
}

export function choosePlaces(survey, kept, tried) {
  const worth = kept.length > 0 ? anyView : eager;
  const least = kept.length > 0 ? 3 : 6;
  const need = wanted(kept, survey);
  const gain = (found) =>
    found.reduce((sum, [cell, value]) => sum + value * need[cell], 0);
  let pool = survey.places
    .filter((place) => !tried.has(place) && kept.every((k) => apart(k, place)))
    .map((place) => ({
      place,
      found: cellsOf(place, survey, worth),
    }))
    .map((entry) => ({ ...entry, gain: gain(entry.found) }));
  const picked = [];
  while (picked.length < (kept.length > 0 ? refill : first)) {
    const best = finest(pool, gain);
    if (!best || best.gain < least) break;
    picked.push(best.place);
    for (const [cell] of best.found) need[cell] *= 0.3;
    const { place } = best;
    pool = pool.filter((entry) => apart(entry.place, place));
  }
  return picked;
}

export function longRuns(points, count) {
  return runsOf(points, count).filter(([, size]) => size >= shortest);
}
