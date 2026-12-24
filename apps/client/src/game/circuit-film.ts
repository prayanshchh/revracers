import { el } from "./dom.ts";
import { FilmPair } from "./film-pair.ts";
import { footageOf, thumbOf } from "./show-media.ts";

const settles = 220;
const reelWaits = 1500;

export class CircuitFilm {
  readonly root = el("div", "cp-film");
  private take: FilmPair | null = null;
  private timer = 0;

  show(track: string): void {
    this.drop();
    const take = new FilmPair("cp-take");
    take.root.style.backgroundImage = `url("${thumbOf(track)}")`;
    this.take = take;
    this.root.append(take.root);
    take.first.show(footageOf(track, "hero"));
    this.timer = window.setTimeout(() => {
      if (!this.root.isConnected) return;
      take.first.play();
      this.timer = window.setTimeout(() => {
        const reel = footageOf(track, "reel");
        if (!this.root.isConnected || !reel.clip) return;
        take.second.show(reel);
        take.second.load();
      }, reelWaits);
    }, settles);
  }

  private drop(): void {
    window.clearTimeout(this.timer);
    const old = this.take;
    if (!old) return;
    old.clear();
    old.root.remove();
  }
}
