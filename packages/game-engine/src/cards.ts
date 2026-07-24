import type { Card, CardType } from "@robo-rumble/shared";

export type Rng = () => number;

/** Mulberry32 — deterministic RNG from a seed */
export function createRng(seed: number): Rng {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(arr: T[], rng: Rng): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

let cardSeq = 0;

export function resetCardSeq(n = 0): void {
  cardSeq = n;
}

function nextId(prefix: string): string {
  cardSeq += 1;
  return `${prefix}-${cardSeq}`;
}

/**
 * Priority bands (unique within band via shuffle of available ints):
 * Move-3: 800–999, Move-2: 600–799, Move-1: 300–599, Backup: 100–299
 * Rotates: priority 0 (not used for move ordering)
 */
const DECK_COUNTS: { type: CardType; count: number }[] = [
  { type: "move1", count: 18 },
  { type: "move2", count: 12 },
  { type: "move3", count: 6 },
  { type: "backup", count: 6 },
  { type: "turnLeft", count: 18 },
  { type: "turnRight", count: 18 },
  { type: "uTurn", count: 6 },
];

function priorityPool(type: CardType, rng: Rng): number[] {
  const ranges: Record<CardType, [number, number] | null> = {
    move3: [800, 999],
    move2: [600, 799],
    move1: [300, 599],
    backup: [100, 299],
    turnLeft: null,
    turnRight: null,
    uTurn: null,
  };
  const range = ranges[type];
  if (!range) return [];
  const [lo, hi] = range;
  const pool: number[] = [];
  for (let v = lo; v <= hi; v++) pool.push(v);
  return shuffle(pool, rng);
}

export function createDeck(rng: Rng): Card[] {
  const cards: Card[] = [];
  const pools: Partial<Record<CardType, number[]>> = {};

  for (const { type, count } of DECK_COUNTS) {
    if (!pools[type]) {
      pools[type] = priorityPool(type, rng);
    }
    for (let i = 0; i < count; i++) {
      const pool = pools[type]!;
      const priority = pool.length > 0 ? pool.pop()! : 0;
      cards.push({
        id: nextId(type),
        type,
        priority,
      });
    }
  }

  return shuffle(cards, rng);
}

export function isMovementCard(type: CardType): boolean {
  return type === "move1" || type === "move2" || type === "move3" || type === "backup";
}

export function isRotateCard(type: CardType): boolean {
  return type === "turnLeft" || type === "turnRight" || type === "uTurn";
}

export function moveSteps(type: CardType): number {
  switch (type) {
    case "move1":
      return 1;
    case "move2":
      return 2;
    case "move3":
      return 3;
    case "backup":
      return -1;
    default:
      return 0;
  }
}

export function drawCard(deck: Card[], discard: Card[], rng: Rng): { card: Card; deck: Card[]; discard: Card[] } {
  let d = [...deck];
  let disc = [...discard];
  if (d.length === 0) {
    d = shuffle(disc, rng);
    disc = [];
  }
  if (d.length === 0) {
    // Absolute fallback — should not happen with a full deck
    const fallback: Card = { id: nextId("fallback"), type: "move1", priority: 350 };
    return { card: fallback, deck: d, discard: disc };
  }
  const card = d[0]!;
  return { card, deck: d.slice(1), discard: disc };
}
