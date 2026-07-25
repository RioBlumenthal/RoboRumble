import type { Card, Direction, LaserMode, PhaseEvent } from "@robo-rumble/shared";
import { rotateLeft, rotateRight, uTurn } from "./board.js";
import { isMovementCard, isRotateCard, moveSteps } from "./cards.js";
import {
  advanceLasers,
  answerLaserChoice,
  resolveRepair,
} from "./combat.js";
import { moveRobot } from "./movement.js";
import { effectivePriority } from "./options.js";
import {
  awardRepairOptions,
  beginRound,
  checkWinner,
  type GameState,
  type ResolveResult,
} from "./state.js";

/**
 * Advance one resolution micro-step. Call repeatedly until phase leaves "resolving"
 * or returns to programming / gameOver / waits on pendingLaserChoice.
 */
export function advanceResolution(state: GameState): ResolveResult {
  if (state.phase !== "resolving" || !state.resolveStep) {
    return { state, events: [] };
  }

  // Paused for Force/Tractor Beam decision
  if (state.pendingLaserChoice) {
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

/** Run steps until register boundary, game over, programming, or laser choice pause. */
export function resolveFullRegister(state: GameState): ResolveResult {
  const events: PhaseEvent[] = [];
  let current = state;
  const guard = 50;
  for (let i = 0; i < guard; i++) {
    if (current.phase !== "resolving") break;
    if (current.pendingLaserChoice) break;
    const before = current.resolveStep;
    const result = advanceResolution(current);
    current = result.state;
    events.push(...result.events);
    if (current.pendingLaserChoice) break;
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

/**
 * Resolve the round until complete, game over, or a Force/Tractor Beam choice is needed.
 */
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
          laserQueue: null,
          pendingLaserChoice: null,
        };

  // Resuming mid-register (e.g. after laser choice) — don't reset the register
  const resuming =
    current.pendingLaserChoice != null ||
    current.laserQueue != null ||
    (current.resolveStep !== "reveal" && current.resolveStep !== null);

  if (!resuming) {
    for (let reg = 0; reg < 4; reg++) {
      if (current.phase === "gameOver") break;
      if (current.phase !== "resolving") break;
      if (current.pendingLaserChoice) break;

      current = {
        ...current,
        registerIndex: reg,
        resolveStep: "reveal",
        resolvedRegister: {},
        laserQueue: null,
        pendingLaserChoice: null,
      };
      const result = resolveFullRegister(current);
      current = result.state;
      events.push(...result.events);
      if (current.phase === "gameOver") break;
      if (current.pendingLaserChoice) break;

      if (current.phase === "resolving" && current.resolveStep === "done") {
        const next = advanceResolution(current);
        current = next.state;
        events.push(...next.events);
      }
      if (current.pendingLaserChoice) break;
      if (current.phase === "gameOver" || current.phase === "programming") break;
    }
    return { state: current, events };
  }

  // Continue from current step / laser queue
  const result = resolveFullRegister(current);
  current = result.state;
  events.push(...result.events);
  if (current.pendingLaserChoice || current.phase === "gameOver") {
    return { state: current, events };
  }

  if (current.phase === "resolving" && current.resolveStep === "done") {
    const next = advanceResolution(current);
    current = next.state;
    events.push(...next.events);
  }

  // Finish remaining registers if we advanced past the current one
  while (
    current.phase === "resolving" &&
    !current.pendingLaserChoice &&
    current.resolveStep === "reveal"
  ) {
    const more = resolveFullRegister(current);
    current = more.state;
    events.push(...more.events);
    if (current.pendingLaserChoice || current.phase === "gameOver") break;

    if (current.phase === "resolving" && current.resolveStep === "done") {
      const next = advanceResolution(current);
      current = next.state;
      events.push(...next.events);
    }
    if (current.phase === "gameOver" || current.phase === "programming") break;
    if (current.pendingLaserChoice) break;
  }

  return { state: current, events };
}

/** Apply a Force/Tractor Beam choice and continue resolving. */
export function resolveLaserChoice(
  state: GameState,
  playerId: string,
  mode: LaserMode,
): ResolveResult {
  if (state.phase !== "resolving" || state.resolveStep !== "lasers") {
    throw new Error("Not resolving lasers");
  }

  const answered = answerLaserChoice(state, playerId, mode);
  const events: PhaseEvent[] = [...answered.events];
  let current = answered.state;

  // Another Force/Tractor shot is waiting — pause again
  if (current.pendingLaserChoice) {
    return { state: current, events };
  }

  if (answered.laserComplete) {
    current = checkWinner(current);
    if (current.phase === "gameOver") {
      events.push({ type: "gameOver", winnerId: current.winnerId });
      return {
        state: {
          ...current,
          laserQueue: null,
          pendingLaserChoice: null,
        },
        events,
      };
    }
    current = {
      ...current,
      resolveStep: "repair",
      laserQueue: null,
      pendingLaserChoice: null,
    };
  }

  const cont = resolveEntireRound(current);
  events.push(...cont.events);
  return { state: cont.state, events };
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
    state: {
      ...state,
      resolveStep: "moves",
      resolvedRegister,
      laserQueue: null,
      pendingLaserChoice: null,
    },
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
      return {
        playerId: p.id,
        card,
        priority: effectivePriority(card.priority, p),
      };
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
    state: {
      ...state,
      players,
      resolveStep: "lasers",
      laserQueue: null,
      pendingLaserChoice: null,
    },
    events,
  };
}

function doLasers(state: GameState): ResolveResult {
  const { state: after, events, laserComplete } = advanceLasers(state);
  if (!laserComplete) {
    // Waiting on Force/Tractor Beam choice
    return { state: after, events };
  }

  let next = checkWinner(after);
  if (next.phase === "gameOver") {
    events.push({ type: "gameOver", winnerId: next.winnerId });
    return { state: next, events };
  }
  return {
    state: {
      ...next,
      resolveStep: "repair",
      laserQueue: null,
      pendingLaserChoice: null,
    },
    events,
  };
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
        laserQueue: null,
        pendingLaserChoice: null,
      },
      events,
    };
  }

  events.push({ type: "roundComplete", round: state.round });

  // End of full round on a Repair Station → gain an Option Card
  const awarded = awardRepairOptions(state);
  let next: GameState = awarded.state;
  events.push(...awarded.events);

  // Keep program cards so beginRound can lock trailing registers; it discards unlocked ones.
  const players = next.players.map((p) => ({
    ...p,
    programSubmitted: false,
    hand: [],
  }));

  next = {
    ...next,
    players,
    resolveStep: null,
    registerIndex: 0,
    resolvedRegister: {},
    laserQueue: null,
    pendingLaserChoice: null,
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
