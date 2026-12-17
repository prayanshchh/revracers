import generator from "../../wasm/pavement.wasm?url&inline";
import { restoreStone, stoneLayer, tileSide } from "./pavement-pack.ts";

const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<Blob>) => void;
  postMessage(image: ImageBitmap | null, transfer?: Transferable[]): void;
};

const aggregate = fetch(generator)
  .then((response) => response.arrayBuffer())
  .then(stoneLayer);

aggregate.catch(() => undefined);

async function restore(blob: Blob): Promise<ImageBitmap> {
  const [image, stone] = await Promise.all([
    createImageBitmap(blob, {
      colorSpaceConversion: "none",
      premultiplyAlpha: "none",
    }),
    aggregate,
  ]);
  if (image.width !== tileSide || image.height !== tileSide)
    throw new Error("wrong pavement tile dimensions");
  const canvas = new OffscreenCanvas(tileSide, tileSide);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("cannot decode pavement");
  context.drawImage(image, 0, 0);
  image.close();
  const data = context.getImageData(0, 0, tileSide, tileSide);
  restoreStone(data.data, stone);
  return createImageBitmap(data, { premultiplyAlpha: "none" });
}

scope.onmessage = (event) => {
  restore(event.data).then(
    (image) => {
      scope.postMessage(image, [image]);
    },
    () => {
      scope.postMessage(null);
    },
  );
};
