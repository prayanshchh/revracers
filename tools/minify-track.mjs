const marker = '<section name="Track Segments">';
const attribute =
  /<(attnum|attstr) name="([^"]+)"(?: unit="([^"]*)")? val="([^"]*)"\/>/g;
const segment = /^<section name="(s\d+)">(.*?)(<section name=.*)<\/section>$/;
const subsection = /<section name="([^"]+)">(.*?)<\/section>/g;
const sideNames = ["Left", "Right"];
const sideParts = [
  "start width",
  "end width",
  "surface",
  "width",
  "height",
  "style",
  "kerb start",
  "kerb width",
  "kerb inside",
];
const parts = {
  startWidth: ["Side", "start width"],
  endWidth: ["Side", "end width"],
  sideSurface: ["Side", "surface"],
  borderWidth: ["Border", "width"],
  borderHeight: ["Border", "height"],
  borderSurface: ["Border", "surface"],
  borderStyle: ["Border", "style"],
  barrierWidth: ["Barrier", "width"],
  barrierHeight: ["Barrier", "height"],
  barrierSurface: ["Barrier", "surface"],
  barrierStyle: ["Barrier", "style"],
};
const carried = [
  "sideSurface",
  "borderWidth",
  "borderSurface",
  "borderStyle",
  "barrierSurface",
  "barrierStyle",
];
const styles = {
  borderStyle: ["border", ["plan", "curb", "wall"]],
  barrierStyle: [
    "barrier",
    ["fence", "fence1", "fence2", "wall", "no barrier"],
  ],
};
const zero = { value: "0", unit: "m" };

function parseAttributes(text) {
  return [...text.matchAll(attribute)].map(
    ([raw, kind, name, unit, value]) => ({
      raw,
      kind,
      name,
      unit: unit ?? "",
      value,
    }),
  );
}

const same = (attr, previous) =>
  previous !== undefined &&
  attr.value === previous.value &&
  attr.unit === previous.unit;

function readSide(subs, side) {
  const lists = new Map(
    ["Side", "Border", "Barrier"].map((kind) => [
      kind,
      subs.get(`${sideNames[side]} ${kind}`) ?? [],
    ]),
  );
  for (const a of [...lists.values()].flat())
    if (!sideParts.includes(a.name))
      throw new Error(`unexpected attribute ${a.name}`);
  if (lists.get("Side").some((a) => a.name === "width"))
    throw new Error("side width attribute not handled");
  return Object.fromEntries(
    Object.entries(parts).map(([key, [kind, name]]) => [
      key,
      lists.get(kind).find((a) => a.name === name),
    ]),
  );
}

function forcedBy(next) {
  for (const [key, [kind, allowed]] of Object.entries(styles)) {
    const style = next[key]?.value;
    if (style !== undefined && !allowed.includes(style))
      throw new Error(`${kind} style ${style}`);
  }
  const border = next.borderStyle?.value;
  const barrier = next.barrierStyle?.value;
  return {
    borderHeight: border === "plan",
    barrierHeight: barrier === "no barrier",
    barrierWidth: barrier !== "wall",
  };
}

function carry(read, previous) {
  const next = Object.fromEntries(
    carried.map((key) => [key, read[key] ?? previous[key]]),
  );
  const forced = forcedBy(next);
  for (const [key, on] of Object.entries(forced))
    next[key] = on ? zero : (read[key] ?? previous[key]);
  const start = read.startWidth ?? previous.sideEnd;
  next.sideEnd = read.endWidth ?? start;
  const against = {
    ...previous,
    startWidth: previous.sideEnd,
    endWidth: start,
  };
  return { next, forced, against };
}

function redundant(read, { forced, against }) {
  return new Set(
    Object.entries(read)
      .filter(
        ([key, attr]) =>
          attr !== undefined && (forced[key] || same(attr, against[key])),
      )
      .map(([, attr]) => attr),
  );
}

export function minifyTrack(xml) {
  const start = xml.indexOf(marker);
  if (start < 0) throw new Error("track has no Track Segments section");
  const bodyStart = xml.indexOf("\n", start) + 1;
  const state = sideNames.map(() => null);
  const minifySide = (side, subs) => {
    const read = readSide(subs, side);
    const previous = state[side];
    const carriedSide = carry(read, previous ?? {});
    state[side] = carriedSide.next;
    return previous ? redundant(read, carriedSide) : new Set();
  };
  const lines = xml
    .slice(bodyStart)
    .split("\n")
    .map((line) => {
      const match = segment.exec(line);
      if (!match) return line;
      const [, name, main, rest] = match;
      const subs = new Map();
      const order = [];
      for (const [, subName, body] of rest.matchAll(subsection)) {
        subs.set(subName, parseAttributes(body));
        order.push(subName);
      }
      const drop = new Set([...minifySide(0, subs), ...minifySide(1, subs)]);
      const pieces = [`<section name="${name}">${main}`];
      for (const subName of order) {
        const left = subs.get(subName).filter((a) => !drop.has(a));
        if (left.length > 0)
          pieces.push(
            `<section name="${subName}">${left.map((a) => a.raw).join("")}</section>`,
          );
      }
      pieces.push("</section>");
      return pieces.join("");
    });
  return xml.slice(0, bodyStart) + lines.join("\n");
}
