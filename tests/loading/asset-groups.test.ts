import { afterEach, describe, expect, test, vi } from "vitest";
import { groupAssets } from "../../apps/client/asset-groups.ts";

function file(name: string, data: string, path = "") {
  return {
    fileName: "assets/" + name,
    originalFileNames: [path],
    source: Buffer.from(data),
  };
}

const car = file("lod-one.glb", "glTF1234567");
const paint = file("albedo-lod-two.jpg", "rgb");

describe("shared race files", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  test("builds stable ranges without packing the player's full-size car or live upgrades", () => {
    const training = "../../content/tracks/training-ground/textures/";
    const terrain = "../../content/tracks/hill-country/";
    const files = [
      car,
      paint,
      file("car-red.glb", "glTFred"),
      file("asphalt-3.webp", "upgrade", training + "asphalt_base.webp"),
      file("first-ab.webp", "first", training + "asphalt_base_first.webp"),
      file("grass-x.webp", "grass", training + "grass_base.webp"),
      file("cars-x.bin", "cars", terrain + "cars.bin"),
      file("trees-a.bin", "trees", terrain + "trees.bin"),
      file("trees-b.bin", "other", "../../content/tracks/dune-bay/trees.bin"),
    ];
    const groups = groupAssets(files);
    expect(groupAssets(files.toReversed())).toEqual(groups);
    expect(groups.map((group) => group.bytes.toString())).toEqual([
      "glTF1234567rgb",
      "firstgrass",
      "carstrees",
    ]);
    expect(groups[0]?.index.ranges).toEqual({
      "albedo-lod-two.jpg": [11, 14],
      "lod-one.glb": [0, 11],
    });
    expect(
      groupAssets([car, file("albedo-lod-new.jpg", "new")])[0]?.index.file,
    ).not.toBe(groups[0]?.index.file);
  });

  test("missing large file contents leave the standalone URLs in use", () => {
    expect(groupAssets([paint, file("lod-bad.glb", "bad")])).toEqual([]);
    expect(
      groupAssets([
        car,
        file("crew-missing.jpg", "version https://git-lfs.github.com/spec/v1"),
      ]),
    ).toEqual([]);
  });

  async function loader() {
    const index = groupAssets([car, paint])[0]?.index;
    vi.stubGlobal("location", new URL("https://example.org/game/"));
    vi.stubGlobal("document", {
      querySelector: () => ({ textContent: JSON.stringify([index]) }),
    });
    return import("../../apps/client/src/game/packed-files.ts");
  }

  test("a returning driver can rebuild the whole group from the previous release", async () => {
    const { hrefOf, packedFile, savedGroup } = await loader();
    const base = "https://example.org/game/assets/";
    const model = base + "lod-one.glb";
    const colour = base + "albedo-lod-two.jpg";
    const files = new Map([
      [model, "glTF1234567"],
      [colour, "rgb"],
    ]);
    const cached = {
      keys: () =>
        Promise.resolve([...files.keys()].map((name) => new Request(name))),
      match: vi.fn((input: RequestInfo | URL) => {
        const name = input instanceof Request ? input.url : String(input);
        return Promise.resolve(new Response(files.get(name)));
      }),
    };
    const url = hrefOf(packedFile(model));
    expect(savedGroup(model, cached)).toBeNull();
    expect(await (await savedGroup(url, cached))?.text()).toBe(
      "glTF1234567rgb",
    );
    files.set(colour, "bgr");
    expect(await savedGroup(url, cached)).toBeNull();
    files.delete(colour);
    cached.match.mockClear();
    expect(await savedGroup(url, cached)).toBeNull();
    expect(cached.match).not.toHaveBeenCalled();
  });

  test("storage failures leave the normal network download available", async () => {
    const { hrefOf, packedFile, savedGroup } = await loader();
    const url = hrefOf(packedFile("./assets/lod-one.glb"));
    expect(
      await savedGroup(url, {
        keys: () => Promise.reject(new Error("unavailable")),
        match: () => Promise.resolve(undefined),
      }),
    ).toBeNull();
  });

  test("a single download satisfies simultaneous requests at a nested hosted address", async () => {
    const { packedFile, packedMember, hrefOf } = await loader();
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(new Response("glTF1234567rgb"));
    vi.stubGlobal("fetch", fetch);
    const model = packedFile("./assets/lod-one.glb");
    const image = packedFile("./assets/albedo-lod-two.jpg");
    const [body, photo] = await Promise.all([
      packedMember(new URL(model)),
      packedMember(new URL(image)),
    ]);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(hrefOf(model));
    expect(hrefOf(model)).toMatch(
      /^https:\/\/example.org\/game\/assets\/grid-\w+\.bin$/,
    );
    expect(await body?.text()).toBe("glTF1234567");
    expect(await photo?.text()).toBe("rgb");
    expect(photo?.headers.get("content-type")).toBe("image/jpeg");
    expect(packedFile("./assets/car.glb")).toBe("./assets/car.glb");
    expect(packedMember(new URL(hrefOf(image)))).toBeNull();
  });

  test("the first model can be prepared while the paint is still arriving", async () => {
    const { packedFile, packedMember, primeGroup, hrefOf } = await loader();
    const source = new TransformStream<Uint8Array, Uint8Array>();
    const writer = source.writable.getWriter();
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(new Response(source.readable));
    vi.stubGlobal("fetch", fetch);
    const model = new URL(packedFile("./assets/lod-one.glb"));
    const image = new URL(packedFile("./assets/albedo-lod-two.jpg"));
    expect(primeGroup(hrefOf(model.href))).toBe(true);
    expect(primeGroup(hrefOf("./assets/car.glb"))).toBe(false);
    const body = packedMember(model);
    const photo = packedMember(image);
    await writer.write(Buffer.from("glTF"));
    await writer.write(Buffer.from("1234567r"));
    expect(await (await body)?.text()).toBe("glTF1234567");
    await writer.write(Buffer.from("gb"));
    await writer.close();
    expect(await (await photo)?.text()).toBe("rgb");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test("files already received survive a broken connection and only missing files retry", async () => {
    const { packedFile, packedMember } = await loader();
    const source = new TransformStream<Uint8Array, Uint8Array>();
    const writer = source.writable.getWriter();
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response(source.readable))
      .mockResolvedValueOnce(new Response("rgb"));
    vi.stubGlobal("fetch", fetch);
    const model = new URL(packedFile("./assets/lod-one.glb"));
    const body = packedMember(model);
    const photo = packedMember(
      new URL(packedFile("./assets/albedo-lod-two.jpg")),
    );
    await writer.write(Buffer.from("glTF1234567"));
    expect(await (await body)?.text()).toBe("glTF1234567");
    await writer.abort(new Error("offline"));
    expect(await (await photo)?.text()).toBe("rgb");
    expect(await (await packedMember(model))?.text()).toBe("glTF1234567");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenLastCalledWith(
      new URL("https://example.org/game/assets/albedo-lod-two.jpg"),
    );
  });

  test("later consumers reuse the download until scene preparation releases it", async () => {
    const { packedFile, packedMember } = await loader();
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(() =>
        Promise.resolve(new Response("glTF1234567rgb")),
      );
    vi.stubGlobal("fetch", fetch);
    const { dropEarly } = await import("../../apps/client/src/game/early.ts");
    const model = new URL(packedFile("./assets/lod-one.glb"));
    const photo = new URL(packedFile("./assets/albedo-lod-two.jpg"));
    expect(await (await packedMember(model))?.text()).toBe("glTF1234567");
    expect(await (await packedMember(photo))?.text()).toBe("rgb");
    expect(fetch).toHaveBeenCalledTimes(1);
    dropEarly();
    expect(await (await packedMember(photo))?.text()).toBe("rgb");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test("a truncated group falls back to the original file", async () => {
    const { packedFile, packedMember } = await loader();
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response("rgb"))
      .mockResolvedValueOnce(new Response("glTF1234567"));
    vi.stubGlobal("fetch", fetch);
    const body = await packedMember(
      new URL(packedFile("./assets/lod-one.glb")),
    );
    expect(await body?.text()).toBe("glTF1234567");
    expect(fetch).toHaveBeenLastCalledWith(
      new URL("https://example.org/game/assets/lod-one.glb"),
    );
  });
});
