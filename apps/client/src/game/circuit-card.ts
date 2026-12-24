import { buildUpVenue } from "./buildup-venues.ts";
import { CircuitFilm } from "./circuit-film.ts";
import { lapDistance, outlineSvg } from "./circuit-outline.ts";
import { button, el } from "./dom.ts";
import { clockText, timeOf, weatherSvg } from "./event-art.ts";
import { flagImage } from "./flags.ts";
import { lapTime } from "./hud.ts";
import { type Track, trackName } from "./settings.ts";
import { cardBox } from "./world-map.ts";

function raceTag(track: Track): HTMLElement {
  const night = timeOf(track.hour) === "night";
  const tag = el("span", `ev-tag ${night ? "night" : "day"}`);
  tag.innerHTML = weatherSvg("clear", night);
  tag.append(night ? "Night Race" : "Day Race");
  return tag;
}

function fact(label: string, value: string): HTMLElement {
  const item = el("div");
  item.append(el("dt", "", label), el("dd", "", value));
  return item;
}

function boardButton(open: () => void): HTMLButtonElement {
  const node = button("cp-board", "", open);
  node.append(el("i", "btn-glyph", "L"), "Leaderboard");
  node.addEventListener("click", (event) => {
    event.stopPropagation();
  });
  return node;
}

export class CircuitCard {
  readonly root = el("article", "cp-card");
  private readonly film = new CircuitFilm();
  private readonly words = el("div", "cp-words");
  private readonly map = el("div", "cp-map");
  private readonly facts = el("dl", "cp-facts");
  private track: Track | null = null;

  constructor(
    private readonly bests: ReadonlyMap<string, number>,
    confirm: () => void,
    leaderboard: () => void,
  ) {
    this.root.addEventListener("click", confirm);
    this.root.style.cssText = `left: ${String(cardBox.x)}px; top: ${String(cardBox.y)}px; width: ${String(cardBox.w)}px; height: ${String(cardBox.h)}px`;
    this.root.append(
      this.film.root,
      this.map,
      this.words,
      this.facts,
      boardButton(leaderboard),
    );
  }

  show(track: Track): void {
    if (track === this.track) return;
    this.track = track;
    this.root.dataset["track"] = track.id;
    this.film.show(track.id);
    const venue = buildUpVenue(track.id);
    const place = el("div", "ev-place");
    place.append(
      flagImage(venue.country),
      el("b", "", venue.event),
      raceTag(track),
    );
    const text = el("div");
    text.append(place, el("h2", "", trackName(track)));
    this.words.replaceChildren(text);
    this.map.replaceChildren(outlineSvg(track.id, "ev-outline"));
    this.fill();
  }

  fill(): void {
    const { track } = this;
    if (!track) return;
    const best = this.bests.get(track.id);
    this.facts.replaceChildren(
      fact("Circuit Length", lapDistance(track.id)),
      fact("Turns", String(buildUpVenue(track.id).turns)),
      fact("Difficulty", track.difficulty),
      fact("Race Start", `${clockText(track.hour)} local`),
      fact(
        "Your Best Lap",
        best === undefined ? "No lap yet" : lapTime(best / 1000),
      ),
    );
  }
}
