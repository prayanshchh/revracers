interface Station {
  x: number;
  z: number;
}

export function centrelineFrame<P extends Station>(track: {
  length: number;
  centerline: P[];
}) {
  const points = track.centerline;
  const step = track.length / points.length;

  function frameAt(s: number) {
    const n = points.length;
    const i = Math.floor(
      (((s % track.length) + track.length) % track.length) / step,
    );
    const a = points[i % n];
    const b = points[(i + 1) % n];
    if (!a || !b) throw new Error("no centreline point");
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    return { point: a, lx: (b.z - a.z) / length, lz: -(b.x - a.x) / length };
  }

  function lateralOf(x: number, z: number): { s: number; lateral: number } {
    let best = { s: 0, lateral: 0, gap: Infinity };
    points.forEach((p, i) => {
      const gap = Math.hypot(x - p.x, z - p.z);
      if (gap >= best.gap) return;
      const { lx, lz } = frameAt(i * step);
      best = { s: i * step, lateral: (x - p.x) * lx + (z - p.z) * lz, gap };
    });
    return best;
  }

  return { step, frameAt, lateralOf };
}
