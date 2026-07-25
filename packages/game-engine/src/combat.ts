import type {
  Direction,
  LaserMode,
  PhaseEvent,
  Position,
} from "@robo-rumble/shared";
import {
  addPos,
  cellKey,
  delta,
  hasWallBetween,
  inBounds,
  opposite,
} from "./board.js";
import { hasOption, laserBeamCount } from "./options.js";
import type { GameState, LaserShot, ResolveResult } from "./state.js";
import { pushInDirection } from "./movement.js";

/**
 * Apply damage, absorbing with Armor Coating charges first.
 * Discards Armor Coating when its last charge is used.
 */
export function applyDamage(
  state: GameState,
  playerId: string,
  amount: number,
): { state: GameState; events: PhaseEvent[]; damageTaken: number } {
  if (amount <= 0) {
    return { state, events: [], damageTaken: 0 };
  }

  const events: PhaseEvent[] = [];
  let remaining = amount;
  let optionDiscard = [...state.optionDiscard];

  const players = state.players.map((p) => {
    if (p.id !== playerId) return p;

    const optionCards = [...p.optionCards];

    while (remaining > 0) {
      const armorIdx = optionCards.findIndex((c) => c.id === "armorCoating");
      if (armorIdx < 0) break;

      const armor = optionCards[armorIdx]!;
      const charges = armor.charges ?? 0;
      if (charges <= 0) {
        optionCards.splice(armorIdx, 1);
        optionDiscard.push(armor);
        events.push({ type: "optionDiscarded", playerId, option: armor });
        continue;
      }

      const use = Math.min(charges, remaining);
      remaining -= use;
      const chargesLeft = charges - use;

      if (chargesLeft <= 0) {
        optionCards.splice(armorIdx, 1);
        const discarded = { ...armor, charges: 0 };
        optionDiscard.push(discarded);
        events.push({
          type: "armorAbsorb",
          playerId,
          optionUid: armor.uid,
          prevented: use,
          chargesLeft: 0,
        });
        events.push({
          type: "optionDiscarded",
          playerId,
          option: discarded,
        });
      } else {
        optionCards[armorIdx] = { ...armor, charges: chargesLeft };
        events.push({
          type: "armorAbsorb",
          playerId,
          optionUid: armor.uid,
          prevented: use,
          chargesLeft,
        });
      }
    }

    return {
      ...p,
      optionCards,
      damage: p.damage + remaining,
    };
  });

  return {
    state: { ...state, players, optionDiscard },
    events,
    damageTaken: remaining,
  };
}

function planLaserShots(state: GameState): LaserShot[] {
  const shots: LaserShot[] = [];

  for (const source of state.players) {
    if (!source.alive || !source.position || !source.facing) continue;

    const hit = castLaser(state, source.position, source.facing);
    if (!hit) continue;

    shots.push({
      sourceId: source.id,
      targetId: hit,
      beams: laserBeamCount(source),
      seat: source.seat,
      canPush: hasOption(source, "forceBeam"),
      canPull: hasOption(source, "tractorBeam"),
    });
  }

  shots.sort((a, b) => a.seat - b.seat);
  return shots;
}

function applyLaserShot(
  state: GameState,
  shot: LaserShot,
  mode: LaserMode,
): ResolveResult {
  const events: PhaseEvent[] = [];
  let current = state;

  if (mode === "damage") {
    const applied = applyDamage(current, shot.targetId, shot.beams);
    current = applied.state;
    events.push(...applied.events);
    events.push({
      type: "laser",
      targetId: shot.targetId,
      sourceIds: [shot.sourceId],
      damageTaken: applied.damageTaken,
    });
    return { state: current, events };
  }

  const source = current.players.find((p) => p.id === shot.sourceId);
  if (!source?.alive || !source.facing) {
    return { state: current, events };
  }

  const dir = mode === "push" ? source.facing : opposite(source.facing);

  for (let i = 0; i < shot.beams; i++) {
    const target = current.players.find((p) => p.id === shot.targetId);
    if (!target?.alive || !target.position) break;

    const from = target.position;
    const result = pushInDirection(current, shot.targetId, dir);
    current = result.state;

    if (!result.moved) break;

    const after = current.players.find((p) => p.id === shot.targetId);
    const to = result.to ?? from;

    events.push({
      type: mode === "push" ? "laserPush" : "laserPull",
      sourceId: shot.sourceId,
      targetId: shot.targetId,
      from,
      to,
    });

    if (after && !after.alive) {
      events.push({
        type: "death",
        playerId: shot.targetId,
        reason: "pushed",
      });
      break;
    }
  }

  return { state: current, events };
}

/**
 * Process the laser queue. Pauses when a Force/Tractor Beam owner must choose.
 * Returns laserComplete=true when all shots are done (caller advances to repair).
 */
export function advanceLasers(state: GameState): ResolveResult & {
  laserComplete: boolean;
} {
  if (state.pendingLaserChoice) {
    return { state, events: [], laserComplete: false };
  }

  const events: PhaseEvent[] = [];
  let current: GameState = state;

  let queue = current.laserQueue;
  if (queue === null) {
    queue = planLaserShots(current);
    current = { ...current, laserQueue: queue };
  }

  while (queue.length > 0) {
    const shot = queue[0]!;
    const needsChoice = shot.canPush || shot.canPull;

    // Skip if source or target no longer valid (died earlier in the phase)
    const source = current.players.find((p) => p.id === shot.sourceId);
    const target = current.players.find((p) => p.id === shot.targetId);
    if (!source?.alive || !target?.alive) {
      queue = queue.slice(1);
      current = { ...current, laserQueue: queue, pendingLaserChoice: null };
      continue;
    }

    if (needsChoice) {
      current = {
        ...current,
        laserQueue: queue,
        pendingLaserChoice: {
          sourceId: shot.sourceId,
          targetId: shot.targetId,
          beams: shot.beams,
          canPush: shot.canPush,
          canPull: shot.canPull,
        },
      };
      return { state: current, events, laserComplete: false };
    }

    const applied = applyLaserShot(current, shot, "damage");
    current = applied.state;
    events.push(...applied.events);
    queue = queue.slice(1);
    current = { ...current, laserQueue: queue, pendingLaserChoice: null };
  }

  current = { ...current, laserQueue: null, pendingLaserChoice: null };
  return { state: current, events, laserComplete: true };
}

/**
 * Apply the active Force/Tractor choice, then continue processing the queue.
 */
export function answerLaserChoice(
  state: GameState,
  playerId: string,
  mode: LaserMode,
): ResolveResult & { laserComplete: boolean } {
  const pending = state.pendingLaserChoice;
  if (!pending) throw new Error("No laser choice pending");
  if (pending.sourceId !== playerId) {
    throw new Error("Not your laser choice");
  }

  if (mode === "push" && !pending.canPush) {
    throw new Error("You cannot push without Force Beam");
  }
  if (mode === "pull" && !pending.canPull) {
    throw new Error("You cannot pull without Tractor Beam");
  }

  const queue = state.laserQueue;
  if (!queue || queue.length === 0) {
    throw new Error("Laser queue is empty");
  }

  const shot = queue[0]!;
  if (
    shot.sourceId !== pending.sourceId ||
    shot.targetId !== pending.targetId
  ) {
    throw new Error("Laser choice does not match queue");
  }

  const events: PhaseEvent[] = [];
  const applied = applyLaserShot(
    { ...state, pendingLaserChoice: null },
    shot,
    mode,
  );
  let current: GameState = {
    ...applied.state,
    laserQueue: queue.slice(1),
    pendingLaserChoice: null,
  };
  events.push(...applied.events);

  const cont = advanceLasers(current);
  current = cont.state;
  events.push(...cont.events);

  return { state: current, events, laserComplete: cont.laserComplete };
}

/**
 * Resolve all lasers with no interactive choices (tests / simple boards).
 * Shots that would need a choice are applied as damage.
 */
export function resolveLasers(state: GameState): {
  state: GameState;
  events: PhaseEvent[];
} {
  const events: PhaseEvent[] = [];
  let current: GameState = {
    ...state,
    laserQueue: null,
    pendingLaserChoice: null,
  };

  // Auto-damage path: temporarily strip choice flags by applying via plan+force damage
  const shots = planLaserShots(current);
  for (const shot of shots) {
    const applied = applyLaserShot(current, shot, "damage");
    current = applied.state;
    events.push(...applied.events);
  }

  return {
    state: { ...current, laserQueue: null, pendingLaserChoice: null },
    events,
  };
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
