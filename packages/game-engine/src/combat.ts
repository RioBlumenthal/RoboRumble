import type { Direction, PhaseEvent, Position } from "@robo-rumble/shared";
import { addPos, cellKey, delta, hasWallBetween, inBounds } from "./board.js";
import type { GameState } from "./state.js";

/**
 * A robot takes 1 damage per other living robot that faces it
 * with clear line of sight (no walls between, open tiles).
 */
export function resolveLasers(state: GameState): {
  state: GameState;
  events: PhaseEvent[];
} {
  const events: PhaseEvent[] = [];
  const damageMap = new Map<string, string[]>();

  for (const source of state.players) {
    if (!source.alive || !source.position || !source.facing) continue;

    const hit = castLaser(state, source.position, source.facing);
    if (!hit) continue;
    const list = damageMap.get(hit) ?? [];
    list.push(source.id);
    damageMap.set(hit, list);
  }

  let players = state.players;
  for (const [targetId, sourceIds] of damageMap) {
    const amount = sourceIds.length;
    events.push({
      type: "laser",
      targetId,
      sourceIds,
      damageTaken: amount,
    });
    players = players.map((p) =>
      p.id === targetId ? { ...p, damage: p.damage + amount } : p,
    );
  }

  return { state: { ...state, players }, events };
}

function castLaser(
  state: GameState,
  from: Position,
  dir: Direction,
): string | null {
  let pos = from;
  for (;;) {
    if (hasWallBetween(state.wallSet, pos, dir)) return null;
    pos = addPos(pos, delta(dir));
    if (!inBounds(pos, state.board.size)) return null;
    if (state.holeSet.has(cellKey(pos))) {
      // Lasers don't travel through holes (missing tiles)
      return null;
    }
    const hit = state.players.find(
      (p) =>
        p.alive &&
        p.position &&
        p.position.x === pos.x &&
        p.position.y === pos.y,
    );
    if (hit) return hit.id;
  }
}

export function resolveRepair(state: GameState): {
  state: GameState;
  events: PhaseEvent[];
} {
  const events: PhaseEvent[] = [];
  const stations = new Set(state.board.repairStations.map(cellKey));

  const players = state.players.map((p) => {
    if (!p.alive || !p.position) return p;
    if (!stations.has(cellKey(p.position))) return p;
    if (p.damage <= 0) return p;
    const damage = p.damage - 1;
    events.push({ type: "repair", playerId: p.id, damageAfter: damage });
    return { ...p, damage };
  });

  return { state: { ...state, players }, events };
}
