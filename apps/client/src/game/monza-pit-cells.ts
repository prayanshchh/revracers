export type ArtCell = [number, number, number, number];

export const sheet = {
  size: 2048,
  half: 1024,
  banner: 112,
  fascia: 44,
  board: 96,
  screen: [512, 256] as const,
};
const { size, half, banner, fascia, board } = sheet;
const [screenWide, screenHigh] = sheet.screen;
export const screenKinds = 8;

export const bannerCell = (team: number): ArtCell => [
  0,
  team * (banner + fascia),
  half,
  banner,
];
export const fasciaCell = (team: number): ArtCell => [
  0,
  team * (banner + fascia) + banner,
  half,
  fascia,
];
export const boardCell = (kind: number): ArtCell => [
  half,
  half + kind * board,
  half,
  board,
];
export const screenCell = (kind: number): ArtCell => [
  half + (kind % 2) * screenWide,
  Math.floor(kind / 2) * screenHigh,
  screenWide,
  screenHigh,
];

export function cellCorners([x, y, w, h]: ArtCell, inset = 1.5): number[][] {
  const [u0, u1] = [(x + inset) / size, (x + w - inset) / size];
  const [low, high] = [(y + h - inset) / size, (y + inset) / size];
  return [
    [u0, low],
    [u1, low],
    [u1, high],
    [u0, high],
  ];
}
