import mapUrl from "../../../../content/scenery/world-map.webp?url";
import { buildUpVenue } from "./buildup-venues.ts";
import { CircuitCard } from "./circuit-card.ts";
import { outlineSvg } from "./circuit-outline.ts";
import { button, el } from "./dom.ts";
import { thumbOf } from "./show-media.ts";
import { type Track, trackName, tracks } from "./settings.ts";
import { layLabels, type MapLabel, smallest } from "./map-labels.ts";
import { linkTo } from "./map-link.ts";
import {
  apart,
  type Heading,
  mapSize,
  nextTo,
  type Spot,
  spotOf,
} from "./world-map.ts";

interface PickerPlace {
  track: Track;
  name: string;
  coordinates: readonly [number, number];
}

interface PickerActions {
  bests: ReadonlyMap<string, number>;
  chosen: (track: Track) => void;
  confirm: () => void;
  leaderboard: () => void;
}

const hoverWaits = 80;
const wakeDistance = 24;
const sweep = 420;

const places: readonly PickerPlace[] = tracks.map((track) => ({
  track,
  name: trackName(track),
  coordinates: buildUpVenue(track.id).coordinates,
}));

const ready: HTMLImageElement[] = [];

function fetchImage(url: string): void {
  const image = new Image();
  image.fetchPriority = "high";
  image.src = url;
  image.decode().catch(() => undefined);
  ready.push(image);
}

export function warmWorldMap(): void {
  if (ready.length > 0) return;
  fetchImage(mapUrl);
  for (const track of tracks) fetchImage(thumbOf(track.id));
}

function lines(className: string): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", className);
  svg.setAttribute("viewBox", `0 0 ${String(mapSize.w)} ${String(mapSize.h)}`);
  svg.setAttribute("aria-hidden", "true");
  return svg;
}

function pathOf(spots: readonly Spot[]): string {
  return `M${spots.map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}`;
}

export class CircuitPicker {
  readonly root = el("div", "cp");
  private readonly card: CircuitCard;
  private readonly spots = new Map<string, HTMLButtonElement>();
  private readonly wires = lines("cp-wires");
  private readonly link = lines("cp-link");
  private readonly dots: (Spot & { id: string })[];
  private readonly labels = el("div", "cp-spots");
  private laid: MapLabel[] = [];
  private at: string;
  private over: string | null = null;
  private entered: { x: number; y: number } | null = null;
  private awake = false;
  private hover = 0;

  constructor(
    start: string,
    private readonly actions: PickerActions,
  ) {
    warmWorldMap();
    this.dots = places.map(({ track, coordinates }) => ({
      id: track.id,
      ...spotOf(coordinates),
    }));
    this.at = start;
    this.card = new CircuitCard(
      actions.bests,
      actions.confirm,
      actions.leaderboard,
    );
    const map = el("img", "cp-map-picture");
    map.src = mapUrl;
    map.alt = "";
    const appear = () => {
      map.classList.add("in");
    };
    map.decode().then(appear, appear);
    this.labels.append(...places.map((place) => this.spot(place)));
    this.root.append(map, this.link, this.wires, this.labels, this.card.root);
    for (const kind of ["pointermove", "pointerover"] as const)
      this.root.addEventListener(kind, (event) => {
        this.pointed(event);
      });
    this.labels.addEventListener("click", (event) => {
      this.picked(event);
    });
  }

  place(): void {
    this.labels.style.setProperty("--h", `${String(smallest)}px`);
    this.laid = layLabels(
      this.dots.map((dot) => ({
        ...dot,
        width: this.spots.get(dot.id)?.offsetWidth ?? 0,
      })),
    );
    const height = this.laid[0]?.box.h ?? smallest;
    this.labels.style.setProperty("--h", `${String(height)}px`);
    this.wires.innerHTML = this.laid
      .map((label) => {
        const { box, from } = label;
        const wait = `${((from.x / mapSize.w) * sweep).toFixed(0)}ms`;
        this.spots
          .get(label.id)
          ?.setAttribute(
            "style",
            `left: ${box.x.toFixed(1)}px; top: ${box.y.toFixed(1)}px; width: ${box.w.toFixed(1)}px; --x: ${(from.x - box.x).toFixed(1)}px; --y: ${(from.y - box.y).toFixed(1)}px; --wait: ${wait}`,
          );
        return `<path data-wire="${label.id}" style="--wait: ${wait}" d="${pathOf([from, label.to])}"/>`;
      })
      .join("");
    this.paint();
  }

  move(heading: Heading): void {
    const next = nextTo(this.at, heading, this.dots);
    if (next) this.choose(next);
  }

  next(): void {
    const at = this.dots.findIndex(({ id }) => id === this.at);
    const dot = this.dots[(at + 1) % this.dots.length];
    if (dot) this.choose(dot.id);
  }

  refresh(): void {
    this.card.fill();
  }

  private spot({ track, name }: PickerPlace): HTMLButtonElement {
    const node = button("cp-spot", "", () => undefined);
    node.dataset["track"] = track.id;
    const shape = el("span", "cp-shape");
    shape.append(outlineSvg(track.id, "ev-outline"));
    node.append(el("i", "cp-dot"), shape, el("b", "", name));
    this.spots.set(track.id, node);
    return node;
  }

  private moved({ clientX, clientY }: PointerEvent): boolean {
    this.entered ??= { x: clientX, y: clientY };
    const { x, y } = this.entered;
    this.awake ||= Math.hypot(clientX - x, clientY - y) > wakeDistance;
    return this.awake;
  }

  private under(event: MouseEvent): string | null {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.classList.contains("cp-dot"))
      return this.nearest({ x: event.clientX, y: event.clientY });
    return target?.closest<HTMLElement>(".cp-spot")?.dataset["track"] ?? null;
  }

  private nearest(at: Spot): string | null {
    let nearest: string | null = null;
    let shortest = Infinity;
    for (const [id, spot] of this.spots) {
      const box = spot.querySelector(".cp-dot")?.getBoundingClientRect();
      if (!box) continue;
      const far = apart(at, {
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
      });
      if (far >= shortest) continue;
      nearest = id;
      shortest = far;
    }
    return nearest;
  }

  private picked(event: MouseEvent): void {
    const id = this.under(event);
    if (!id) return;
    const known = this.at === id;
    const touched =
      event instanceof PointerEvent && event.pointerType === "touch";
    this.choose(id);
    if (known || !touched) this.actions.confirm();
  }

  private pointed(event: PointerEvent): void {
    if (event.pointerType === "touch" || !this.moved(event)) return;
    const over = this.under(event);
    if (over === this.over) return;
    this.over = over;
    window.clearTimeout(this.hover);
    if (!over) return;
    this.hover = window.setTimeout(() => {
      if (this.root.isConnected) this.choose(over);
    }, hoverWaits);
  }

  private choose(id: string): void {
    const place = places.find(({ track }) => track.id === id);
    if (!place || id === this.at) return;
    this.at = id;
    this.paint();
    this.actions.chosen(place.track);
  }

  private paint(): void {
    for (const [id, spot] of this.spots) {
      spot.classList.toggle("active", id === this.at);
      spot.setAttribute("aria-current", String(id === this.at));
    }
    for (const wire of Array.from(this.wires.children))
      wire.classList.toggle(
        "active",
        wire.getAttribute("data-wire") === this.at,
      );
    const link = linkTo(this.at, this.laid);
    this.link.innerHTML = `<path pathLength="1" d="${pathOf(link)}"/>`;
    const place = places.find(({ track }) => track.id === this.at);
    if (place) this.card.show(place.track);
  }
}
