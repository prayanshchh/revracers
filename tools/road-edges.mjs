import {
  besideEdge,
  stationAt,
} from "../apps/client/src/game/training-layout.ts";

const rowsPerEntry = 40;
const rowsPerPoint = 8;
const searchStep = 0.1;
const searchReach = 4;

export function roadEdges(track, list) {
  const points = track.centerline;
  const count = points.length;
  const spacing = track.length / count;
  const own = (side, i) => points[i % count][side] !== undefined;
  const covers = (side, i) => i + 1 < count && own(side, i) && own(side, i + 1);

  function edgeAt(side, distance) {
    return stationAt(list, track.length, distance)[side];
  }

  function reachAt(side, distance, out) {
    const sign = side === "left" ? 1 : -1;
    const edge = edgeAt(side, distance);
    const beyond = [];
    let last = null;
    for (
      let s = distance - searchReach;
      s <= distance + searchReach;
      s += searchStep
    ) {
      const at = besideEdge(list, track.length, s, sign, out);
      const next = { ahead: at.s - distance, lateral: sign * at.lateral };
      if (last && last.ahead < 0 !== next.ahead < 0) {
        const t = last.ahead / (last.ahead - next.ahead);
        beyond.push(last.lateral + (next.lateral - last.lateral) * t - edge);
      }
      last = next;
    }
    return beyond.length ? Math.max(out, Math.min(...beyond)) : out;
  }

  function runs(side) {
    const found = [];
    for (let i = 0; i + 1 < count; i++) {
      if (!covers(side, i)) continue;
      const last = found.at(-1);
      if (last?.to === i) last.to = i + 1;
      else found.push({ from: i, to: i + 1 });
    }
    return found;
  }

  function section({ distanceOf, besideAt, kerbOf, num, str }) {
    const entries = ["left", "right"].flatMap((side) =>
      runs(side).map(({ from, to }) => {
        const rows = [];
        for (let k = rowsPerPoint * from; k <= rowsPerPoint * to; k++) {
          const distance = (k / rowsPerPoint) * spacing;
          const { near, far, rise, paved } = besideAt(side, distance);
          rows.push(
            [
              distanceOf(distance).toFixed(3),
              edgeAt(side, distance).toFixed(3),
              near.toFixed(3),
              far.toFixed(3),
              rise.toFixed(4),
              paved.toFixed(2),
            ].join(","),
          );
        }
        const texts = [];
        for (let i = 0; i < rows.length; i += rowsPerEntry)
          texts.push(
            str(
              `rows ${String(texts.length).padStart(3, "0")}`,
              rows.slice(i, i + rowsPerEntry).join(";"),
            ),
          );
        return `${num("sign", side === "left" ? 1 : -1)}${str("kerb", kerbOf(side, from * spacing, to * spacing))}${texts.join("")}`;
      }),
    );
    if (!entries.length) return "";
    return `
<section name="Road Edges">${entries.map((entry, i) => `<section name="${String(i + 1)}">${entry}</section>`).join("")}</section>`;
  }

  return { covers, edgeAt, reachAt, section };
}
