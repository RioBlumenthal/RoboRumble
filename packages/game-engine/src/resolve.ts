import type { Card, Direction, PhaseEvent } from "@robo-rumble/shared";
import { rotateLeft, rotateRight, uTurn } from "./board.js";
import { isMovementCard, isRotateCard, moveSteps } from "./cards.js";
import { resolveLasers, resolveRepair } from "./combat.js";
import { moveRobot } from "./movement.js";
import {
  beginRound,
  checkWinner,
  type GameState,
  type ResolveResult,
} from "./state.js";

/**
 * Advance one resolution micro-step. Call repeatedly until phase leaves "resolving"
 * or returns to programming / gameOver.
 */
export function advanceResolution(state: GameState): ResolveResult {
  if (state.phase !== "resolving" || !state.resolveStep) {
    return { state, events: [] };
  }

  switch (state.resolveStep) {
    case "reveal":
      return doReveal(state);
    case "moves":
      return doMoves(state);
    case "rotates":
      return doRotates(state);
    case "lasers":
      return doLasers(state);
    case "repair":
      return doRepair(state);
    case "done":
      return doNextRegister(state);
    default:
      return { state, events: [] };
  }
}

/** Run all steps for the current register until registerComplete / round / game over */
export function resolveFullRegister(state: GameState): ResolveResult {
  const events: PhaseEvent[] = [];
  let current = state;
  const guard = 50;
  for (let i = 0; i < guard; i++) {
    if (current.phase !== "resolving") break;
    const before = current.resolveStep;
    const result = advanceResolution(current);
    current = result.state;
    events.push(...result.events);
    if (
      result.events.some(
        (e) =>
          e.type === "registerComplete" ||
          e.type === "roundComplete" ||
          e.type === "gameOver",
      )
    ) {
      break;
    }
    if (before === current.resolveStep && result.events.length === 0) break;
  }
  return { state: current, events };
}

/** Resolve all 4 registers of the round (used by server after all programs in) */
export function resolveEntireRound(state: GameState): ResolveResult {
  const events: PhaseEvent[] = [];
  let current =
    state.phase === "resolving"
      ? state
      : {
          ...state,
          phase: "resolving" as const,
          resolveStep: "reveal" as const,
          registerIndex: 0,
        };

  for (let reg = 0; reg < 4; reg++) {
    if (current.phase === "gameOver") break;
    if (current.phase !== "resolving") break;
    current = {
      ...current,
      registerIndex: reg,
      resolveStep: "reveal",
      resolvedRegister: {},
    };
    const result = resolveFullRegister(current);
    current = result.state;
    events.push(...result.events);
    if (current.phase === "gameOver") break;

    if (current.phase === "resolving" && current.resolveStep === "done") {
      const next = advanceResolution(current);
      current = next.state;
      events.push(...next.events);
    }
    if (current.phase === "gameOver" || current.phase === "programming") break;
  }
  return { state: current, events };
}

function doReveal(state: GameState): ResolveResult {
  const events: PhaseEvent[] = [];
  const ri = state.registerIndex;
  const resolvedRegister: Record<string, Card | null> = {};

  for (const p of state.players) {
    if (!p.alive) {
      resolvedRegister[p.id] = null;
      continue;
    }
    const card = p.program[ri] ?? null;
    resolvedRegister[p.id] = card;
    if (card) {
      events.push({
        type: "reveal",
        playerId: p.id,
        registerIndex: ri,
        card,
      });
    }
  }

  return {
    state: { ...state, resolveStep: "moves", resolvedRegister },
    events,
  };
}

function doMoves(state: GameState): ResolveResult {
  const events: PhaseEvent[] = [];
  const ri = state.registerIndex;

  const movers = state.players
    .filter((p) => {
      if (!p.alive) return false;
      const card = state.resolvedRegister[p.id] ?? p.program[ri];
      return card && isMovementCard(card.type);
    })
    .map((p) => {
      const card = (state.resolvedRegister[p.id] ?? p.program[ri])!;
      return { playerId: p.id, card, priority: card.priority };
    })
    .sort((a, b) => b.priority - a.priority);

  let current = state;
  for (const m of movers) {
    const p = current.players.find((x) => x.id === m.playerId);
    if (!p?.alive) continue;
    const steps = moveSteps(m.card.type);
    const result = moveRobot(current, m.playerId, steps);
    current = result.state;
    events.push(...result.events);
    current = checkWinner(current);
    if (current.phase === "gameOver") {
      events.push({ type: "gameOver", winnerId: current.winnerId });
      return { state: current, events };
    }
  }

  return {
    state: { ...current, resolveStep: "rotates" },
    events,
  };
}

function doRotates(state: GameState): ResolveResult {
  const events: PhaseEvent[] = [];
  const ri = state.registerIndex;

  const players = state.players.map((p) => {
    if (!p.alive || !p.facing) return p;
    const card = state.resolvedRegister[p.id] ?? p.program[ri];
    if (!card || !isRotateCard(card.type)) return p;

    let facing: Direction = p.facing;
    if (card.type === "turnLeft") facing = rotateLeft(facing);
    else if (card.type === "turnRight") facing = rotateRight(facing);
    else if (card.type === "uTurn") facing = uTurn(facing);

    events.push({ type: "rotate", playerId: p.id, facing });
    return { ...p, facing };
  });

  return {
    state: { ...state, players, resolveStep: "lasers" },
    events,
  };
}

function doLasers(state: GameState): ResolveResult {
  const { state: after, events } = resolveLasers(state);
  let next = checkWinner(after);
  if (next.phase === "gameOver") {
    events.push({ type: "gameOver", winnerId: next.winnerId });
    return { state: next, events };
  }
  return { state: { ...next, resolveStep: "repair" }, events };
}

function doRepair(state: GameState): ResolveResult {
  const { state: after, events } = resolveRepair(state);
  events.push({ type: "registerComplete", registerIndex: state.registerIndex });
  return { state: { ...after, resolveStep: "done" }, events };
}

function doNextRegister(state: GameState): ResolveResult {
  const events: PhaseEvent[] = [];
  if (state.registerIndex < 3) {
    return {
      state: {
        ...state,
        registerIndex: state.registerIndex + 1,
        resolveStep: "reveal",
        resolvedRegister: {},
      },
      events,
    };
  }

  events.push({ type: "roundComplete", round: state.round });
  // Keep program cards so beginRound can lock trailing registers; it discards unlocked ones.
  const players = state.players.map((p) => ({
    ...p,
    programSubmitted: false,
    hand: [],
  }));

  let next: GameState = {
    ...state,
    players,
    resolveStep: null,
    registerIndex: 0,
    resolvedRegister: {},
  };

  next = checkWinner(next);
  if (next.phase === "gameOver") {
    events.push({ type: "gameOver", winnerId: next.winnerId });
    return { state: next, events };
  }

  next = beginRound(next);
  // Everyone may be auto-locked (0 unlocked registers) — keep resolving the new round
  if (next.phase === "resolving") {
    const cont = resolveEntireRound(next);
    events.push(...cont.events);
    return { state: cont.state, events };
  }
  return { state: next, events };
}
