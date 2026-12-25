export const pieceSize = 2 * 1024 * 1024;
const smallestSplit = 3 * 1024 * 1024;
const splittable = /\.(?:glb|hdr|bin|webp|jpg|png|pack|pave|ogg)$/;
const piece = /\.\d+\.(?:bin|part)(?:\.br)?$/;

export function splitFile(file: string, size: number): boolean {
  return size >= smallestSplit && splittable.test(file);
}

export function pieceName(
  file: string,
  start: number,
  packed: boolean,
): string {
  return `${file}.${String(start)}.${packed ? "bin" : "part"}`;
}

export function isPiece(file: string): boolean {
  return piece.test(file);
}
