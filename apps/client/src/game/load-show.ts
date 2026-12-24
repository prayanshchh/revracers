import { downloadTotals, startDownloadPhase } from "./download-phase.ts";
import { FilmPair } from "./film-pair.ts";
import { footageOf, openingFootage } from "./show-media.ts";

const tickMs = 200;
const megabyte = 1_000_000;

export interface Soundtrack {
  readonly blocked: boolean;
  start(): void;
}

export interface LoadCard {
  track: string;
  title: HTMLElement;
  outline: Element;
}

function size(bytes: number): string {
  if (bytes >= 1000 * megabyte)
    return `${(bytes / (1000 * megabyte)).toFixed(2)} GB`;
  return `${(bytes / megabyte).toFixed(1)} MB`;
}

export class LoadShow {
  private armed = false;
  private showing = false;
  private shown = 0;
  private timer = 0;
  private track = "";
  private readonly films = new FilmPair();
  private readonly title: HTMLElement | null;
  private readonly outline: HTMLElement | null;
  private readonly bytes: HTMLElement | null;
  private readonly percent: HTMLElement | null;
  private readonly line: HTMLElement | null;
  private readonly sound: HTMLElement | null;
  private readonly watcher: MutationObserver;
  private soundtrack: Soundtrack | null = null;
  private progress: () => number = () => 0;

  constructor(private readonly root: HTMLElement) {
    const part = (name: string) =>
      root.querySelector<HTMLElement>(`[data-show-${name}]`);
    (part("footage") ?? root).append(this.films.root);
    this.title = part("title");
    this.outline = part("outline");
    this.bytes = part("bytes");
    this.percent = part("percent");
    this.line = part("line");
    this.sound = part("sound");
    this.watcher = new MutationObserver(() => {
      this.sync();
    });
  }

  restart(): void {
    startDownloadPhase();
    this.shown = 0;
    this.paint(0);
    if (this.bytes) this.bytes.textContent = "";
  }

  attach(soundtrack: Soundtrack): void {
    this.soundtrack = soundtrack;
    if (this.showing) soundtrack.start();
  }

  follow(progress: () => number): void {
    this.progress = progress;
  }

  prepare(track: string): void {
    if (this.showing) return;
    this.film(track);
    this.films.first.load();
  }

  circuit(card: LoadCard): void {
    this.film(card.track);
    this.root.classList.add("circuit");
    this.title?.replaceChildren(card.title);
    this.outline?.replaceChildren(card.outline);
    this.paint(this.shown);
    this.arm();
    if (this.showing) this.roll();
  }

  arm(): void {
    if (this.armed) return;
    this.armed = true;
    this.watcher.observe(this.root, { attributeFilter: ["hidden"] });
    this.watcher.observe(document.body, {
      attributeFilter: ["data-drive-status"],
    });
    this.sync();
  }

  private film(track: string): void {
    this.track = track;
    const { first, second } = this.films;
    const circuit = footageOf(track, "reel");
    first.show(circuit.still ? circuit : openingFootage());
    if (circuit.still) second.show(footageOf(track, "hero"));
    else second.clear();
  }

  private roll(): void {
    this.films.first.play();
    this.films.second.load();
  }

  private sync(): void {
    if (this.root.hidden || document.body.dataset["driveStatus"] === "error")
      this.end();
    else this.begin();
  }

  private begin(): void {
    if (this.showing) return;
    this.showing = true;
    this.root.classList.add("showing");
    this.shown = 0;
    this.soundtrack?.start();
    if (!this.track) this.films.first.show(openingFootage());
    this.roll();
    this.tick();
    this.timer = window.setInterval(() => {
      this.tick();
    }, tickMs);
  }

  private end(): void {
    if (!this.showing) return;
    this.tick();
    this.showing = false;
    window.clearInterval(this.timer);
    this.root.classList.remove("showing", "circuit");
    this.films.clear();
    this.track = "";
  }

  private tick(): void {
    const { received, expected, plans } = downloadTotals();
    if (this.sound) this.sound.hidden = this.soundtrack?.blocked !== true;
    this.paint(this.progress());
    if (plans === 0 || expected <= 0 || !this.bytes) return;
    const done = expected - received < 1 ? expected : received;
    this.bytes.textContent = `${size(done)} / ${size(expected)}`;
  }

  private paint(fraction: number): void {
    this.shown = Math.min(1, Math.max(this.shown, fraction));
    const whole = Math.floor(this.shown * 100);
    this.line?.style.setProperty("--lap", String(this.shown));
    this.line?.setAttribute("aria-valuenow", String(whole));
    if (this.percent) this.percent.textContent = `${String(whole)}%`;
  }
}
