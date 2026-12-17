import { describe, expect, test } from "vitest";
import { runState } from "../../apps/api/src/race-replay.ts";
import {
  relayVoice,
  type VoiceCommand,
  voiceCommand,
  type VoiceMessage,
} from "../../apps/api/src/voice-relay.ts";
import {
  type VoiceLink,
  VoiceMesh,
} from "../../apps/client/src/game/voice-mesh.ts";
import { TestRace } from "../support/test-race.ts";

class Wire {
  offers = new Map<string, FakeLink>();
  answers = new Map<string, { offerer: FakeLink; answerer: FakeLink }>();
  made = 0;
}

class FakeLink implements VoiceLink {
  connected = false;
  closed = false;
  offers = 0;
  private partner: FakeLink | null = null;

  constructor(
    readonly peer: string,
    private readonly wire: Wire,
  ) {}

  offer(): Promise<string> {
    this.offers += 1;
    this.wire.made += 1;
    const sdp = `offer-${String(this.wire.made)}`;
    this.wire.offers.set(sdp, this);
    return Promise.resolve(sdp);
  }

  answer(sdp: string): Promise<string> {
    const offerer = this.wire.offers.get(sdp);
    if (!offerer) return Promise.reject(new Error("unknown offer"));
    const answer = `answer-${sdp}`;
    this.wire.answers.set(answer, { offerer, answerer: this });
    return Promise.resolve(answer);
  }

  accept(sdp: string): Promise<void> {
    const pair = this.wire.answers.get(sdp);
    if (pair?.offerer !== this || this.closed || pair.answerer.closed)
      return Promise.resolve();
    this.connected = pair.answerer.connected = true;
    this.partner = pair.answerer;
    pair.answerer.partner = this;
    return Promise.resolve();
  }

  close(): void {
    this.closed = true;
    this.connected = false;
    if (this.partner) this.partner.connected = false;
  }
}

class Net {
  readonly wire = new Wire();
  readonly drivers = new Map<string, Driver>();
  readonly queue: { from: string; command: VoiceCommand }[] = [];
  clock = 0;
  pages = 0;
  dropOffers = 0;

  join(id: string, roster: string[]): Driver {
    this.pages += 1;
    const driver = new Driver(id, `page-${id}-${String(this.pages)}`, this);
    this.drivers.set(id, driver);
    driver.mesh.attach(id, (command) => {
      this.queue.push({ from: id, command });
      return true;
    });
    driver.mesh.roster(roster);
    driver.mesh.greet();
    return driver;
  }

  async settle(): Promise<void> {
    for (let k = 0; k < 400; k++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      const next = this.queue.shift();
      if (!next) continue;
      const parsed = voiceCommand(
        JSON.parse(JSON.stringify(next.command)) as Record<string, unknown>,
      );
      expect(parsed).not.toBeNull();
      if (!parsed) continue;
      if (parsed.signal.kind === "offer" && this.dropOffers > 0) {
        this.dropOffers -= 1;
        continue;
      }
      relayVoice(
        [...this.drivers.values()].map((driver) => ({
          driverId: driver.id,
          send: (text: string) => {
            driver.mesh.heard(JSON.parse(text) as VoiceMessage);
          },
        })),
        next.from,
        parsed,
      );
    }
  }

  driver(id: string): Driver {
    const found = this.drivers.get(id);
    if (!found) throw new Error(`${id} never joined`);
    return found;
  }

  async wait(ms: number): Promise<void> {
    this.clock += ms;
    for (const driver of this.drivers.values()) driver.mesh.tick();
    await this.settle();
  }
}

class Driver {
  readonly links: FakeLink[] = [];
  readonly mesh: VoiceMesh;

  constructor(
    readonly id: string,
    epoch: string,
    net: Net,
  ) {
    this.mesh = new VoiceMesh(epoch, {
      link: (peer) => {
        const link = new FakeLink(peer, net.wire);
        this.links.push(link);
        return link;
      },
      now: () => net.clock,
    });
  }

  open(): FakeLink[] {
    return this.links.filter((link) => !link.closed);
  }

  linkTo(peer: string): FakeLink | undefined {
    return this.open().find((link) => link.peer === peer);
  }

  link(peer: string): FakeLink {
    const found = this.linkTo(peer);
    if (!found) throw new Error(`${this.id} has no link to ${peer}`);
    return found;
  }
}

const roster = ["driver-a", "driver-b", "driver-c"];

async function threeDrivers(): Promise<Net> {
  const net = new Net();
  for (const id of roster) {
    net.join(id, roster);
    await net.settle();
  }
  return net;
}

function offersMade(net: Net): number {
  return [...net.drivers.values()]
    .flatMap((driver) => driver.links)
    .reduce((sum, link) => sum + link.offers, 0);
}

describe("voice chat links between browsers", () => {
  test("three drivers who join one by one each hold one live link to every other driver, from one offer per pair", async () => {
    const net = await threeDrivers();
    for (const driver of net.drivers.values()) {
      const others = roster.filter((id) => id !== driver.id);
      expect(
        driver
          .open()
          .map((link) => link.peer)
          .sort(),
      ).toEqual(others);
      expect(driver.open().every((link) => link.connected)).toBe(true);
    }
    expect(offersMade(net)).toBe(3);
    await net.wait(120_000);
    expect(offersMade(net)).toBe(3);
  });

  test("a driver whose page reloads gets fresh links from everyone, the old ones close, and the other pair is untouched", async () => {
    const net = await threeDrivers();
    const a = net.driver("driver-a");
    const c = net.driver("driver-c");
    const ab = a.link("driver-b");
    const ac = a.link("driver-c");
    const cb = c.link("driver-b");
    const b = net.join("driver-b", roster);
    await net.settle();
    expect([ab.closed, cb.closed]).toEqual([true, true]);
    expect(a.link("driver-c")).toBe(ac);
    expect(ac.connected).toBe(true);
    for (const [one, other] of [
      [a, "driver-b"],
      [c, "driver-b"],
      [b, "driver-a"],
      [b, "driver-c"],
    ] as const)
      expect(one.link(other).connected).toBe(true);
    expect(b.open()).toHaveLength(2);
  });

  test("a lost offer is tried again once the link goes stale, and nobody re-offers a link that already works", async () => {
    const net = new Net();
    net.dropOffers = 1;
    const pair = ["driver-a", "driver-b"];
    const a = net.join("driver-a", pair);
    const b = net.join("driver-b", pair);
    await net.settle();
    expect(a.linkTo("driver-b")?.connected).toBe(false);
    await net.wait(5000);
    expect(a.linkTo("driver-b")?.connected).toBe(false);
    await net.wait(6000);
    expect(a.linkTo("driver-b")?.connected).toBe(true);
    expect(b.linkTo("driver-a")?.connected).toBe(true);
    const offers = offersMade(net);
    await net.wait(60_000);
    expect(offersMade(net)).toBe(offers);
  });

  test("a driver who leaves the roster loses their link, and signals from outside the roster are ignored", async () => {
    const net = await threeDrivers();
    const a = net.drivers.get("driver-a");
    const toC = a?.linkTo("driver-c");
    a?.mesh.roster(["driver-a", "driver-b"]);
    expect(toC?.closed).toBe(true);
    a?.mesh.heard({
      type: "voice",
      from: "driver-c",
      signal: {
        kind: "hello",
        epoch: "page-driver-c-9",
        target: null,
        sdp: null,
      },
    });
    expect(a?.linkTo("driver-c")).toBeUndefined();
    expect(a?.linkTo("driver-b")?.connected).toBe(true);
  });
});

describe("voice signals in the race room", () => {
  test("go only to the driver they are for, carry the sender the room knows, and leave the race state alone", async () => {
    const race = new TestRace(() => ({
      replay: (_setup, _entries, until) => ({
        lap: 0,
        sectors: [],
        run: runState.outLap,
        tick: until,
      }),
    }));
    const tokens = await race.open("hill-country", 3);
    const peers = await Promise.all(
      ["driver-0", "driver-1", "driver-2"].map((id) =>
        race.connect(tokens[id] ?? ""),
      ),
    );
    const [first, second, third] = peers;
    if (!first || !second || !third) throw new Error("three drivers joined");
    const heardBefore = peers.map((peer) => peer.heard.length);
    const saved = JSON.stringify(race.saved);
    await first.say({
      type: "voice",
      to: null,
      signal: { kind: "hello", epoch: "first-page", target: null, sdp: null },
    });
    const offer = {
      kind: "offer" as const,
      epoch: "second-page",
      target: "third-page",
      sdp: "v=0",
    };
    await second.say({ type: "voice", to: "driver-2", signal: offer });
    await second.say({
      type: "voice",
      to: "driver-2",
      signal: { ...offer, target: "not valid!" },
    });
    const fresh = (k: number) => peers[k]?.heard.slice(heardBefore[k]) ?? [];
    expect(fresh(0)).toEqual([]);
    expect(fresh(1)).toEqual([
      {
        type: "voice",
        from: "driver-0",
        signal: { kind: "hello", epoch: "first-page", target: null, sdp: null },
      },
    ]);
    expect(fresh(2)).toEqual([
      {
        type: "voice",
        from: "driver-0",
        signal: { kind: "hello", epoch: "first-page", target: null, sdp: null },
      },
      { type: "voice", from: "driver-1", signal: offer },
    ]);
    expect(JSON.stringify(race.saved)).toBe(saved);
  });
});
