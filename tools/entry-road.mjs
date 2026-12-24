const width = 3;
const leadRadius = 10;
const pastSeam = 0.5;
const segmentsPerEntry = 20;
const leastSide = 0.05;
const leastWall = 0.1;
const pastWallStart = 3;

const [column, z, camber, left, right, lap, lateral, walled] = [
  0, 2, 3, 4, 5, 6, 7, 8,
];

const lerp = (a, b, t) => a + (b - a) * t;

function strike({ x, y, tx, ty }, line) {
  const spots = line.map(([px, py]) => [
    (px - x) * tx + (py - y) * ty,
    (py - y) * tx - (px - x) * ty,
  ]);
  const k = spots.findIndex(([ahead]) => ahead > 0);
  if (k < 1) return null;
  const [[a, near], [b, far]] = [spots[k - 1], spots[k]];
  return lerp(near, far, a / (a - b));
}

export function entryRoad(track) {
  const road = track.pitLane?.entryRoad;
  const spacing = track.length / track.centerline.length;
  const halfTrack = track.width / 2;

  const pitWall = [];

  function edgeAt(distance) {
    const next = road.edge.findIndex(([at]) => at >= distance);
    if (next < 1) return -Infinity;
    const [[a, near], [b, far]] = [road.edge[next - 1], road.edge[next]];
    return lerp(near, far, (distance - a) / (b - a));
  }

  function drawnWall(points, normals) {
    const { wallStart, pitWall: face } = track.pitLane;
    const spots = road.lapWall
      .filter(([distance]) => distance > track.openCorners[0].to)
      .concat([wallStart, wallStart + pastWallStart].map((d) => [d, face]));
    return spots.map(([distance, reach]) => {
      const at = distance / spacing;
      const i = Math.floor(at) % points.length;
      const next = points[(i + 1) % points.length];
      const [p, { x, y }] = [points[i], normals[i]];
      return [
        lerp(p.x, next.x, at % 1) + x * reach,
        lerp(p.y, next.y, at % 1) + y * reach,
      ];
    });
  }

  function facePitWall(points) {
    if (!road) return;
    const { wallStart } = track.pitLane;
    points.forEach((p, i) => {
      if (p.shift === 0 || i * spacing > wallStart + spacing) return;
      if (i * spacing < track.openCorners[0].to) return;
      const reach = strike(p, pitWall);
      if (reach !== null) p.pitWallAt = Math.max(reach, halfTrack + leastWall);
    });
  }

  function besidePitWall(from, to, start, end, shift) {
    if (!from.pitWallAt || !to.pitWallAt) return {};
    const wall = (t) => lerp(from.pitWallAt, to.pitWallAt, t) + shift;
    return { wallLeftStart: wall(start), wallLeftEnd: wall(end), leastSide };
  }

  function standWalls(points, normals) {
    if (!road) return;
    pitWall.push(...drawnWall(points, normals));
    const [corner] = track.openCorners;
    for (const [distance, , seam] of corner.rows)
      points[Math.round(distance / spacing)].wallLeft = seam;
    for (const [distance, reach] of road.lapWall)
      points[Math.round(distance / spacing)].wallLeft = reach;
  }

  function parts(biarc) {
    const rows = road.rows.map((row, i) => {
      const a = road.rows[Math.max(i - 1, 0)];
      const b = road.rows[Math.min(i + 1, road.rows.length - 1)];
      const size = Math.hypot(b[column] - a[column], b[1] - a[1]);
      return {
        x: row[column],
        y: -row[1],
        tx: (b[column] - a[column]) / size,
        ty: (a[1] - b[1]) / size,
        row,
      };
    });
    return rows.slice(1).flatMap((to, i) => {
      const from = rows[i];
      const pieces = biarc(from, to);
      const total = pieces.reduce((sum, piece) => sum + piece.length, 0);
      let run = 0;
      return pieces.map((piece) => {
        const ends = [run / total, (run + piece.length) / total];
        run += piece.length;
        const both = (at) => ends.map((t) => lerp(from.row[at], to.row[at], t));
        return { ...piece, both, walled: from.row[walled] && to.row[walled] };
      });
    });
  }

  function section({ biarc, start, lapToEngine, shiftAt, num, str }) {
    if (!road) return "";
    const heading = Math.atan2(start.ty, start.tx);
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    const inFrame = (x, y) => {
      const [dx, dy] = [x - start.x, y - start.y];
      return [dx * c + dy * s, dy * c - dx * s];
    };
    const [first, second] = road.rows;
    const aim =
      Math.atan2(first[1] - second[1], second[column] - first[column]) -
      heading;
    const lead = Math.atan2(Math.sin(aim), Math.cos(aim));
    const [x, y] = inFrame(first[column], -first[1]);
    const texts = parts(biarc).map((part) => {
      const heights = part.both(z).flatMap((height, i) => {
        const tilt = (part.both(camber)[i] * width) / 2;
        return [height - start.z + tilt, height - start.z - tilt];
      });
      const rightEdge = part.both(right).map((v) => -v);
      const laps = part.both(lap);
      const shifts = laps.map(shiftAt);
      const laterals = part.both(lateral);
      const edges = laterals.map((v, i) =>
        Math.max(v - rightEdge[i], edgeAt(laps[i])),
      );
      return [
        part.kind,
        ...[
          part.length,
          part.arc,
          ...heights,
          ...part.both(left),
          ...rightEdge.map((v) => (part.walled ? v : v + pastSeam)),
          ...rightEdge,
          ...laps.map(lapToEngine),
          ...laterals.map((v, i) => v - shifts[i]),
          ...edges.map((v, i) => v - shifts[i]),
        ].map((v) => Number(v.toFixed(5))),
        part.walled ? 1 : 0,
      ].join(",");
    });
    const entries = [];
    for (let i = 0; i < texts.length; i += segmentsPerEntry)
      entries.push(
        str(
          `segments ${String(entries.length).padStart(3, "0")}`,
          texts.slice(i, i + segmentsPerEntry).join(";"),
        ),
      );
    const [noseX, noseZ, radius] = road.nose;
    const nose = inFrame(noseX, -noseZ);
    return `
<section name="Entry Road">${[
      num("width", width, "m"),
      num("lead radius", leadRadius, "m"),
      num("lead arc", lead),
      num("x", x, "m"),
      num("y", y, "m"),
      num("nose x", nose[0], "m"),
      num("nose y", nose[1], "m"),
      num("nose radius", radius, "m"),
      ...entries,
    ].join("")}</section>`;
  }

  return { standWalls, facePitWall, besidePitWall, section };
}
