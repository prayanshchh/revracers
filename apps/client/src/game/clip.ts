import type { Footage } from "./show-media.ts";

interface Connection {
  connection?: { saveData?: boolean };
}

function stillsOnly(): boolean {
  return (
    matchMedia("(prefers-reduced-motion: reduce)").matches ||
    (navigator as Connection).connection?.saveData === true
  );
}

export class Clip {
  private readonly video = document.createElement("video");
  private readonly still = document.createElement("img");
  private wanted: Footage | null = null;
  private whole = "";
  private playing = false;

  constructor(
    root: HTMLElement,
    private readonly ended: (() => void) | null = null,
  ) {
    const { video, still } = this;
    still.alt = "";
    still.decoding = "async";
    video.muted = true;
    video.playsInline = true;
    video.loop = ended === null;
    video.preload = "auto";
    video.disableRemotePlayback = true;
    video.setAttribute("aria-hidden", "true");
    video.addEventListener("playing", () => {
      video.classList.add("on");
    });
    video.addEventListener("ended", () => {
      this.ended?.();
    });
    video.addEventListener("error", () => {
      void this.readWhole();
    });
    root.append(still, video);
  }

  show(footage: Footage): void {
    if (this.wanted?.still === footage.still) return;
    this.wanted = footage;
    this.still.src = footage.still;
    this.video.classList.remove("on");
    this.dropWhole();
    this.video.removeAttribute("src");
  }

  load(): void {
    const clip = this.wanted?.clip;
    if (!clip || this.video.hasAttribute("src") || stillsOnly()) return;
    this.video.src = clip;
  }

  play(): void {
    this.playing = true;
    this.load();
    this.start();
  }

  stop(): void {
    this.playing = false;
    this.video.pause();
  }

  get ready(): boolean {
    return this.video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA;
  }

  rewind(): void {
    this.stop();
    this.video.classList.remove("on");
    if (this.ready) this.video.currentTime = 0;
  }

  clear(): void {
    this.stop();
    this.wanted = null;
    this.dropWhole();
    this.video.classList.remove("on");
    this.video.removeAttribute("src");
    this.video.load();
  }

  private start(): void {
    if (!this.video.hasAttribute("src")) return;
    this.video.play().catch(() => undefined);
  }

  private dropWhole(): void {
    if (this.whole) URL.revokeObjectURL(this.whole);
    this.whole = "";
  }

  private async readWhole(): Promise<void> {
    const footage = this.wanted;
    if (!footage?.clip || this.whole || !this.video.hasAttribute("src")) return;
    this.whole = "reading";
    const blob = await fetch(footage.clip).then(
      (response) => (response.ok ? response.blob() : null),
      () => null,
    );
    if (!blob || this.wanted !== footage) return;
    this.whole = URL.createObjectURL(blob);
    this.video.src = this.whole;
    if (this.playing) this.start();
  }
}
