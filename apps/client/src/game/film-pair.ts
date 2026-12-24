import { Clip } from "./clip.ts";
import { el } from "./dom.ts";

export class FilmPair {
  readonly root: HTMLElement;
  readonly first: Clip;
  readonly second: Clip;

  constructor(className = "") {
    this.root = el("div", className);
    const under = el("div");
    const over = el("div", "film-over");
    this.root.append(under, over);
    this.first = new Clip(under, () => {
      if (this.second.ready) this.second.play();
      else this.first.play();
    });
    this.second = new Clip(over, () => {
      this.first.rewind();
      this.first.play();
      this.second.rewind();
    });
  }

  clear(): void {
    this.first.clear();
    this.second.clear();
  }
}
