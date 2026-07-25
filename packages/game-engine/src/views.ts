import type {
  Card,
  Direction,
  PrivateGameState,
  PublicGameState,
  PublicPlayer,
} from "@robo-rumble/shared";
import { unlockedRegisterCount, type EnginePlayer, type GameState } from "./state.js";

function toPublicPlayer(
  p: EnginePlayer,
  registerIndex: number,
  phase: string,
  hideFacing: boolean,
): PublicPlayer {
  const revealedProgram: (Card | null)[] = [null, null, null, null];
  if (phase === "resolving" || phase === "gameOver") {
    for (let i = 0; i <= registerIndex && i < 4; i++) {
      revealedProgram[i] = p.program[i];
    }
  }
  if (phase === "resolving") {
    for (let i = registerIndex + 1; i < 4; i++) {
      revealedProgram[i] = null;
    }
  }

  return {
    id: p.id,
    name: p.name,
    seat: p.seat,
    position: p.position,
    // Secret simultaneous facing: hide until all have chosen
    facing: hideFacing ? null : p.facing,
    damage: p.damage,
    alive: p.alive,
    optionCards: p.optionCards,
    revealedProgram,
    programSubmitted: p.programSubmitted,
    facingChosen: p.facingChosen,
    connected: p.connected,
    unlockedRegisters: unlockedRegisterCount(p.damage),
  };
}

export function toPublicState(state: GameState): PublicGameState {
  const hideFacing = state.phase === "chooseFacing";
  return {
    roomCode: state.roomCode,
    phase: state.phase,
    resolveStep: state.resolveStep,
    registerIndex: state.registerIndex,
    board: state.board,
    players: state.players.map((p) =>
      toPublicPlayer(p, state.registerIndex, state.phase, hideFacing),
    ),
    maxPlayers: state.maxPlayers,
    hostId: state.hostId,
    winnerId: state.winnerId,
    round: state.round,
    pendingLaserChoice: state.pendingLaserChoice,
  };
}

export function toPrivateState(state: GameState, playerId: string): PrivateGameState {
  const p = state.players.find((x) => x.id === playerId);
  if (!p) {
    return {
      hand: [],
      program: [null, null, null, null],
      unlockedRegisters: 4,
      myFacing: null,
    };
  }
  const unlocked = unlockedRegisterCount(p.damage);
  return {
    hand: p.hand,
    program: p.program,
    unlockedRegisters: unlocked,
    myFacing: p.facing,
  };
}

/** In-bounds adjacent cells a robot can face toward (not off the board). */
export function facingTargets(
  position: { x: number; y: number },
  size: number,
): { x: number; y: number; facing: Direction }[] {
  const opts: { x: number; y: number; facing: Direction }[] = [
    { x: position.x, y: position.y - 1, facing: "N" },
    { x: position.x + 1, y: position.y, facing: "E" },
    { x: position.x, y: position.y + 1, facing: "S" },
    { x: position.x - 1, y: position.y, facing: "W" },
  ];
  return opts.filter((o) => o.x >= 0 && o.y >= 0 && o.x < size && o.y < size);
}
