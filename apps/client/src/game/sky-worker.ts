import {
  picturePixels,
  skyHalves,
  stackedPair,
  type CloudTexels,
  type SkyPicture,
  type SkyTexels,
} from "./sky-pack.ts";

interface Scope {
  onmessage: ((event: MessageEvent<SkyPicture>) => void) | null;
  postMessage(
    message: SkyTexels | CloudTexels | null,
    transfer?: Transferable[],
  ): void;
}

const scope = globalThis as unknown as Scope;

async function texelsOf({
  picture,
  clouds,
}: SkyPicture): Promise<SkyTexels | CloudTexels> {
  const { pixels, width, height: stacked } = await picturePixels(picture);
  const height = stacked / 2;
  return clouds
    ? { data: stackedPair(pixels, width, height), width, height }
    : { data: skyHalves(pixels, width, height), width, height };
}

scope.onmessage = (event) => {
  texelsOf(event.data).then(
    (texels) => {
      scope.postMessage(texels, [texels.data.buffer]);
    },
    () => {
      scope.postMessage(null);
    },
  );
};
