import type {
  Direction,
  PhaseEvent,
  PublicGameState,
  PublicPlayer,
} from "@robo-rumble/shared";

const DIR_DEG: Record<Direction, number> = {
  N: 0,
  E: 90,
  S: 180,
  W: 270,
};

export function facingToDeg(facing: Direction | null | undefined): number {
  if (!facing) return 0;
  return DIR_DEG[facing];
}

/** Shortest-path adjustment so CSS rotation animates smoothly (±90 / ±180). */
export function nextRotationDeg(current: number, facing: Direction): number {
  const target = DIR_DEG[facing];
  let delta = ((target - (current % 360)) + 540) % 360 - 180;
  if (delta === -180) delta = 180;
  return current + delta;
}

const MS_PER_SQUARE = 520;

export function eventDelayMs(e: PhaseEvent): number {
  switch (e.type) {
    case "reveal":
      return 900;
    case "move":
      return Math.max(MS_PER_SQUARE, e.distance * MS_PER_SQUARE) + 200;
    case "rotate":
      return 850;
    case "laser":
      return 1200;
    case "laserPush":
    case "laserPull":
      return MS_PER_SQUARE + 200;
    case "armorAbsorb":
      return 600;
    case "optionGained":
    case "optionDiscarded":
      return 800;
    case "repair":
      return 750;
    case "death":
      return 900;
    case "blocked":
      return 650;
    case "registerComplete":
      return 1400;
    case "roundComplete":
      return 1500;
    case "gameOver":
      return 1800;
    default:
      return 700;
  }
}

export function moveTransitionMs(e: PhaseEvent | null): number | undefined {
  if (!e || e.type !== "move") return undefined;
  return Math.max(MS_PER_SQUARE, e.distance * MS_PER_SQUARE);
}

function mapPlayer(
  players: PublicPlayer[],
  id: string,
  fn: (p: PublicPlayer) => PublicPlayer,
): PublicPlayer[] {
  return players.map((p) => (p.id === id ? fn(p) : p));
}

export function applyPhaseEvent(
  state: PublicGameState,
  event: PhaseEvent,
): PublicGameState {
  switch (event.type) {
    case "reveal": {
      return {
        ...state,
        phase: "resolving",
        registerIndex: event.registerIndex,
        players: mapPlayer(state.players, event.playerId, (p) => {
          const revealed = [...p.revealedProgram] as (typeof p.revealedProgram);
          revealed[event.registerIndex] = event.card;
          return { ...p, revealedProgram: revealed };
        }),
      };
    }
    case "move": {
      let players = mapPlayer(state.players, event.playerId, (p) => ({
        ...p,
        position: event.to,
      }));
      if (event.pushed) {
        for (const push of event.pushed) {
          players = mapPlayer(players, push.playerId, (p) => ({
            ...p,
            position: push.to,
          }));
        }
      }
      return { ...state, phase: "resolving", players };
    }
    case "rotate":
      return {
        ...state,
        phase: "resolving",
        players: mapPlayer(state.players, event.playerId, (p) => ({
          ...p,
          facing: event.facing,
        })),
      };
    case "laser":
      return {
        ...state,
        phase: "resolving",
        players: mapPlayer(state.players, event.targetId, (p) => ({
          ...p,
          damage: p.damage + event.damageTaken,
        })),
      };
    case "laserPush":
    case "laserPull":
      return {
        ...state,
        phase: "resolving",
        players: mapPlayer(state.players, event.targetId, (p) => ({
          ...p,
          position: event.to,
        })),
      };
    case "armorAbsorb":
      return {
        ...state,
        phase: "resolving",
        players: mapPlayer(state.players, event.playerId, (p) => ({
          ...p,
          optionCards: p.optionCards.map((c) =>
            c.uid === event.optionUid
              ? { ...c, charges: event.chargesLeft }
              : c,
          ),
        })),
      };
    case "optionGained":
      return {
        ...state,
        players: mapPlayer(state.players, event.playerId, (p) => ({
          ...p,
          optionCards: [...p.optionCards, event.option],
        })),
      };
    case "optionDiscarded":
      return {
        ...state,
        players: mapPlayer(state.players, event.playerId, (p) => ({
          ...p,
          optionCards: p.optionCards.filter((c) => c.uid !== event.option.uid),
        })),
      };
    case "repair":
      return {
        ...state,
        phase: "resolving",
        players: mapPlayer(state.players, event.playerId, (p) => ({
          ...p,
          damage: event.damageAfter,
        })),
      };
    case "death":
      return {
        ...state,
        phase: "resolving",
        players: mapPlayer(state.players, event.playerId, (p) => ({
          ...p,
          alive: false,
          position: null,
        })),
      };
    case "blocked":
      return { ...state, phase: "resolving" };
    case "registerComplete":
      return {
        ...state,
        phase: "resolving",
        registerIndex: event.registerIndex,
      };
    case "roundComplete":
      return { ...state, round: event.round };
    case "gameOver":
      return {
        ...state,
        phase: "gameOver",
        winnerId: event.winnerId,
      };
    default:
      return state;
  }
}
