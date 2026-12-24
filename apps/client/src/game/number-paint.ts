type Ink = CanvasRenderingContext2D;

export interface Patch {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Badge {
  at: [number, number];
  tall: number;
  widest: number;
  colour: string;
  rims?: [string, number][];
}

const slant = 0.12;
const capShare = 0.7;

export function mend(
  ctx: Ink,
  { x, y, w, h }: Patch,
  alongX: boolean,
  pad: number,
): number {
  const wide = w + pad * 2;
  const picture = ctx.getImageData(x - pad, y - pad, wide, h + pad * 2);
  const source = picture.data.slice();
  const long = alongX ? w : h;
  const cross = alongX ? h : w;
  const clamp = (at: number) =>
    Math.min(cross + pad - 1, Math.max(-pad, Math.round(at)));
  const index = (along: number, across: number) => {
    const [column, row] = alongX ? [along, across] : [across, along];
    return ((row + pad) * wide + column + pad) * 4;
  };
  const before = (across: number) => index(2 - pad, clamp(across));
  const after = (across: number) => index(long + pad - 3, clamp(across));
  const read = (at: number) => source[at] ?? 0;
  const mismatch = (shift: number) => {
    let sum = Math.abs(shift) * cross * 0.05;
    for (let across = 0; across < cross; across++)
      for (let k = 0; k < 3; k++)
        sum += Math.abs(
          read(before(across) + k) - read(after(across + shift) + k),
        );
    return sum;
  };
  const shifts = Array.from({ length: pad * 2 + 1 }, (_, i) => i - pad);
  const costs = shifts.map(mismatch);
  const shift = shifts[costs.indexOf(Math.min(...costs))] ?? 0;
  let bright = 0;
  for (let along = 0; along < long; along++) {
    const u = (along + pad - 2) / (long + pad * 2 - 5);
    for (let across = 0; across < cross; across++) {
      const at = index(along, across);
      const a = before(across - shift * u);
      const b = after(across + shift * (1 - u));
      for (let k = 0; k < 4; k++)
        picture.data[at + k] = read(a + k) * (1 - u) + read(b + k) * u;
      bright += picture.data[at + 1] ?? 0;
    }
  }
  ctx.putImageData(picture, x - pad, y - pad);
  return bright / (long * cross);
}

export function drawBadge(
  ctx: Ink,
  text: string,
  { at, tall, widest, colour, rims = [] }: Badge,
  stretch = 1,
): void {
  ctx.save();
  ctx.translate(...at);
  ctx.font = `900 ${String(tall / capShare)}px "Saira Variable", "Saira", sans-serif`;
  ctx.textAlign = "center";
  ctx.lineJoin = "round";
  const fit = Math.min(stretch, widest / ctx.measureText(text).width);
  ctx.transform(fit, 0, -slant, 1, 0, tall / 2);
  for (const [rim, width] of rims) {
    ctx.strokeStyle = rim;
    ctx.lineWidth = width;
    ctx.strokeText(text, 0, 0);
  }
  ctx.fillStyle = colour;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}
