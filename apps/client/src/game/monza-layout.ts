import { chicanes, escapePaving } from "./monza-chicanes.ts";
import { type StandLine, lineStandSeats, standSeats } from "./grandstand.ts";
import { anello, type OvalSection } from "./monza-anello.ts";
import type { DesertVenue } from "./desert-layout.ts";
import { lotParts } from "./desert-lots.ts";
import { refined } from "./refined.ts";
import { serviceParts } from "./desert-service.ts";
import { pavingParts } from "./desert-paving.ts";
import { type LampSpot, lampGains } from "./desert-lamps.ts";
import { laneEdges, pitLaneParts } from "./desert-pitlane.ts";
import {
  type StreetTrack,
  pitMarkings,
  pitSign,
  spanRows,
} from "./street-layout.ts";
import { crewSpots, garageCars } from "./street-pit.ts";
import { dressed, venueParts } from "./street-venue.ts";
import {
  type LinePath,
  type Part,
  type Station,
  Builder,
  edgeLines,
  kerbParts,
  markings,
  place,
  rectangle,
  road,
  stations,
  up,
  wrap,
} from "./training-layout.ts";
import { MonzaKit, orientFaces } from "./monza-kit.ts";
import {
  angledStands,
  tifosi,
  scoreboards,
  type Screen,
} from "./monza-grandstands.ts";
import { parkBuildings } from "./monza-houses.ts";
import { monzaPits } from "./monza-pits.ts";
import { clearUnderDeck } from "./monza-crossing.ts";
import { sopraelevata } from "./monza-oval.ts";
import { parkField, verges } from "./monza-park.ts";
import { clearGore, runoffPaint } from "./monza-runoff-paint.ts";
import { type Tent, tentParts } from "./monza-tents.ts";
import { trackside } from "./monza-trackside.ts";
import type { Yard } from "./monza-village.ts";

interface MonzaVenue extends DesertVenue {
  standLines?: StandLine[];
  oval?: OvalSection[];
  podium?: { at: number };
  tower?: { at: number; lateral: number };
  bridges?: { kind: string; at: number }[];
  screens?: Screen[];
  marquees?: Tent[];
  yard?: Yard;
}

export function monzaSeats(list: Station[], length: number, venue: MonzaVenue) {
  return standSeats(list, length, venue.stands.map(dressed)).concat(
    lineStandSeats(venue.standLines ?? []),
  );
}

function braking(list: Station[], track: StreetTrack) {
  for (const turn of track.turns ?? []) {
    if (![1, 4, 6, 7, 8, 11].includes(turn.number)) continue;
    const run = turn.number === 1 ? 167 : turn.number === 7 ? 72 : 125;
    for (const row of list) {
      const d = wrap(turn.distance - row.s, track.length);
      if (d < run)
        row.rubber = Math.max(
          row.rubber,
          0.45 + 0.55 * Math.min(1, (run - d) / 33),
        );
    }
  }
}

function racingSurface(kit: MonzaKit) {
  const { list, track } = kit;
  const surface = road(list, track);
  const vertices = surface.position.length / 3;
  const cols = vertices / (list.length + 1);
  const profile = new Float32Array(vertices * 2);
  for (let i = 0; i <= list.length; i++) {
    const row = list[i % list.length];
    if (!row) continue;
    const up = kit.at(row.s + 34).y;
    const down = kit.at(row.s - 34).y;
    const dip = Math.min(0.36, Math.max(0, (up + down) * 0.5 - row.y));
    const fall = Math.min(0.24, 0.19 * Math.abs(up - down));
    for (let j = 0; j < cols; j++) {
      const k = 2 * (i * cols + j);
      profile[k] = Math.max(0, (row.rubber - 0.45) / 0.55);
      profile[k + 1] = 1 + dip - fall;
    }
  }
  surface.uvs.push(profile);
  return surface;
}

function pitStripes({ list, track }: MonzaKit) {
  const stripes = pitMarkings(list, track, false);
  for (let k = 1; k < stripes.position.length; k += 3)
    stripes.position[k] = (stripes.position[k] ?? 0) + 0.013;
  return stripes;
}

function mergeLine({ list, track }: MonzaKit, paint: Builder) {
  const pit = track.pitLane as StreetTrack["pitLane"] & {
    rejoin?: number;
    centerline?: { x: number; z: number }[];
  };
  if (!pit.rejoin || !pit.centerline) return;
  const rows = spanRows(
    list,
    track.length,
    pit.wallEnd,
    pit.rejoin - pit.wallEnd,
    2,
  );
  const first = paint.count;
  const step = track.length / track.centerline.length;
  for (const row of rows) {
    const index = Math.floor(pit.rejoin / step) - Math.round(row.s / step);
    const point = pit.centerline.at(-1 - Math.max(0, index));
    if (!point) continue;
    const lateral = (point.x - row.x) * row.lx + (point.z - row.z) * row.lz;
    const offset = lateral + 2.35;
    if (offset < -row.half) continue;
    for (const l of [offset - 0.1, offset + 0.1])
      paint.vertex(place(row, l, 0.018), up, [[row.s / 2, l / 2]]);
  }
  paint.grid((paint.count - first) / 2, 2, first);
}

function controlLine(kit: MonzaKit) {
  const { list, track } = kit;
  const paint = new Builder(1);
  mergeLine(kit, paint);
  const half = kit.at(0).half - 0.14;
  const span = (2 * half) / 32;
  for (let i = 0; i < 32; i++) {
    const s = ((i % 2) - 1) * span;
    rectangle(
      paint,
      list,
      track.length,
      [s, s + span],
      [i * span - half, (i + 1) * span - half],
    );
  }
  return paint.part("finish line", "track road paint");
}

function pitApron(
  kit: MonzaKit,
  pit: NonNullable<DesertVenue["paddock"]>,
  spots: LampSpot[],
) {
  const mesh = new Builder(1);
  const { list, track } = kit;
  const length = wrap(pit.end - pit.from, track.length);
  const rows = spanRows(list, track.length, pit.from - 6, length + 12, 2);
  for (const row of rows) {
    for (const l of [-pit.front - pit.depth - 7, -pit.front + 0.08]) {
      mesh.vertex(place(row, l, 0.004), up, [[row.s / 3, l / 3]]);
    }
  }
  mesh.grid(rows.length, 2, 0);
  for (let d = 0; d < length; d += pit.bay) {
    const st = kit.at(pit.from + d);
    spots.push({
      head: place(st, -pit.front + 1, 7),
      aim: place(st, -track.pitLane.fastLane),
      gain: lampGains.pit,
      reach: 26,
    });
  }
  return mesh.part("paddock floor", "track stand concrete");
}

function crossingAt(venue: MonzaVenue) {
  return venue.bridges?.find((b) => b.kind === "oval-overpass")?.at ?? 3605;
}
function grounds(
  kit: MonzaKit,
  venue: MonzaVenue,
  spots: LampSpot[],
  field: ReturnType<typeof parkField>,
) {
  const { list, track } = kit;
  const oval = crossingAt(venue);
  const paving = pavingParts(venue.roads ?? [], [], 0, spots, null, "damp");
  const lots = lotParts(venue.lots ?? [], 0.07, spots, "damp").map((part) =>
    part.name === "lot surface" ? refined(part, 5) : part,
  );
  const level = list.map((station) => ({ ...station, y: 0 }));
  const service = serviceParts(level, track.length, venue.service ?? [], spots);
  for (const light of spots) {
    for (const p of [light.head, light.aim])
      p[1] = (p[1] ?? 0) + field.height(p[0] ?? 0, p[2] ?? 0);
  }
  return [
    field.terrain,
    field.banks,
    sopraelevata(kit, oval, field.height),
    anello(kit, oval, venue.oval ?? [], field.height),
    ...field.grounded([...paving, ...lots, ...service]),
    ...parkBuildings(venue.buildings, field.height, spots),
  ];
}

function landmarks(kit: MonzaKit, venue: MonzaVenue) {
  scoreboards(kit, venue.screens ?? []);

  const pit = venue.paddock;
  if (pit) {
    const tower = venue.tower ?? { at: pit.end + 6, lateral: pit.front + 4.9 };
    monzaPits(
      kit,
      pit,
      venue.podium?.at ?? 35,
      tower.at,
      Math.abs(tower.lateral),
    );
  }
}
export function monzaParts(
  track: StreetTrack,
  line: LinePath | null,
  venue: MonzaVenue,
) {
  const list = stations(track, line);
  braking(list, track);
  const kit = new MonzaKit(list, track);
  const lights: LampSpot[] = [];
  const field = parkField(list);
  const park = grounds(kit, venue, lights, field);
  const pit = venue.paddock
    ? { ...venue.paddock, sign: pitSign(track), wall: track.pitLane.pitWall }
    : null;
  const stands = venue.stands.map(dressed);
  for (const stand of stands) tifosi(kit, stand);
  landmarks(kit, venue);
  const paving = escapePaving(kit);
  chicanes(kit, paving);
  const structures = venueParts(
    list,
    track,
    { stands, paddock: pit },
    track.pitLane,
    (st, d) => field.height(st.x + st.lx * d, st.z + st.lz * d),
    "damp",
  );
  for (const part of structures)
    if (part.name === "stand banner") part.material = "monza signs";
  const parts: Part[] = [
    racingSurface(kit),
    edgeLines(list, track),
    markings(list, {
      ...track,
      startLine:
        Math.max(...track.grid.map((slot) => slot.distance)) + 2.6 + 2.3,
    }),
    controlLine(kit),
    ...kerbParts(list, track),
    verges(kit, paving),
    runoffPaint(list, track),
    ...pitLaneParts(list, track, laneEdges(list, track)).map((part) =>
      part.name === "pit lane lines" ? clearGore(part, list, track) : part,
    ),
    pitStripes(kit),
    ...(pit ? [pitApron(kit, pit, lights)] : []),
    ...clearUnderDeck(
      kit,
      crossingAt(venue),
      trackside(kit, venue, field.height),
    ),
    ...structures,
    ...angledStands(kit, venue.standLines ?? [], field.height),
    ...tentParts(kit, field.height, venue.marquees, venue.yard),
    ...kit.parts(),
    ...park,
  ];
  for (const part of parts) orientFaces(part);
  return {
    parts: parts.filter((p) => p.index.length > 0),
    crew: pit ? crewSpots(list, track.length, pit) : [],
    cars: pit ? garageCars(pit, track.length) : [],
    lamps: lights,
  };
}
