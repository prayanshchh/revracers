import {
  blendHand,
  type Draft,
  type HandDraft,
  mix,
  mixV,
  span,
} from "./crew-motion.ts";

type Gesture = (draft: Draft, beat: number, k: number) => void;

const hold = 1.25;
const fade = 0.3;
export const kneeHands: [HandDraft, HandDraft] = [
  {
    at: [0.17, 0.25, 0.56],
    pole: [-0.2, 1, 0.3],
    fingers: null,
    palm: null,
    grip: 0.5,
  },
  {
    at: [0.15, -0.25, 0.56],
    pole: [-0.2, -1, 0.3],
    fingers: null,
    palm: null,
    grip: 0.5,
  },
];

const both = (
  draft: Draft,
  wanted: (side: number) => HandDraft,
  k: number,
): void => {
  draft.hands = [
    blendHand(draft.hands[0], wanted(1), k, 0),
    blendHand(draft.hands[1], wanted(-1), k, 1),
  ];
};

const lifted = (
  draft: Draft,
  rise: number,
  hand: Omit<HandDraft, "at" | "pole">,
  k: number,
): void => {
  const at: HandDraft["at"] = [0.2, 0.26, draft.hips[2] + 0.55 + rise];
  draft.hands[0] = blendHand(
    draft.hands[0],
    { ...hand, at, pole: [-0.2, 1, -0.5] },
    k,
    0,
  );
  draft.lean -= 0.08 * k;
};

const pump: Gesture = (draft, beat, k) => {
  lifted(
    draft,
    0.12 * beat,
    { fingers: [0.1, 0, 1], palm: [1, 0, 0], grip: 1 },
    k,
  );
};

const wave: Gesture = (draft, beat, k) => {
  lifted(
    draft,
    0.3,
    { fingers: [0.1, 0.4 * beat - 0.2, 1], palm: [1, 0, 0], grip: 0.05 },
    k,
  );
};

const pat: Gesture = (draft, beat, k) => {
  const shoulder: HandDraft = {
    at: [0.12, 0.56, draft.hips[2] + 0.55 + 0.03 * beat],
    pole: [-0.4, 0.8, -0.6],
    fingers: [0.2, 1, -0.2],
    palm: [0, 0, -1],
    grip: 0.2,
  };
  draft.hands[0] = blendHand(draft.hands[0], shoulder, k, 0);
};

const clap: Gesture = (draft, beat, k) => {
  both(
    draft,
    (side) => ({
      at: [0.34, side * (0.03 + 0.13 * beat), 1.2],
      pole: [-0.6, side, -0.45],
      fingers: [0.55, -side * 0.12, 0.8],
      palm: [0, -side, 0],
      grip: 0.1,
    }),
    k,
  );
};

const knees: Gesture = (draft, _beat, k) => {
  draft.lean = mix(draft.lean, 0.78, k);
  draft.hips = mixV(draft.hips, [-0.1, 0, 0.84], k);
  both(draft, (side) => kneeHands[side > 0 ? 0 : 1], k);
};

const freeHands: Gesture[] = [pump, clap, pat, knees, wave];
const oneHand: Gesture[] = [pump, wave, pat];

export function relief(
  draft: Draft,
  t: number,
  member: { seed: number; tempo: number; busy: boolean },
): void {
  const k = span(t, 0, fade) * (1 - span(t, hold, hold + fade));
  if (k <= 0) return;
  const pool = member.busy ? oneHand : freeHands;
  const beat = Math.abs(Math.sin(t * 6.4 * member.tempo));
  pool[Math.floor(member.seed * 2.3) % pool.length]?.(draft, beat, k);
}
