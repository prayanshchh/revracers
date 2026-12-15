import { readFile } from "node:fs/promises";
import { type Material, NodeIO, VertexLayout } from "@gltf-transform/core";
import { KHRMaterialsEmissiveStrength } from "@gltf-transform/extensions";
import { prune } from "@gltf-transform/functions";
import {
  hillAsphaltMaterial,
  hillConcreteMaterial,
  hillHorizon,
  replacedBaked,
} from "./src/game/hill-materials.ts";

const rewrapped = /^track (wall boards|wall tecpro|paddock banner|pit strip)$/;
const procedural = /^track (terrain|road grass|road kerb)$/;

export async function hillSources() {
  const source = (file: string) =>
    readFile(
      new URL(`../../content/tracks/hill-country/${file}`, import.meta.url),
    );
  const [horizon, grain, asphaltNormal, concrete] = await Promise.all([
    source("source/region-aerial.jpg"),
    source("textures/source/asphalt_track_base_color.jpg"),
    source("textures/source/asphalt_track_normal.jpg"),
    source("textures/source/rough_concrete_base_color.jpg"),
  ]);
  return { horizon, grain, asphaltNormal, concrete };
}

type Sources = Awaited<ReturnType<typeof hillSources>>;

function verify(
  bytes: Uint8Array | null | undefined,
  expected: Buffer,
  name: string,
): void {
  if (!bytes || !expected.equals(bytes))
    throw new Error(
      `Hill Country's ${name} no longer matches its standalone texture`,
    );
}

function stripReplacedMaps(material: Material, sources: Sources): void {
  const name = material.getName();
  if (rewrapped.test(name) || procedural.test(name))
    material
      .setBaseColorTexture(null)
      .setNormalTexture(null)
      .setMetallicRoughnessTexture(null);
  if (hillAsphaltMaterial.test(name)) {
    verify(material.getBaseColorTexture()?.getImage(), sources.grain, name);
    verify(
      material.getNormalTexture()?.getImage(),
      sources.asphaltNormal,
      name,
    );
    material.setBaseColorTexture(null).setNormalTexture(null);
  }
  if (hillConcreteMaterial.test(name)) {
    verify(material.getBaseColorTexture()?.getImage(), sources.concrete, name);
    material.setBaseColorTexture(null).setNormalTexture(null);
  }
  if (name === hillHorizon) {
    verify(material.getBaseColorTexture()?.getImage(), sources.horizon, name);
    material.setBaseColorTexture(null);
  }
}

export async function hillModel(
  bytes: Uint8Array,
  sources: Sources,
): Promise<Uint8Array> {
  const io = new NodeIO()
    .registerExtensions([KHRMaterialsEmissiveStrength])
    .setVertexLayout(VertexLayout.SEPARATE);
  const document = await io.readBinary(bytes);
  const root = document.getRoot();
  for (const node of root.listNodes()) {
    if (replacedBaked.test(node.getName().replaceAll(" ", "_"))) node.dispose();
  }
  for (const material of root.listMaterials())
    stripReplacedMaps(material, sources);
  await document.transform(
    prune({ keepAttributes: true, keepSolidTextures: true }),
  );
  return io.writeBinary(document);
}
