import type { Direction, PhaseEvent, Position } from "@robo-rumble/shared";
import {
  addPos,
  delta,
  hasWallBetween,
  inBounds,
  cellKey,
  opposite,
} from "./board.js";
import type { EnginePlayer, GameState } from "./state.js";

export interface MoveStepResult {
  state: GameState;
  events: PhaseEvent[];
}

type StepOutcome =
  | { kind: "blocked"; position: Position }
  | {
      kind: "moved";
      from: Position;
      to: Position;
      pushes: { playerId: string; from: Position; to: Position }[];
    }
  | {
      kind: "died";
      from: Position;
      to: Position | null;
      reason: "hole" | "edge" | "pushed";
      pushes: { playerId: string; from: Position; to: Position }[];
    };

function killPlayer(
  state: GameState,
  playerId: string,
): GameState {
  return {
    ...state,
    players: state.players.map((p) =>
      p.id === playerId
        ? { ...p, alive: false, position: null }
        : p,
    ),
  };
}

function isHole(state: GameState, pos: Position): boolean {
  return state.holeSet.has(cellKey(pos));
}

function playerAt(state: GameState, pos: Position): EnginePlayer | undefined {
  return state.players.find(
    (p) => p.alive && p.position && p.position.x === pos.x && p.position.y === pos.y,
  );
}

function stepOnceInternal(
  state: GameState,
  moverId: string,
  dir: Direction,
  opts?: { flyOverHole?: boolean },
): { state: GameState; outcome: StepOutcome } {
  const mover = state.players.find((p) => p.id === moverId);
  if (!mover || !mover.alive || !mover.position) {
    return {
      state,
      outcome: { kind: "blocked", position: mover?.position ?? { x: 0, y: 0 } },
    };
  }

  const from = mover.position;
  if (hasWallBetween(state.wallSet, from, dir)) {
    return { state, outcome: { kind: "blocked", position: from } };
  }

  const to = addPos(from, delta(dir));

  if (!inBounds(to, state.board.size)) {
    return {
      state: killPlayer(state, moverId),
      outcome: { kind: "died", from, to: null, reason: "edge", pushes: [] },
    };
  }

  if (isHole(state, to) && !opts?.flyOverHole) {
    let next = {
      ...state,
      players: state.players.map((p) =>
        p.id === moverId ? { ...p, position: to } : p,
      ),
    };
    next = killPlayer(next, moverId);
    return {
      state: next,
      outcome: { kind: "died", from, to, reason: "hole", pushes: [] },
    };
  }

  const occupant = playerAt(state, to);
  if (!occupant) {
    const next = {
      ...state,
      players: state.players.map((p) =>
        p.id === moverId ? { ...p, position: to } : p,
      ),
    };
    return { state: next, outcome: { kind: "moved", from, to, pushes: [] } };
  }

  // Cannot push a robot while flying over a hole square they occupy (impossible)
  // or stand on a hole with an occupant — normal push rules.
  const pushResult = pushChain(state, occupant.id, dir);
  if (!pushResult.pushed) {
    return { state: pushResult.state, outcome: { kind: "blocked", position: from } };
  }

  let next = pushResult.state;
  if (playerAt(next, to)) {
    return { state: next, outcome: { kind: "blocked", position: from } };
  }

  if (isHole(next, to) && !opts?.flyOverHole) {
    next = {
      ...next,
      players: next.players.map((p) =>
        p.id === moverId ? { ...p, position: to } : p,
      ),
    };
    next = killPlayer(next, moverId);
    return {
      state: next,
      outcome: {
        kind: "died",
        from,
        to,
        reason: "hole",
        pushes: pushResult.pushEvents,
      },
    };
  }

  next = {
    ...next,
    players: next.players.map((p) =>
      p.id === moverId ? { ...p, position: to } : p,
    ),
  };
  return {
    state: next,
    outcome: {
      kind: "moved",
      from,
      to,
      pushes: pushResult.pushEvents,
    },
  };
}

/** Public single-step helper (tests / tooling) */
export function stepOnce(
  state: GameState,
  moverId: string,
  dir: Direction,
): MoveStepResult {
  const { state: next, outcome } = stepOnceInternal(state, moverId, dir);
  const events: PhaseEvent[] = [];
  if (outcome.kind === "blocked") {
    events.push({ type: "blocked", playerId: moverId, position: outcome.position });
  } else if (outcome.kind === "moved") {
    events.push({
      type: "move",
      playerId: moverId,
      from: outcome.from,
      to: outcome.to,
      distance: 1,
      pushed: outcome.pushes.length ? outcome.pushes : undefined,
    });
  } else {
    if (outcome.to) {
      events.push({
        type: "move",
        playerId: moverId,
        from: outcome.from,
        to: outcome.to,
        distance: 1,
        pushed: outcome.pushes.length ? outcome.pushes : undefined,
      });
    }
    events.push({ type: "death", playerId: moverId, reason: outcome.reason });
  }
  return { state: next, events };
}

interface PushResult {
  state: GameState;
  pushed: boolean;
  pushEvents: { playerId: string; from: Position; to: Position }[];
}

function pushChain(
  state: GameState,
  targetId: string,
  dir: Direction,
): PushResult {
  const pushEvents: { playerId: string; from: Position; to: Position }[] = [];
  const target = state.players.find((p) => p.id === targetId);
  if (!target || !target.alive || !target.position) {
    return { state, pushed: true, pushEvents };
  }

  const from = target.position;
  if (hasWallBetween(state.wallSet, from, dir)) {
    return { state, pushed: false, pushEvents };
  }

  const to = addPos(from, delta(dir));

  if (!inBounds(to, state.board.size)) {
    const next = killPlayer(state, targetId);
    pushEvents.push({ playerId: targetId, from, to });
    return { state: next, pushed: true, pushEvents };
  }

  if (isHole(state, to)) {
    let next = {
      ...state,
      players: state.players.map((p) =>
        p.id === targetId ? { ...p, position: to } : p,
      ),
    };
    pushEvents.push({ playerId: targetId, from, to });
    next = killPlayer(next, targetId);
    return { state: next, pushed: true, pushEvents };
  }

  const nextOccupant = playerAt(state, to);
  if (nextOccupant) {
    const deeper = pushChain(state, nextOccupant.id, dir);
    if (!deeper.pushed) {
      return { state: deeper.state, pushed: false, pushEvents };
    }
    pushEvents.push(...deeper.pushEvents);
    state = deeper.state;
  }

  if (playerAt(state, to)) {
    return { state, pushed: false, pushEvents };
  }

  const next = {
    ...state,
    players: state.players.map((p) =>
      p.id === targetId ? { ...p, position: to } : p,
    ),
  };
  pushEvents.push({ playerId: targetId, from, to });
  return { state: next, pushed: true, pushEvents };
}

/**
 * Push a robot one square in a direction (Force/Tractor Beam).
 * Returns moved=false if blocked by a wall or failed push chain.
 */
export function pushInDirection(
  state: GameState,
  targetId: string,
  dir: Direction,
): {
  state: GameState;
  moved: boolean;
  to: Position | null;
} {
  const target = state.players.find((p) => p.id === targetId);
  if (!target?.alive || !target.position) {
    return { state, moved: false, to: null };
  }

  const result = pushChain(state, targetId, dir);
  if (!result.pushed) {
    return { state: result.state, moved: false, to: null };
  }

  const after = result.state.players.find((p) => p.id === targetId);
  const pushEv = result.pushEvents.find((e) => e.playerId === targetId);
  return {
    state: result.state,
    moved: true,
    to: after?.position ?? pushEv?.to ?? null,
  };
}

/**
 * Execute a multi-square move as one coalesced animation event.
 * With Jet Boots + Move 2/3, intermediate hole squares are flown over
 * (no fall); landing on a hole still kills.
 */
export function moveRobot(
  state: GameState,
  playerId: string,
  steps: number,
): MoveStepResult {
  const events: PhaseEvent[] = [];
  let current = state;
  const player = current.players.find((p) => p.id === playerId);
  if (!player || !player.alive || !player.facing || !player.position) {
    return { state: current, events };
  }

  const start = player.position;
  const dir: Direction =
    steps < 0 ? opposite(player.facing) : player.facing;
  const count = Math.abs(steps);
  const jetBoots =
    player.optionCards.some((c) => c.id === "jetBoots") && count >= 2;

  const pushes: { playerId: string; from: Position; to: Position }[] = [];
  let distance = 0;
  let died: { reason: "hole" | "edge" | "pushed" } | null = null;
  let end = start;

  for (let i = 0; i < count; i++) {
    const p = current.players.find((x) => x.id === playerId);
    if (!p?.alive) break;
    const isLastStep = i === count - 1;
    const flyOverHole = jetBoots && !isLastStep;
    const { state: next, outcome } = stepOnceInternal(current, playerId, dir, {
      flyOverHole,
    });
    current = next;

    if (outcome.kind === "blocked") {
      if (distance === 0) {
        events.push({
          type: "blocked",
          playerId,
          position: outcome.position,
        });
      }
      break;
    }

    if (outcome.kind === "moved") {
      distance += 1;
      end = outcome.to;
      pushes.push(...outcome.pushes);
      continue;
    }

    // died
    if (outcome.to) {
      distance += 1;
      end = outcome.to;
    }
    pushes.push(...outcome.pushes);
    died = { reason: outcome.reason };
    break;
  }

  if (distance > 0) {
    // Collapse push chains to final from→to per player for animation
    const pushMap = new Map<string, { from: Position; to: Position }>();
    for (const push of pushes) {
      const existing = pushMap.get(push.playerId);
      if (existing) {
        pushMap.set(push.playerId, { from: existing.from, to: push.to });
      } else {
        pushMap.set(push.playerId, { from: push.from, to: push.to });
      }
    }
    events.push({
      type: "move",
      playerId,
      from: start,
      to: end,
      distance,
      pushed:
        pushMap.size > 0
          ? [...pushMap.entries()].map(([id, v]) => ({
              playerId: id,
              from: v.from,
              to: v.to,
            }))
          : undefined,
    });
  }

  if (died) {
    events.push({ type: "death", playerId, reason: died.reason });
  }

  // Pushed robots who fell off / into holes during the chain are already dead
  // in state; emit death events for them if position null and they were in pushes
  for (const push of pushes) {
    const victim = current.players.find((p) => p.id === push.playerId);
    if (victim && !victim.alive) {
      if (!events.some((e) => e.type === "death" && e.playerId === push.playerId)) {
        events.push({
          type: "death",
          playerId: push.playerId,
          reason: "pushed",
        });
      }
    }
  }

  return { state: current, events };
}
