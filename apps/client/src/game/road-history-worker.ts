import {
  type RoadLook,
  type RoadRoute,
  type RoadSheet,
  roadSheet,
  type SheetSize,
} from "./road-history.ts";

export interface RoadOrder {
  route: RoadRoute;
  look: RoadLook;
  size: SheetSize;
}

interface Scope {
  onmessage: ((event: MessageEvent<RoadOrder>) => void) | null;
  postMessage(message: RoadSheet, transfer: Transferable[]): void;
}

const scope = globalThis as unknown as Scope;

scope.onmessage = ({ data: { route, look, size } }) => {
  const sheet = roadSheet(route, look, size);
  scope.postMessage(sheet, [sheet.data.buffer]);
};
