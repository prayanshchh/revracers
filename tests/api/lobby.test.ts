import { beforeEach, describe, expect, test } from "vitest";
import {
  type Applicant,
  codeAlphabet,
  type Entrant,
  Lobby,
  type LobbyView,
  newRoomCode,
  roomCode,
  type RoomState,
  startingLine,
} from "../../apps/api/src/lobby.ts";
import {
  LobbyRoom,
  type LobbyMessage,
  type Peer,
} from "../../apps/api/src/lobby-room.ts";
import type { RaceSettings } from "../../apps/api/src/lobby-settings.ts";

const second = 1000;
const minute = 60 * second;
const hour = 60 * minute;

const settings: RaceSettings = {
  track: "neon-boulevard",
  compound: "medium",
  tyreWear: "real",
  startType: "standing",
  timeOfDay: "from track",
  clouds: "no cloud",
  rain: "none",
  season: "now",
  laps: 5,
  weatherSeed: 7,
  buildUp: false,
};

let now = 0;
const clock = () => now;
let serial = 0;

function driver(overrides: Partial<Applicant> = {}): Applicant {
  serial += 1;
  return {
    id: `driver-${String(serial)}`,
    firstName: "Test",
    lastName: `Driver${String(serial)}`,
    nationality: "IN",
    number: serial,
    team: `team-${String(serial)}`,
    ...overrides,
  };
}

function opened(host: Entrant = driver()): Lobby {
  return Lobby.open("ABC234", host, settings, clock);
}

function enter(lobby: Lobby, entrant: Applicant): void {
  const answer = lobby.ticket(entrant, `ticket-${entrant.id}`);
  if (!("ticket" in answer)) throw new Error(`refused ${answer.refused}`);
  const admitted = lobby.admit(answer.ticket);
  if (!("member" in admitted)) throw new Error("not admitted");
}

beforeEach(() => {
  now = 1_000_000;
});

describe("race link codes", () => {
  test("codes are read case-insensitively and must be six characters from the unambiguous alphabet", () => {
    expect(roomCode("abc234")).toBe("ABC234");
    expect(roomCode("XyZ789")).toBe("XYZ789");
    for (const bad of [
      "",
      "ABC23",
      "ABC2345",
      "ABC230",
      "ABC231",
      "ABC23O",
      "ABC23I",
      "ABC23L",
      "ABC 23",
      "ABC-23",
      "ÄBC234",
    ])
      expect(roomCode(bad), bad).toBeNull();
  });

  test("new codes are valid, spread over the whole alphabet and practically never repeat", () => {
    const codes = Array.from({ length: 5000 }, newRoomCode);
    for (const code of codes) expect(roomCode(code)).toBe(code);
    expect(new Set(codes).size).toBeGreaterThan(4990);
    const used = new Set(codes.join("").split(""));
    expect(new Set(codeAlphabet.split(""))).toEqual(used);
  });
});

describe("joining a lobby", () => {
  test("the host is the first member and the host; a driver joins once with a ticket", () => {
    const host = driver({ firstName: "Asha", lastName: "Rao" });
    const lobby = opened(host);
    expect(lobby.summary()).toMatchObject({
      code: "ABC234",
      phase: "lobby",
      host: { firstName: "Asha", lastName: "Rao" },
      drivers: 1,
      capacity: 22,
    });
    const guest = driver();
    const answer = lobby.ticket(guest, "one-use");
    expect(answer).toEqual({ ticket: "one-use" });
    const admitted = lobby.admit("one-use");
    expect("member" in admitted && admitted.member.connected).toBe(true);
    expect(lobby.admit("one-use")).toEqual({ refused: "ticket" });
    expect(lobby.view().members.map((member) => member.id)).toEqual([
      host.id,
      guest.id,
    ]);
    expect(lobby.view().hostId).toBe(host.id);
  });

  test("a ticket is good for 30 seconds", () => {
    const lobby = opened();
    lobby.ticket(driver(), "late");
    lobby.ticket(driver(), "in-time");
    now += 30 * second - 1;
    expect("member" in lobby.admit("in-time")).toBe(true);
    now += 1;
    expect(lobby.admit("late")).toEqual({ refused: "ticket" });
  });

  test("a new ticket cancels the driver's earlier one, so a slow first attempt cannot replace the line that came after it", () => {
    const lobby = opened();
    const guest = driver();
    lobby.ticket(guest, "slow");
    lobby.ticket(guest, "fresh");
    expect("member" in lobby.admit("fresh")).toBe(true);
    expect(lobby.admit("slow")).toEqual({ refused: "ticket" });
  });

  test("a room holds 22 drivers, refuses the 23rd as full, and still lets a member back in", () => {
    const host = driver({ team: "t0", number: 1 });
    const lobby = opened(host);
    const members = [host];
    for (let seat = 1; seat < 22; seat++) {
      const entrant = driver({
        team: `t${String(Math.floor(seat / 2))}`,
        number: seat + 1,
      });
      members.push(entrant);
      enter(lobby, entrant);
    }
    expect(lobby.summary().drivers).toBe(22);
    expect(
      lobby.ticket(driver({ team: "t99", number: 99 }), "x"),
    ).toMatchObject({ refused: "full" });
    const back = members[7];
    if (!back) throw new Error("no member");
    lobby.disconnect(back.id);
    expect(lobby.ticket(back, "again")).toEqual({ ticket: "again" });
  });

  test("each team has two seats, and a driver already on a full team can rejoin", () => {
    const host = driver({ team: "corvus" });
    const lobby = opened(host);
    enter(lobby, driver({ team: "corvus" }));
    expect(lobby.ticket(driver({ team: "corvus" }), "third")).toEqual({
      refused: "team",
      teams: ["corvus"],
      claimable: [],
      numbers: lobby.taken().numbers,
    });
    expect(lobby.summary().teams).toEqual(["corvus"]);
    expect(lobby.ticket(host, "host-again")).toEqual({ ticket: "host-again" });
  });

  test("a third driver who ranks higher on the leaderboards than one of a full team's drivers takes that seat, and the lower-ranked driver loses it, cannot race or ready up, and must pick another team", () => {
    const host = driver({ team: "corvus", rating: 1.5 });
    const lobby = opened(host);
    enter(lobby, host);
    const mate = driver({ team: "corvus", rating: 0.4 });
    enter(lobby, mate);
    lobby.setReady(mate.id, true);
    const rival = driver({ team: "corvus", rating: 0.9 });
    expect(lobby.summary(rival)).toMatchObject({
      teams: [],
      claimable: ["corvus"],
    });
    expect(lobby.summary(driver({ rating: 0.3 }))).toMatchObject({
      teams: ["corvus"],
      claimable: [],
    });
    expect(lobby.summary().teams).toEqual(["corvus"]);
    enter(lobby, rival);
    const seats = lobby
      .view()
      .members.map((member) => [member.id, member.team]);
    expect(seats).toEqual([
      [host.id, "corvus"],
      [mate.id, ""],
      [rival.id, "corvus"],
    ]);
    expect(lobby.view().members[1]).toMatchObject({
      ready: false,
      lostSeat: {
        team: "corvus",
        to: `${rival.firstName} ${rival.lastName}`,
      },
    });
    expect(lobby.setReady(mate.id, true)).toBe(false);
    lobby.setReady(rival.id, true);
    expect(startingLine(lobby.state)).toEqual([host.id, rival.id]);
    expect(lobby.ticket(mate, "back")).toMatchObject({
      refused: "team",
      teams: ["corvus"],
    });
    enter(lobby, { ...mate, team: "halden" });
    expect(lobby.view().members[1]).toMatchObject({
      team: "halden",
      lostSeat: null,
    });
    expect(lobby.setReady(mate.id, true)).toBe(true);
  });

  test("a tie or a driver with no leaderboard laps never takes a seat, the newest of two equally ranked drivers is the one who loses it, nobody loses a seat while a race is on, and a host with no team cannot start", () => {
    const host = driver({ team: "corvus" });
    const lobby = opened(host);
    enter(lobby, host);
    const mate = driver({ team: "corvus" });
    enter(lobby, mate);
    expect(lobby.ticket(driver({ team: "corvus" }), "tie")).toMatchObject({
      refused: "team",
    });
    enter(lobby, driver({ team: "corvus", rating: 0.2 }));
    expect(lobby.member(host.id)?.team).toBe("corvus");
    expect(lobby.member(mate.id)?.team).toBe("");

    const raced = opened(driver({ team: "velza", rating: 0.1 }));
    const owner = raced.state.hostId ?? "";
    enter(raced, { ...driver(), id: owner, team: "velza", rating: 0.1 });
    const second = driver({ team: "velza", rating: 0.5 });
    enter(raced, second);
    raced.setReady(second.id, true);
    expect(raced.start(owner)).not.toBeNull();
    const late = driver({ team: "velza", rating: 3 });
    expect(raced.summary(late)).toMatchObject({ teams: ["velza"] });
    expect(raced.ticket(late, "late")).toMatchObject({ refused: "team" });
    raced.finish();
    enter(raced, late);
    expect(raced.member(owner)?.team).toBe("");
    raced.setReady(second.id, true);
    expect(raced.canStart).toBe(false);
    expect(raced.start(owner)).toBeNull();
  });

  test("numbers are unique in a room", () => {
    const lobby = opened(driver({ number: 44 }));
    const answer = lobby.ticket(driver({ number: 44 }), "same");
    expect(answer).toMatchObject({ refused: "number" });
    expect("numbers" in answer && answer.numbers).toEqual([44]);
    expect(lobby.summary().numbers).toEqual([44]);
  });

  test("a seat taken between issuing a ticket and opening the socket is refused at the socket", () => {
    const lobby = opened(driver({ team: "corvus" }));
    const late = driver({ team: "corvus" });
    lobby.ticket(late, "slow");
    enter(lobby, driver({ team: "corvus" }));
    expect(lobby.admit("slow")).toMatchObject({
      refused: "team",
      teams: ["corvus"],
    });
  });
});

describe("leaving and hosting", () => {
  test("when the host leaves, the driver who has been in the room longest becomes host", () => {
    const host = driver();
    const first = driver();
    const second = driver();
    const lobby = opened(host);
    enter(lobby, first);
    now += 5;
    enter(lobby, second);
    lobby.leave(host.id);
    expect(lobby.view().hostId).toBe(first.id);
    lobby.leave(first.id);
    expect(lobby.view().hostId).toBe(second.id);
  });

  test("a disconnected driver keeps their seat for 60 seconds, then is removed and the host passes on", () => {
    const host = driver();
    const guest = driver();
    const lobby = opened(host);
    enter(lobby, host);
    enter(lobby, guest);
    lobby.disconnect(host.id);
    expect(lobby.wakeAt()).toBe(now + minute);
    now += minute - 1;
    lobby.sweep();
    expect(lobby.view().hostId).toBe(host.id);
    enter(lobby, host);
    expect(lobby.wakeAt()).toBeNull();
    lobby.disconnect(host.id);
    now += minute;
    lobby.sweep();
    expect(lobby.view().members.map((member) => member.id)).toEqual([guest.id]);
    expect(lobby.view().hostId).toBe(guest.id);
  });

  test("a host who never connects is gone after 60 seconds", () => {
    const lobby = opened();
    now += minute;
    lobby.sweep();
    expect(lobby.view().members).toEqual([]);
    expect(lobby.view().hostId).toBeNull();
  });

  test("an empty room expires 24 hours after the last driver leaves, unless someone joins first", () => {
    const host = driver();
    const lobby = opened(host);
    enter(lobby, host);
    lobby.leave(host.id);
    expect(lobby.wakeAt()).toBe(now + 24 * hour);
    now += 24 * hour - 1;
    expect(lobby.expired).toBe(false);
    const late = driver();
    enter(lobby, late);
    expect(lobby.wakeAt()).toBeNull();
    expect(lobby.view().hostId).toBe(late.id);
    lobby.leave(late.id);
    now += 24 * hour - 1;
    expect(lobby.expired).toBe(false);
    now += 1;
    expect(lobby.expired).toBe(true);
  });
});

describe("starting a race", () => {
  test("only the host starts, as soon as one other connected driver is ready, and only the host and the ready drivers race, in join order", () => {
    const host = driver();
    const away = driver();
    const guest = driver();
    const idle = driver();
    const lobby = opened(host);
    enter(lobby, host);
    expect(lobby.canStart).toBe(false);
    enter(lobby, away);
    enter(lobby, guest);
    enter(lobby, idle);
    lobby.setReady(away.id, true);
    lobby.disconnect(away.id);
    expect(lobby.canStart).toBe(false);
    expect(lobby.start(host.id)).toBeNull();
    lobby.setReady(guest.id, true);
    expect(lobby.canStart).toBe(true);
    expect(lobby.start(guest.id)).toBeNull();
    const grid = lobby.start(host.id);
    expect(grid?.map((entrant) => entrant.id)).toEqual([host.id, guest.id]);
    expect(lobby.view().phase).toBe("starting");
    expect(lobby.view().racers).toEqual([host.id, guest.id]);
    expect(lobby.member(idle.id)).toBeDefined();
    expect(lobby.setReady(idle.id, true)).toBe(false);
  });

  test("drivers who join during a race wait in the lobby, racers keep their seats, and the same lobby reopens afterwards", () => {
    const host = driver();
    const mate = driver();
    const lobby = opened(host);
    enter(lobby, host);
    enter(lobby, mate);
    lobby.setReady(mate.id, true);
    lobby.start(host.id);
    const late = driver();
    enter(lobby, late);
    expect(lobby.summary().phase).toBe("starting");
    expect(lobby.racers().map((entrant) => entrant.id)).toEqual([
      host.id,
      mate.id,
    ]);
    lobby.disconnect(host.id);
    lobby.disconnect(mate.id);
    now += 30 * minute;
    lobby.sweep();
    expect(lobby.member(host.id)).toBeDefined();
    lobby.finish();
    expect(lobby.view().phase).toBe("lobby");
    expect(lobby.view().members.every((member) => !member.ready)).toBe(true);
    now += minute;
    lobby.sweep();
    expect(lobby.view().members.map((member) => member.id)).toEqual([late.id]);
    expect(lobby.view().hostId).toBe(late.id);
  });
});

class FakePeer implements Peer {
  readonly key = {};
  readonly line = null;
  driverId: string | null = null;
  readonly heard: LobbyMessage[] = [];
  closedWith: number | null = null;

  get open(): boolean {
    return this.closedWith === null;
  }

  identify(id: string): void {
    this.driverId = id;
  }

  send(text: string): void {
    this.heard.push(JSON.parse(text) as LobbyMessage);
  }

  close(code: number): void {
    this.closedWith = code;
  }

  last(): LobbyView | undefined {
    const views = this.heard.flatMap((message) =>
      message.type === "lobby" ? [message.room] : [],
    );
    return views.at(-1);
  }
}

function roomOnFakeStorage() {
  const store: {
    state: RoomState | null;
    alarm: number | null;
    peers: FakePeer[];
  } = { state: null, alarm: null, peers: [] };
  const room = new LobbyRoom(
    {
      load: () => Promise.resolve(store.state && structuredClone(store.state)),
      save: (state) => {
        store.state = structuredClone(state);
        return Promise.resolve();
      },
      erase: () => {
        store.state = null;
        store.alarm = null;
        return Promise.resolve();
      },
      peers: () => store.peers.filter((peer) => peer.closedWith === null),
      wake: (at) => {
        store.alarm = at;
        return Promise.resolve();
      },
    },
    clock,
  );
  const connect = async (entrant: Entrant) => {
    const answer = await room.ticket(entrant);
    if (!answer || !("ticket" in answer)) throw new Error("no ticket");
    const peer = new FakePeer();
    store.peers.push(peer);
    await room.join(answer.ticket, peer);
    return peer;
  };
  return { room, store, connect };
}

describe("the room behind a lobby link", () => {
  test("a dropped driver is removed by the alarm 60 seconds later and everyone left is told", async () => {
    const { room, store, connect } = roomOnFakeStorage();
    const host = driver();
    const guest = driver();
    await room.create("ABC234", host, settings);
    const hostLine = await connect(host);
    const guestLine = await connect(guest);
    expect(hostLine.last()?.members.map((member) => member.id)).toEqual([
      host.id,
      guest.id,
    ]);
    expect(store.alarm).toBeNull();
    guestLine.closedWith = 1001;
    await room.closed(guestLine);
    expect(store.alarm).toBe(now + minute);
    expect(
      hostLine.last()?.members.find((member) => member.id === guest.id)
        ?.connected,
    ).toBe(false);
    now += minute;
    await room.alarm();
    expect(hostLine.last()?.members.map((member) => member.id)).toEqual([
      host.id,
    ]);
    expect(store.state?.members.map((member) => member.id)).toEqual([host.id]);
    expect(store.alarm).toBeNull();
  });

  test("an empty room deletes its storage when the 24 hour alarm fires and its link stops working", async () => {
    const { room, store, connect } = roomOnFakeStorage();
    const host = driver();
    await room.create("ABC234", host, settings);
    const line = await connect(host);
    await room.message(line, JSON.stringify({ type: "leave" }));
    expect(line.closedWith).toBe(4005);
    expect(store.alarm).toBe(now + 24 * hour);
    now += 24 * hour;
    await room.alarm();
    expect(store.state).toBeNull();
    expect(await room.summary(null)).toBeNull();
    expect(await room.ticket(driver())).toBeNull();
  });

  test("opening the lobby in a second tab closes the first without marking the driver as gone", async () => {
    const { room, connect } = roomOnFakeStorage();
    const host = driver();
    await room.create("ABC234", host, settings);
    const first = await connect(host);
    const second = await connect(host);
    expect(first.closedWith).toBe(4001);
    expect(first.heard.at(-1)).toMatchObject({
      type: "refused",
      reason: "replaced",
    });
    await room.closed(first);
    expect(second.last()?.members[0]?.connected).toBe(true);
  });

  test("a reused ticket is refused on the socket and the socket is closed", async () => {
    const { room, store } = roomOnFakeStorage();
    const host = driver();
    await room.create("ABC234", host, settings);
    const answer = await room.ticket(host);
    if (!answer || !("ticket" in answer)) throw new Error("no ticket");
    const first = new FakePeer();
    const copy = new FakePeer();
    store.peers.push(first, copy);
    await room.join(answer.ticket, first);
    await room.join(answer.ticket, copy);
    expect(first.driverId).toBe(host.id);
    expect(copy.driverId).toBeNull();
    expect(copy.closedWith).toBe(4003);
    expect(copy.heard).toEqual([
      {
        type: "refused",
        reason: "ticket",
        teams: [],
        claimable: [],
        numbers: [],
      },
    ]);
  });

  test("the host's start sends the settings and the ordered grid to every driver", async () => {
    const { room, connect } = roomOnFakeStorage();
    const host = driver();
    const guest = driver();
    await room.create("ABC234", host, settings);
    const hostLine = await connect(host);
    const guestLine = await connect(guest);
    for (const line of [guestLine, hostLine])
      await room.message(line, JSON.stringify({ type: "ready", ready: true }));
    await room.message(guestLine, JSON.stringify({ type: "start" }));
    expect(guestLine.heard.some((message) => message.type === "start")).toBe(
      false,
    );
    await room.message(hostLine, JSON.stringify({ type: "start" }));
    for (const line of [hostLine, guestLine]) {
      const start = line.heard.find((message) => message.type === "start");
      expect(start).toMatchObject({ settings });
      expect(
        start?.type === "start" && start.drivers.map((entrant) => entrant.id),
      ).toEqual([host.id, guest.id]);
      expect(line.last()?.phase).toBe("starting");
    }
  });
});
