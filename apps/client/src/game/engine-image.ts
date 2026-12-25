interface Files {
  readdir(path: string): string[];
  stat(path: string): { mode: number };
  isDir(mode: number): boolean;
  readFile(path: string): Uint8Array;
  writeFile(path: string, data: Uint8Array): void;
  unlink(path: string): void;
}

export interface EngineMemory {
  HEAPF64: Float64Array;
  FS: Files;
}

const writable = "/sd/local";

function filesUnder(fs: Files, directory: string): string[] {
  return fs
    .readdir(directory)
    .filter((name) => name !== "." && name !== "..")
    .map((name) => `${directory}/${name}`)
    .flatMap((path) =>
      fs.isDir(fs.stat(path).mode) ? filesUnder(fs, path) : [path],
    );
}

export class EngineImage {
  private readonly heap: Uint8Array;
  private readonly files: Map<string, Uint8Array>;

  constructor(private readonly module: EngineMemory) {
    const { FS: fs, HEAPF64: heap } = module;
    this.heap = new Uint8Array(heap.buffer).slice();
    this.files = new Map(
      filesUnder(fs, writable).map((path) => [path, fs.readFile(path)]),
    );
  }

  restore(): void {
    const { FS: fs, HEAPF64: heap } = this.module;
    const bytes = new Uint8Array(heap.buffer);
    bytes.set(this.heap);
    bytes.fill(0, this.heap.length);
    for (const path of filesUnder(fs, writable))
      if (!this.files.has(path)) fs.unlink(path);
    for (const [path, data] of this.files) fs.writeFile(path, data);
  }
}
