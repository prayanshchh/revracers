import { boostMode, ersModes, type EnergyInfo } from "./energy.ts";
import { renderSVG } from "uqr";
import {
  controlChannel,
  delay,
  gathered,
  heardOffers,
  inputChannel,
  listenAddress,
  type PadOffer,
  peerConfig,
  ping,
  postAnswer,
} from "../pad-signal.ts";
import { inputSources } from "./input-sources.ts";
import { padAddress, phoneSite } from "./pad-address.ts";

const staleAfter = 0.6;
const feedbackInterval = 0.1;
const feedbackRefresh = 0.5;
const connectTimeout = 15_000;
const listenRetry = 2000;
const listenRetryMax = 60_000;
const heartbeat = 30_000;
const releaseDelay = 500;
const lostAfter = 3000;
const comeBackWindow = 240_000;
const backTransit = 150;
const roomKey = "revracers.padRoom";
const phoneAtKey = "revracers.padPhoneAt";
const roomPattern = /^[A-Za-z0-9_-]{22}$/;
const inputBytes = 36;
const packetFloats = 11;
const siteRetry = 1500;
const siteTries = 120;
const openingNote = "Opening a secure link for your phone…";

export interface PadInput {
  steer: number;
  throttle: number;
  brake: number;
}

export interface PadCommands {
  boost: number;
  ers: number;
  page: number;
  wing: number;
  tyre: number;
}

interface Phone {
  pc: RTCPeerConnection;
  control: RTCDataChannel | null;
}

const idle: PadInput = { steer: 0, throttle: 0, brake: 0 };
const commandNames = ["boost", "ers", "page", "wing", "tyre"] as const;

function newRoom(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

function lastPhoneAt(): number {
  const at = Number(sessionStorage.getItem(phoneAtKey));
  return Number.isFinite(at) ? at : 0;
}

function padRoom(): string {
  const saved = sessionStorage.getItem(roomKey);
  if (saved && roomPattern.test(saved)) return saved;
  const room = newRoom();
  sessionStorage.setItem(roomKey, room);
  return room;
}

export class PadLink {
  private readonly room = padRoom();
  private phone: Phone | null = null;
  private input: PadInput = idle;
  private steering: number | null = null;
  private centered: number | null = null;
  private readonly totals: PadCommands = {
    boost: 0,
    ers: 0,
    page: 0,
    wing: 0,
    tyre: 0,
  };
  private counters: number[] | null = null;
  private sequence = -1;
  private receivedAt = -Infinity;
  private sentAt = -Infinity;
  private sampledAt = -Infinity;
  private lastFeedback = "";
  private seen = 0;
  private linked = false;
  private listening: AbortController | null = null;
  private comeBackTimer = 0;

  constructor(private readonly panel: HTMLElement) {
    void this.showCode();
    window.addEventListener("pagehide", () => {
      if (!this.phone) return;
      this.rememberPhone();
      this.phone.pc.close();
    });
    this.updateListening();
  }

  toggle(): void {
    this.panel.hidden = !this.panel.hidden;
    this.updateListening();
  }

  close(): void {
    this.panel.hidden = true;
    this.updateListening();
  }

  async comingBack(): Promise<void> {
    const control = this.phone?.control;
    if (control?.readyState !== "open") return;
    this.rememberPhone();
    control.send(JSON.stringify({ back: true }));
    await delay(backTransit);
  }

  get connected(): boolean {
    return this.linked;
  }

  get sensitivity(): number | null {
    return this.phone ? this.steering : null;
  }

  get centers(): number | null {
    return this.phone ? this.centered : null;
  }

  get panelOpen(): boolean {
    return !this.panel.hidden;
  }

  current(now: number): PadInput | null {
    const live = this.phone && inputSources.active === "phone";
    return live && now - this.receivedAt < staleAfter ? this.input : null;
  }

  forgetPresses(): void {
    Object.assign(this.totals, { boost: 0, ers: 0, page: 0, wing: 0, tyre: 0 });
  }

  pressed(): PadCommands {
    return { ...this.totals };
  }

  feedback(
    now: number,
    speed: number,
    gear: number,
    rumble: number,
    energy: EnergyInfo,
  ): void {
    const control = this.phone?.control;
    if (
      now - this.sampledAt < feedbackInterval ||
      control?.readyState !== "open"
    )
      return;
    this.sampledAt = now;
    const next = JSON.stringify({
      speed: Math.round(speed),
      gear,
      rumble,
      battery: Math.round((energy.battery / energy.capacity) * 100) / 100,
      mode: ersModes[energy.mode]?.label ?? "",
      boost: energy.mode === boostMode,
    });
    if (
      !rumble &&
      next === this.lastFeedback &&
      now - this.sentAt < feedbackRefresh
    )
      return;
    this.sentAt = now;
    this.lastFeedback = next;
    control.send(next);
  }

  private rememberPhone(): void {
    sessionStorage.setItem(phoneAtKey, String(Date.now()));
  }

  private updateListening(): void {
    window.clearTimeout(this.comeBackTimer);
    const comeBackLeft = lastPhoneAt() + comeBackWindow - Date.now();
    const awaitingPhone = !this.phone && comeBackLeft > 0;
    if (awaitingPhone)
      this.comeBackTimer = window.setTimeout(() => {
        this.updateListening();
      }, comeBackLeft);
    const wanted = !this.panel.hidden || awaitingPhone;
    if (wanted && !this.listening) {
      this.listening = new AbortController();
      void this.listen(this.listening.signal);
    } else if (!wanted && this.listening) {
      this.listening.abort();
      this.listening = null;
    }
  }

  private async listen(signal: AbortSignal): Promise<void> {
    let retry = listenRetry;
    for (;;) {
      const opened = await this.hear(signal);
      if (signal.aborted) return;
      if (opened) retry = listenRetry;
      await delay(retry);
      if (!opened) retry = Math.min(retry * 2, listenRetryMax);
    }
  }

  private hear(signal: AbortSignal): Promise<boolean> {
    if (signal.aborted) return Promise.resolve(false);
    return new Promise((resolve) => {
      const socket = new WebSocket(listenAddress(this.room));
      let opened = false;
      let answered = true;
      const beat = window.setInterval(() => {
        if (!answered) socket.close();
        else if (socket.readyState === WebSocket.OPEN) socket.send(ping);
        answered = false;
      }, heartbeat);
      const stop = () => {
        socket.close();
      };
      signal.addEventListener("abort", stop);
      socket.addEventListener("open", () => {
        opened = true;
      });
      socket.addEventListener("message", (event) => {
        answered = true;
        this.offered(heardOffers(event.data));
      });
      socket.addEventListener("close", () => {
        window.clearInterval(beat);
        signal.removeEventListener("abort", stop);
        resolve(opened);
      });
    });
  }

  private offered(offers: PadOffer[]): void {
    for (const offer of offers) {
      if (offer.seq <= this.seen) continue;
      this.seen = offer.seq;
      void this.accept(offer).catch(() => undefined);
    }
  }

  private async accept(offer: PadOffer): Promise<void> {
    const pc = new RTCPeerConnection(peerConfig);
    const phone: Phone = { pc, control: null };
    pc.addEventListener("datachannel", (event) => {
      this.attach(phone, event.channel);
    });
    let lostTimer = 0;
    pc.addEventListener("connectionstatechange", () => {
      window.clearTimeout(lostTimer);
      if (pc.connectionState === "failed") this.drop(phone);
      else if (pc.connectionState === "disconnected")
        lostTimer = window.setTimeout(() => {
          this.drop(phone);
        }, lostAfter);
    });
    window.setTimeout(() => {
      if (this.phone !== phone && pc.connectionState !== "connected")
        pc.close();
    }, connectTimeout);
    await pc.setRemoteDescription({ type: "offer", sdp: offer.sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    if (!(await postAnswer(this.room, offer.id, await gathered(pc))))
      pc.close();
  }

  private attach(phone: Phone, channel: RTCDataChannel): void {
    channel.binaryType = "arraybuffer";
    channel.addEventListener("close", () => {
      this.drop(phone);
    });
    if (channel.label === controlChannel) {
      phone.control = channel;
      return;
    }
    if (channel.label !== inputChannel) return;
    channel.addEventListener("message", (event) => {
      if (this.phone === phone) this.receive(event.data);
    });
    channel.addEventListener("open", () => {
      this.activate(phone);
    });
    if (channel.readyState === "open") this.activate(phone);
  }

  private activate(phone: Phone): void {
    if (this.phone === phone) return;
    const old = this.phone;
    this.phone = phone;
    this.input = idle;
    this.steering = null;
    this.centered = null;
    this.counters = null;
    this.sequence = -1;
    this.sampledAt = -Infinity;
    this.sentAt = -Infinity;
    this.receivedAt = -Infinity;
    this.setConnected(true);
    if (old) this.replace(old);
  }

  private replace(phone: Phone): void {
    if (phone.control?.readyState === "open")
      phone.control.send(JSON.stringify({ replaced: true }));
    window.setTimeout(() => {
      phone.pc.close();
    }, releaseDelay);
  }

  private drop(phone: Phone): void {
    if (this.phone === phone) {
      this.rememberPhone();
      this.phone = null;
      this.input = idle;
      this.steering = null;
      this.centered = null;
      this.receivedAt = -Infinity;
      this.setConnected(false);
    }
    phone.pc.close();
  }

  private receive(data: unknown): void {
    if (!(data instanceof ArrayBuffer) || data.byteLength < inputBytes) return;
    const floats = Math.min(packetFloats, Math.floor(data.byteLength / 4));
    const values = new Float32Array(data, 0, floats);
    const value = (i: number) => values[i] ?? 0;
    if (value(8) <= this.sequence) return;
    this.sequence = value(8);
    this.input = { steer: value(0), throttle: value(1), brake: value(2) };
    this.steering = values[9] ?? null;
    this.centered = values[10] ?? null;
    this.count(values);
    this.receivedAt = performance.now() / 1000;
  }

  private count(values: Float32Array): void {
    const last = this.counters;
    if (!last) {
      this.counters = Array.from(values.subarray(3, 8));
      return;
    }
    const heard = inputSources.active === "phone";
    commandNames.forEach((name, i) => {
      const next = values[i + 3] ?? 0;
      const pressed = next - (last[i] ?? 0);
      if (pressed > 0) {
        if (heard) this.totals[name] += pressed;
        last[i] = next;
      }
    });
  }

  private setConnected(on: boolean): void {
    this.linked = on;
    inputSources.set("phone", on);
    document.body.toggleAttribute("data-phone", on);
    if (on) this.panel.hidden = true;
    this.updateListening();
  }

  private async showCode(): Promise<void> {
    for (let attempt = 0; attempt < siteTries; attempt++) {
      const site = await phoneSite();
      const url = padAddress(location.origin, site, this.room);
      if (url) {
        this.paintCode(url, url);
        return;
      }
      this.paintCode(null, site?.problem ?? openingNote);
      if (site?.problem) return;
      await delay(siteRetry);
    }
  }

  private paintCode(url: string | null, caption: string): void {
    const qr = this.panel.querySelector<HTMLElement>("[data-pad=pad-qr]");
    const text = this.panel.querySelector<HTMLElement>("[data-pad=pad-url]");
    const code = this.panel.querySelector<HTMLElement>("[data-pad=pad-code]");
    code?.classList.toggle("waiting", !url);
    if (qr) qr.innerHTML = url ? renderSVG(url, { border: 2 }) : "";
    if (text) text.textContent = caption;
  }
}
