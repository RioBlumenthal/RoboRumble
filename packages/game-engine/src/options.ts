import type { OptionCard, OptionCardId } from "@robo-rumble/shared";
import { createRng, shuffle, type Rng } from "./cards.js";

const OPTION_IDS: OptionCardId[] = [
  "fasterProcessor",
  "jetBoots",
  "armorCoating",
  "doubleBarreledLaser",
  "forceBeam",
  "tractorBeam",
];

/** Copies of each option in the shared deck. */
const COPIES_PER_OPTION = 2;

let optionSeq = 0;

export function resetOptionSeq(n = 0): void {
  optionSeq = n;
}

function nextOptionUid(id: OptionCardId): string {
  optionSeq += 1;
  return `opt-${id}-${optionSeq}`;
}

export function createOptionCard(id: OptionCardId): OptionCard {
  if (id === "armorCoating") {
    return { uid: nextOptionUid(id), id, charges: 3 };
  }
  return { uid: nextOptionUid(id), id };
}

export function createOptionDeck(rng: Rng): OptionCard[] {
  const cards: OptionCard[] = [];
  for (const id of OPTION_IDS) {
    for (let i = 0; i < COPIES_PER_OPTION; i++) {
      cards.push(createOptionCard(id));
    }
  }
  return shuffle(cards, rng);
}

export function drawOption(
  deck: OptionCard[],
  discard: OptionCard[],
  rng: Rng,
): { card: OptionCard | null; deck: OptionCard[]; discard: OptionCard[] } {
  let d = [...deck];
  let disc = [...discard];
  if (d.length === 0) {
    d = shuffle(disc, rng);
    disc = [];
  }
  if (d.length === 0) {
    return { card: null, deck: d, discard: disc };
  }
  const card = d[0]!;
  return { card, deck: d.slice(1), discard: disc };
}

/** Minimal player shape for option helpers (avoids circular import with state). */
export interface OptionHolder {
  optionCards: OptionCard[];
}

export function hasOption(player: OptionHolder, id: OptionCardId): boolean {
  return player.optionCards.some((c) => c.id === id);
}

export function optionCount(player: OptionHolder, id: OptionCardId): number {
  return player.optionCards.filter((c) => c.id === id).length;
}

/** Effective movement priority including Faster Processor (+200 per copy). */
export function effectivePriority(
  basePriority: number,
  player: OptionHolder,
): number {
  if (basePriority <= 0) return basePriority;
  return basePriority + 200 * optionCount(player, "fasterProcessor");
}

export function laserBeamCount(player: OptionHolder): number {
  return hasOption(player, "doubleBarreledLaser") ? 2 : 1;
}

/** Seeded option deck for a lobby / game start. */
export function optionDeckForSeed(seed: number): OptionCard[] {
  return createOptionDeck(createRng(seed ^ 0x0b7e01));
}
