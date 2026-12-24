import type { RaceSettings } from "./lobby-settings.ts";

export const codeAlphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const codeLength = 6;
const roomCapacity = 22;
const teamSeats = 2;

export interface LobbyLimits {
  ticketLife: number;
  disconnectGrace: number;
  raceGrace: number;
  emptyLife: number;
}

export const lobbyLimits: LobbyLimits = {
  ticketLife: 30_000,
  disconnectGrace: 60_000,
  raceGrace: 3 * 3_600_000,
  emptyLife: 24 * 3_600_000,
};

const codePattern = new RegExp(`^[${codeAlphabet}]{${String(codeLength)}}$`);
const fairByte = 256 - (256 % codeAlphabet.length);

export function roomCode(text: string): string | null {
  const code = text.toUpperCase();
  return codePattern.test(code) ? code : null;
}

export function newRoomCode(): string {
  let code = "";
  while (code.length < codeLength)
    for (const byte of crypto.getRandomValues(new Uint8Array(codeLength)))
      if (byte < fairByte && code.length < codeLength)
        code += codeAlphabet[byte % codeAlphabet.length] ?? "";
  return code;
}

export function newTicket(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export interface Entrant {
  id: string;
  firstName: string;
  lastName: string;
  nationality: string;
  number: number;
  team: string;
}

export interface Applicant extends Entrant {
  rating?: number;
}

interface LostSeat {
  team: string;
  to: string;
}

export interface Member extends Applicant {
  order: number;
  ready: boolean;
  connected: boolean;
  leftAt: number | null;
  lostSeat?: LostSeat | null;
}

interface Ticket {
  token: string;
  entrant: Applicant;
  expires: number;
}

type Phase = "lobby" | "starting";

interface RaceHandle {
  id: string;
  tokens: Record<string, string>;
  socket: string | null;
}

export interface RaceTicket {
  id: string;
  token: string;
  socket: string | null;
}

export interface RoomState {
  code: string;
  settings: RaceSettings;
  hostId: string | null;
  members: Member[];
  phase: Phase;
  racers: string[];
  tickets: Ticket[];
  emptySince: number | null;
  serial: number;
  race?: RaceHandle | null;
}

const fewestRacers = 2;

interface StartingView {
  phase: Phase;
  hostId: string | null;
  members: { id: string; ready: boolean; connected: boolean; team: string }[];
}

export function startingLine(view: StartingView): string[] {
  const seated = view.members.filter(
    (member) => member.connected && member.team !== "",
  );
  if (!seated.some((member) => member.id === view.hostId)) return [];
  return seated
    .filter((member) => member.ready || member.id === view.hostId)
    .map((member) => member.id);
}

export function canStart(view: StartingView): boolean {
  return view.phase === "lobby" && startingLine(view).length >= fewestRacers;
}

export type Refusal = "full" | "team" | "number";

export interface Taken {
  teams: string[];
  claimable: string[];
  numbers: number[];
}

export type Refused = { refused: Refusal } & Taken;

export type TicketAnswer = { ticket: string } | Refused;

export type Admission = { member: Member } | Refused | { refused: "ticket" };

export interface LobbyDriver extends Entrant {
  ready: boolean;
  connected: boolean;
  lostSeat: LostSeat | null;
}

export interface LobbyView {
  code: string;
  phase: Phase;
  hostId: string | null;
  settings: RaceSettings;
  capacity: number;
  members: LobbyDriver[];
  racers: string[];
}

export interface RoomSummary extends Taken {
  code: string;
  phase: Phase;
  host: { firstName: string; lastName: string } | null;
  settings: RaceSettings;
  drivers: number;
  capacity: number;
}

function entrantOf(member: Member): Entrant {
  const { id, firstName, lastName, nationality, number, team } = member;
  return { id, firstName, lastName, nationality, number, team };
}

function byOrder(a: Member, b: Member): number {
  return a.order - b.order;
}

function ratingOf(driver: Applicant): number {
  return driver.rating ?? 0;
}

function weakest(holders: Member[]): Member | undefined {
  return [...holders].sort(
    (a, b) => ratingOf(a) - ratingOf(b) || b.order - a.order,
  )[0];
}

function fullName(driver: Entrant): string {
  return `${driver.firstName} ${driver.lastName}`;
}

export class Lobby {
  constructor(
    readonly state: RoomState,
    private readonly now: () => number = Date.now,
    private readonly limits: LobbyLimits = lobbyLimits,
  ) {}

  static open(
    code: string,
    host: Applicant,
    settings: RaceSettings,
    now: () => number = Date.now,
    limits: LobbyLimits = lobbyLimits,
  ): Lobby {
    const lobby = new Lobby(
      {
        code,
        settings,
        hostId: host.id,
        members: [],
        phase: "lobby",
        racers: [],
        tickets: [],
        emptySince: null,
        serial: 0,
      },
      now,
      limits,
    );
    lobby.seat(host, false);
    return lobby;
  }

  get members(): Member[] {
    return [...this.state.members].sort(byOrder);
  }

  member(id: string): Member | undefined {
    return this.state.members.find((member) => member.id === id);
  }

  taken(asker: Applicant | null = null): Taken {
    const others = this.others(asker?.id ?? "");
    const full = [...new Set(others.map((member) => member.team))]
      .filter((team) => this.mates(others, team).length >= teamSeats)
      .sort();
    const claimable = full.filter(
      (team) => asker !== null && this.claims(asker, this.mates(others, team)),
    );
    return {
      teams: full.filter((team) => !claimable.includes(team)),
      claimable,
      numbers: others.map((member) => member.number).sort((a, b) => a - b),
    };
  }

  ticket(entrant: Applicant, token: string): TicketAnswer {
    const refused = this.refusal(entrant);
    if (refused) return refused;
    this.state.tickets = this.state.tickets.filter(
      (each) => each.entrant.id !== entrant.id,
    );
    this.state.tickets.push({
      token,
      entrant,
      expires: this.now() + this.limits.ticketLife,
    });
    return { ticket: token };
  }

  admit(token: string): Admission {
    this.dropStaleTickets();
    const ticket = this.state.tickets.find((each) => each.token === token);
    if (!ticket) return { refused: "ticket" };
    this.state.tickets = this.state.tickets.filter((each) => each !== ticket);
    const refused = this.refusal(ticket.entrant);
    if (refused) return refused;
    return { member: this.seat(ticket.entrant, true) };
  }

  disconnect(id: string): void {
    const member = this.member(id);
    if (!member?.connected) return;
    member.connected = false;
    member.leftAt = this.now();
  }

  setReady(id: string, ready: boolean): boolean {
    const member = this.member(id);
    if (!member?.connected || this.state.phase !== "lobby") return false;
    if (member.team === "") return false;
    member.ready = ready;
    return true;
  }

  get canStart(): boolean {
    return canStart(this.state);
  }

  start(id: string): Entrant[] | null {
    if (id !== this.state.hostId || !this.canStart) return null;
    const line = startingLine(this.state);
    const racers = this.members.filter((member) => line.includes(member.id));
    this.state.phase = "starting";
    this.state.racers = racers.map((member) => member.id);
    return racers.map(entrantOf);
  }

  ticketFor(id: string): RaceTicket | null {
    const race = this.state.race;
    const token = race?.tokens[id];
    return race && token ? { id: race.id, token, socket: race.socket } : null;
  }

  racers(): Entrant[] {
    return this.state.racers.flatMap((id) => {
      const member = this.member(id);
      return member ? [entrantOf(member)] : [];
    });
  }

  finish(): void {
    if (this.state.phase === "lobby") return;
    const now = this.now();
    this.state.phase = "lobby";
    this.state.racers = [];
    this.state.race = null;
    for (const member of this.state.members) {
      member.ready = false;
      if (!member.connected) member.leftAt = now;
    }
  }

  leave(id: string): void {
    this.state.members = this.state.members.filter(
      (member) => member.id !== id,
    );
    this.settle();
  }

  sweep(): void {
    this.dropStaleTickets();
    const now = this.now();
    const grace = this.grace();
    this.state.members = this.state.members.filter(
      (member) =>
        member.connected ||
        member.leftAt === null ||
        now - member.leftAt < grace,
    );
    this.settle();
  }

  wakeAt(): number | null {
    const grace = this.grace();
    const times = this.state.members
      .filter((member) => !member.connected && member.leftAt !== null)
      .map((member) => (member.leftAt ?? 0) + grace);
    if (this.state.emptySince !== null)
      times.push(this.state.emptySince + this.limits.emptyLife);
    return times.length > 0 ? Math.min(...times) : null;
  }

  get expired(): boolean {
    const since = this.state.emptySince;
    return (
      this.state.members.length === 0 &&
      since !== null &&
      this.now() - since >= this.limits.emptyLife
    );
  }

  view(): LobbyView {
    const { code, phase, hostId, settings, racers } = this.state;
    return {
      code,
      phase,
      hostId,
      settings,
      capacity: roomCapacity,
      racers,
      members: this.members.map((member) => ({
        ...entrantOf(member),
        ready: member.ready,
        connected: member.connected,
        lostSeat: member.lostSeat ?? null,
      })),
    };
  }

  summary(viewer: Applicant | null = null): RoomSummary {
    const host = this.state.hostId ? this.member(this.state.hostId) : null;
    return {
      code: this.state.code,
      phase: this.state.phase,
      host: host
        ? { firstName: host.firstName, lastName: host.lastName }
        : null,
      settings: this.state.settings,
      drivers: this.state.members.length,
      capacity: roomCapacity,
      ...this.taken(viewer),
    };
  }

  private grace(): number {
    return this.state.phase === "lobby"
      ? this.limits.disconnectGrace
      : this.limits.raceGrace;
  }

  private others(id: string): Member[] {
    return this.state.members.filter((member) => member.id !== id);
  }

  private mates(others: Member[], team: string): Member[] {
    return others.filter((member) => member.team === team && team !== "");
  }

  private claims(applicant: Applicant, holders: Member[]): boolean {
    const seat = weakest(holders);
    return (
      this.state.phase === "lobby" &&
      seat !== undefined &&
      ratingOf(applicant) > ratingOf(seat)
    );
  }

  private refusal(entrant: Applicant): Refused | null {
    const others = this.others(entrant.id);
    const reason = (refused: Refusal): Refused => ({
      refused,
      ...this.taken(entrant),
    });
    if (others.length >= roomCapacity) return reason("full");
    const mates = this.mates(others, entrant.team);
    if (mates.length >= teamSeats && !this.claims(entrant, mates))
      return reason("team");
    if (others.some((member) => member.number === entrant.number))
      return reason("number");
    return null;
  }

  private bump(entrant: Applicant): void {
    const mates = this.mates(this.others(entrant.id), entrant.team);
    if (mates.length < teamSeats) return;
    const seat = weakest(mates);
    if (!seat) return;
    seat.team = "";
    seat.ready = false;
    seat.lostSeat = { team: entrant.team, to: fullName(entrant) };
  }

  private seat(entrant: Applicant, connected: boolean): Member {
    const leftAt = connected ? null : this.now();
    this.bump(entrant);
    const known = this.member(entrant.id);
    if (known) {
      Object.assign(known, entrant, { connected, leftAt, lostSeat: null });
      return known;
    }
    this.state.serial += 1;
    const member: Member = {
      ...entrant,
      order: this.state.serial,
      ready: false,
      connected,
      leftAt,
    };
    this.state.members.push(member);
    this.settle();
    return member;
  }

  private settle(): void {
    const { state } = this;
    state.racers = state.racers.filter((id) => this.member(id));
    if (!state.members.some((member) => member.id === state.hostId)) {
      const next = [...this.members].sort(
        (a, b) => Number(b.connected) - Number(a.connected),
      )[0];
      state.hostId = next?.id ?? null;
    }
    if (state.members.length > 0) state.emptySince = null;
    else state.emptySince ??= this.now();
  }

  private dropStaleTickets(): void {
    const now = this.now();
    this.state.tickets = this.state.tickets.filter(
      (ticket) => ticket.expires > now,
    );
  }
}
