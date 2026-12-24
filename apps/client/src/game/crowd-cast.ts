export type Hat = "cap" | "bucket" | "cowboy" | "beanie" | "hood" | null;

export const patterns = {
  plain: 0,
  panels: 1,
  yoke: 2,
  sleeves: 3,
  band: 4,
  hem: 5,
  halves: 6,
  vest: 7,
  poncho: 8,
  check: 9,
} as const;
type Pattern = keyof typeof patterns;

export interface Member {
  body: number;
  hat: Hat;
  pattern: Pattern;
  scarf?: boolean;
  cape?: boolean;
}

export type Climate = "fair" | "desert" | "ranch" | "cold" | "wet";

const men = { tee: [0, 1, 2, 3], long: [4, 5], jacket: [6, 7, 8] } as const;
const women = { tee: [9, 10, 11, 12, 14], jacket: [13] } as const;
const children = { long: 15, tee: 16, girl: 17 } as const;
const robes = [18, 19] as const;

const member = (
  body: number,
  hat: Hat,
  pattern: Pattern,
  more: Partial<Member> = {},
): Member => ({ body, hat, pattern, ...more });

const kids = (hat: Hat): Member[] => [
  member(children.long, hat, "sleeves"),
  member(children.tee, "cap", "plain"),
  member(children.girl, hat, "yoke"),
];

const summer: Member[] = [
  member(men.tee[0], "cap", "panels"),
  member(men.tee[1], "cap", "yoke"),
  member(men.tee[2], null, "plain"),
  member(men.tee[3], "cap", "sleeves"),
  member(men.tee[0], "bucket", "plain"),
  member(men.tee[1], null, "band"),
  member(men.tee[2], "cap", "hem"),
  member(men.tee[3], "cap", "plain"),
  member(men.long[0], null, "panels"),
  member(men.long[1], "cap", "check"),
  member(women.tee[0], "cap", "panels"),
  member(women.tee[1], null, "yoke"),
  member(women.tee[2], "cap", "plain"),
  member(women.tee[3], null, "band"),
  member(women.tee[4], "bucket", "plain"),
  member(women.tee[1], "cap", "sleeves"),
];

const casts: Record<Climate, Member[]> = {
  fair: [
    ...summer,
    member(men.jacket[0], "cap", "sleeves"),
    member(men.jacket[2], null, "panels", { scarf: true }),
    member(women.jacket[0], null, "yoke", { scarf: true }),
    member(men.tee[2], "cap", "plain", { cape: true }),
    ...kids("cap"),
    member(men.long[0], "cap", "vest"),
  ],
  ranch: [
    ...summer.slice(0, 13),
    member(men.long[1], "cowboy", "check"),
    member(men.tee[0], "cowboy", "plain"),
    member(women.tee[4], "cowboy", "plain"),
    member(men.jacket[0], "cowboy", "yoke"),
    member(women.tee[1], "cap", "sleeves"),
    member(men.tee[2], "cap", "plain", { cape: true }),
    ...kids("cap"),
    member(men.tee[3], "bucket", "band"),
    member(men.long[0], "cap", "vest"),
  ],
  desert: [
    ...summer.slice(0, 12),
    member(women.tee[4], "bucket", "plain"),
    member(women.tee[1], "cap", "sleeves"),
    member(robes[0], null, "plain"),
    member(robes[1], null, "plain"),
    member(men.long[1], null, "plain"),
    member(women.jacket[0], null, "plain", { scarf: true }),
    member(men.tee[2], "cap", "plain", { cape: true }),
    ...kids("cap"),
    member(men.tee[3], "bucket", "plain"),
    member(men.long[0], "cap", "vest"),
  ],
  cold: [
    member(men.jacket[0], "cap", "sleeves"),
    member(men.jacket[1], "beanie", "plain"),
    member(men.jacket[2], null, "panels"),
    member(men.jacket[0], null, "yoke", { scarf: true }),
    member(men.jacket[1], "cap", "band"),
    member(men.jacket[2], "beanie", "sleeves"),
    member(men.long[0], "cap", "panels"),
    member(men.long[1], null, "plain"),
    member(men.long[1], "cap", "yoke"),
    member(men.tee[1], "cap", "panels"),
    member(women.jacket[0], null, "plain"),
    member(women.jacket[0], "beanie", "panels", { scarf: true }),
    member(women.jacket[0], "cap", "yoke"),
    member(women.tee[0], "cap", "plain"),
    member(women.tee[2], null, "band"),
    member(women.tee[4], "cap", "sleeves"),
    member(men.jacket[2], "cap", "plain", { cape: true }),
    member(men.long[0], "beanie", "hem"),
    member(men.jacket[1], null, "plain", { scarf: true }),
    member(women.tee[3], null, "plain"),
    ...kids("beanie"),
    member(men.long[0], "cap", "vest"),
  ],
  wet: [
    member(men.jacket[0], "cap", "sleeves"),
    member(men.jacket[1], "hood", "poncho"),
    member(men.jacket[2], "cap", "panels"),
    member(men.tee[0], "hood", "poncho"),
    member(men.tee[1], "cap", "poncho"),
    member(men.tee[2], "hood", "poncho"),
    member(men.long[0], "cap", "panels"),
    member(men.long[1], "hood", "poncho"),
    member(men.tee[3], "cap", "poncho"),
    member(men.tee[1], "cap", "yoke"),
    member(women.jacket[0], "hood", "poncho"),
    member(women.jacket[0], "cap", "panels"),
    member(women.tee[0], "hood", "poncho"),
    member(women.tee[2], "cap", "poncho"),
    member(women.tee[4], "hood", "poncho"),
    member(women.tee[1], "bucket", "poncho"),
    member(men.jacket[2], "cap", "plain", { cape: true }),
    member(men.jacket[1], "bucket", "plain"),
    member(men.jacket[0], "hood", "poncho"),
    member(women.tee[3], "cap", "plain"),
    member(children.long, "hood", "poncho"),
    member(children.tee, "hood", "poncho"),
    member(children.girl, "hood", "poncho"),
    member(men.long[0], "cap", "vest"),
  ],
};

export function castOf(climate: Climate): Member[] {
  return casts[climate];
}

export const isChild = ({ body }: Member): boolean =>
  body === children.long || body === children.tee || body === children.girl;

export const isRobed = ({ body }: Member): boolean =>
  body === robes[0] || body === robes[1];
