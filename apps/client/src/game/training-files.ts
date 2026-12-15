import { packedFile } from "./packed-files.ts";
import pavement from "../../../../content/tracks/pavement.png?url";
import trackBase from "../../../../content/tracks/hill-country/textures/source/asphalt_track_base_color.jpg?url";
import trackNormal from "../../../../content/tracks/hill-country/textures/source/asphalt_track_normal.jpg?url";
import asphaltBaseUrl from "../../../../content/tracks/training-ground/textures/asphalt_base.webp?url";
import asphaltBaseFirstUrl from "../../../../content/tracks/training-ground/textures/asphalt_base_first.webp?url";
import asphaltNormalUrl from "../../../../content/tracks/training-ground/textures/asphalt_normal.webp?url";
import asphaltNormalFirstUrl from "../../../../content/tracks/training-ground/textures/asphalt_normal_first.webp?url";
import asphaltRoughnessUrl from "../../../../content/tracks/training-ground/textures/asphalt_roughness.webp?url";
import streaksUrl from "../../../../content/tracks/training-ground/textures/asphalt_streaks.webp?url";
import concreteBaseUrl from "../../../../content/tracks/training-ground/textures/concrete_base.webp?url";
import concreteNormalUrl from "../../../../content/tracks/training-ground/textures/concrete_normal.webp?url";
import grassBaseUrl from "../../../../content/tracks/training-ground/textures/grass_base.webp?url";
import grassNormalUrl from "../../../../content/tracks/training-ground/textures/grass_normal.webp?url";
import paintNormalUrl from "../../../../content/tracks/training-ground/textures/paint_normal.webp?url";
import paintRoughnessUrl from "../../../../content/tracks/training-ground/textures/paint_roughness.webp?url";
import paintWhiteUrl from "../../../../content/tracks/training-ground/textures/paint_white.webp?url";
import tecproUrl from "../../../../content/tracks/training-ground/textures/tecpro_base.webp?url";
import terrainUrl from "../../../../content/tracks/training-ground/textures/terrain.webp?url";

export const trainingMaps = {
  asphaltBase: packedFile(asphaltBaseFirstUrl),
  asphaltNormal: packedFile(asphaltNormalFirstUrl),
  asphaltRoughness: packedFile(asphaltRoughnessUrl),
  streaks: packedFile(streaksUrl),
  pavement,
  concreteBase: packedFile(concreteBaseUrl),
  concreteNormal: packedFile(concreteNormalUrl),
  grassBase: packedFile(grassBaseUrl),
  grassNormal: packedFile(grassNormalUrl),
  paintNormal: packedFile(paintNormalUrl),
  paintRoughness: packedFile(paintRoughnessUrl),
  paintWhite: packedFile(paintWhiteUrl),
  tecpro: packedFile(tecproUrl),
  terrain: packedFile(terrainUrl),
};

export const trainingUpgrades = {
  asphaltBase: asphaltBaseUrl,
  asphaltNormal: asphaltNormalUrl,
};

export const trainingTextures = Object.values(trainingMaps);

export const streetUpgrades = {
  asphaltBase: trackBase,
  asphaltNormal: trackNormal,
};
