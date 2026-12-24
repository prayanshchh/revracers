const rowsPerEntry = 40;

const cross = (a, b) => a[0] * b[1] - a[1] * b[0];

function struck(origin, ray, line) {
  let nearest = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]];
    const along = [b[0] - a[0], b[1] - a[1]];
    const turn = cross(ray, along);
    if (Math.abs(turn) < 1e-9) continue;
    const offset = [a[0] - origin[0], a[1] - origin[1]];
    const reach = cross(offset, along) / turn;
    const share = cross(offset, ray) / turn;
    if (reach > 0 && share >= -1e-6 && share <= 1 + 1e-6)
      nearest = Math.min(nearest, reach);
  }
  return nearest;
}

export function openCorners(track) {
  const count = track.centerline.length;
  const spacing = track.length / count;
  const corners = track.openCorners ?? [];
  const rowOf = (distance) => Math.round(distance / spacing) % count;
  const wallFree = { left: new Set(), right: new Set() };
  for (const corner of corners)
    for (const [distance, , , , , open] of corner.rows)
      if (open) wallFree[corner.side].add(rowOf(distance));

  function standWalls(points, normals) {
    for (const { side, wall } of corners) {
      const sign = side === "left" ? 1 : -1;
      const key = side === "left" ? "wallLeft" : "wallRight";
      const line = wall.map(([x, z]) => [x, -z]);
      for (const i of wallFree[side]) {
        const ray = [sign * normals[i].x, sign * normals[i].y];
        const reach = struck([points[i].x, points[i].y], ray, line);
        const beside = [i - 1, i + 1].some((k) => !wallFree[side].has(k));
        if (beside && Number.isFinite(reach)) points[i][key] = reach;
      }
    }
  }

  function section(distanceOf, num, str) {
    if (!corners.length) return "";
    const lap = (distance) => distanceOf(distance).toFixed(3);
    const sections = corners.map(({ side, rows }, index) => {
      const texts = rows.map(([distance, near, seam, partner, rise]) =>
        [lap(distance), near, seam, lap(partner), rise].join(","),
      );
      const entries = [];
      for (let i = 0; i < texts.length; i += rowsPerEntry)
        entries.push(
          str(
            `rows ${String(entries.length).padStart(3, "0")}`,
            texts.slice(i, i + rowsPerEntry).join(";"),
          ),
        );
      return `<section name="${String(index + 1)}">${num("sign", side === "left" ? 1 : -1)}${entries.join("")}</section>`;
    });
    return `
<section name="Open Corners">${sections.join("")}</section>`;
  }

  return {
    standWalls,
    section,
    free: (side, i) => wallFree[side].has(i % count),
  };
}
