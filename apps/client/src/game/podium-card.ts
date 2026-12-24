import type { WinnerResult } from "./podium-result.ts";
import { teamLogo } from "./team-logos.ts";
import { lapText } from "./tower.ts";

export interface PodiumPlace {
  car: number;
  first: string;
  last: string;
  number: number;
  team: string;
  teamId: string;
  colour: string;
  player: boolean;
}

export type Screen = "veil" | "none" | "winner" | "three";

const widestName = 6;

function node(tag: string, name: string, text = ""): HTMLElement {
  const made = document.createElement(tag);
  if (name) made.className = name;
  if (text) made.textContent = text;
  return made;
}

function facts(result: WinnerResult): [string, string][] {
  const rows: [string, string | null][] = [
    ["Race time", result.time > 0 ? lapText(result.time) : null],
    ["Winning margin", result.margin],
    [
      result.gained === 1 ? "Place gained" : "Places gained",
      result.gained > 0 ? String(result.gained) : null,
    ],
    ["Fastest lap", result.fastest === null ? null : lapText(result.fastest)],
  ];
  return rows.flatMap(([label, value]) => (value ? [[label, value]] : []));
}

function winnerCard(place: PodiumPlace, result: WinnerResult | null) {
  const card = node("section", "win-card");
  card.dataset["podium"] = "winner";
  const name = node("h2", "win-name");
  name.append(node("span", "", place.first), node("b", "", place.last));
  name.style.setProperty(
    "--fit",
    String(Math.min(1, widestName / place.last.length)),
  );
  const team = node("p", "win-team");
  team.append(
    teamLogo(place.teamId, "#fff"),
    node("span", "", place.team),
    node("b", "", String(place.number)),
  );
  const list = node("dl", "win-facts");
  for (const [label, value] of result ? facts(result) : []) {
    const row = node("div", "");
    row.append(node("dt", "", label), node("dd", "", value));
    list.append(row);
  }
  card.append(name, team, list);
  return card;
}

function topThree(places: PodiumPlace[]): HTMLElement {
  const list = node("ol", "win-three");
  list.dataset["podium"] = "three";
  places.forEach((place, k) => {
    const row = node("li", "");
    const name = node("span", "", `${place.first} `);
    name.append(node("strong", "", place.last));
    row.append(
      node("b", "", String(k + 1)),
      name,
      node("small", "", place.team),
    );
    list.append(row);
  });
  return list;
}

export class PodiumCard {
  private readonly content = node("div", "win-content");

  constructor(
    private readonly root: HTMLElement,
    skip: () => void,
  ) {
    const button = node("button", "win-skip") as HTMLButtonElement;
    button.type = "button";
    button.dataset["podium"] = "skip";
    button.append(node("kbd", "", "↵"), "Skip");
    button.addEventListener("click", skip);
    root.replaceChildren(this.content, button);
    root.hidden = true;
  }

  async open(
    places: PodiumPlace[],
    result: WinnerResult | null,
  ): Promise<void> {
    const [winner] = places;
    if (winner)
      this.content.replaceChildren(
        winnerCard(winner, result),
        topThree(places),
      );
    this.show("veil");
    this.root.hidden = false;
    const fades = this.root.getAnimations({ subtree: true });
    await Promise.allSettled(fades.map((fade) => fade.finished));
  }

  show(screen: Screen): void {
    this.root.dataset["show"] = screen;
  }

  hide(hidden: boolean): void {
    this.root.hidden = hidden;
  }

  close(): void {
    this.root.hidden = true;
    this.content.replaceChildren();
  }
}
