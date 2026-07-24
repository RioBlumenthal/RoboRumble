import type { Direction, Position, Wall } from "@robo-rumble/shared";

export function cellKey(p: Position): string {
  return `${p.x},${p.y}`;
}

export function parseCellKey(key: string): Position {
  const [x, y] = key.split(",").map(Number);
  return { x, y };
}

const DELTAS: Record<Direction, Position> = {
  N: { x: 0, y: -1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 },
};

export function delta(dir: Direction): Position {
  return DELTAS[dir];
}

export function opposite(dir: Direction): Direction {
  const map: Record<Direction, Direction> = {
    N: "S",
    S: "N",
    E: "W",
    W: "E",
  };
  return map[dir];
}

export function rotateLeft(dir: Direction): Direction {
  const order: Direction[] = ["N", "W", "S", "E"];
  return order[(order.indexOf(dir) + 1) % 4]!;
}

export function rotateRight(dir: Direction): Direction {
  const order: Direction[] = ["N", "E", "S", "W"];
  return order[(order.indexOf(dir) + 1) % 4]!;
}

export function uTurn(dir: Direction): Direction {
  return opposite(dir);
}

/** Normalize any wall between two adjacent cells to N or E on the southern/western cell. */
export function normalizeWall(a: Position, b: Position): Wall | null {
  if (a.x === b.x && Math.abs(a.y - b.y) === 1) {
    const south = a.y > b.y ? a : b;
    const north = a.y > b.y ? b : a;
    if (south.y === north.y + 1) {
      return { x: south.x, y: south.y, dir: "N" };
    }
  }
  if (a.y === b.y && Math.abs(a.x - b.x) === 1) {
    const east = a.x > b.x ? a : b;
    const west = a.x > b.x ? b : a;
    if (east.x === west.x + 1) {
      return { x: west.x, y: west.y, dir: "E" };
    }
  }
  return null;
}

export function wallKey(w: Wall): string {
  return `${w.x},${w.y},${w.dir}`;
}

export function hasWallBetween(
  walls: Set<string>,
  from: Position,
  dir: Direction,
): boolean {
  const to = { x: from.x + delta(dir).x, y: from.y + delta(dir).y };
  const normalized = normalizeWall(from, to);
  if (!normalized) return false;
  return walls.has(wallKey(normalized));
}

export function inBounds(p: Position, size: number): boolean {
  return p.x >= 0 && p.y >= 0 && p.x < size && p.y < size;
}

export function addPos(a: Position, b: Position): Position {
  return { x: a.x + b.x, y: a.y + b.y };
}

/** Corner spawns: NW, NE, SW, SE in seat order */
export function cornerSpawns(size: number): Position[] {
  const last = size - 1;
  return [
    { x: 0, y: 0 },
    { x: last, y: 0 },
    { x: 0, y: last },
    { x: last, y: last },
  ];
}

export type BoardRng = () => number;

/**
 * Random board with capped holes/walls. Never places holes on corners (spawns)
 * or the center repair station.
 */
export function generateRandomBoard(
  size = 9,
  rng: BoardRng = Math.random,
): {
  size: number;
  holes: Position[];
  walls: Wall[];
  repairStations: Position[];
} {
  const mid = Math.floor(size / 2);
  const repairStations: Position[] = [{ x: mid, y: mid }];
  const forbidden = new Set<string>([
    ...cornerSpawns(size).map(cellKey),
    cellKey(repairStations[0]!),
  ]);

  const maxHoles = Math.min(8, Math.max(2, Math.floor(size * size * 0.08)));
  const maxWalls = Math.min(14, Math.max(3, Math.floor(size * 1.25)));
  const holeCount = 2 + Math.floor(rng() * (maxHoles - 1));
  const wallCount = 3 + Math.floor(rng() * (maxWalls - 2));

  const candidates: Position[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const p = { x, y };
      if (!forbidden.has(cellKey(p))) candidates.push(p);
    }
  }

  // Fisher–Yates partial shuffle for holes
  const holes: Position[] = [];
  const pool = [...candidates];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  for (let i = 0; i < holeCount && i < pool.length; i++) {
    holes.push(pool[i]!);
  }
  const holeSet = new Set(holes.map(cellKey));

  const walls: Wall[] = [];
  const wallKeys = new Set<string>();
  let attempts = 0;
  while (walls.length < wallCount && attempts < wallCount * 40) {
    attempts += 1;
    const x = Math.floor(rng() * size);
    const y = Math.floor(rng() * size);
    const dir: "N" | "E" = rng() < 0.5 ? "N" : "E";
    // Skip invalid edges (off the board)
    if (dir === "N" && y === 0) continue;
    if (dir === "E" && x >= size - 1) continue;
    const w: Wall = { x, y, dir };
    const key = wallKey(w);
    if (wallKeys.has(key)) continue;
    // Avoid walls that only touch holes on both sides if possible — still allow
    wallKeys.add(key);
    walls.push(w);
  }

  // Ensure we didn't accidentally need holeSet for walls (unused is fine)
  void holeSet;

  return { size, holes, walls, repairStations };
}

/** @deprecated Prefer generateRandomBoard — kept as alias for callers */
export function defaultBoard(size = 9): {
  size: number;
  holes: Position[];
  walls: Wall[];
  repairStations: Position[];
} {
  return generateRandomBoard(size, Math.random);
}
