import type {
  BoardConfig,
  Card,
  Direction,
  GamePhase,
  OptionCard,
  PendingLaserChoice,
  PhaseEvent,
  Position,
  ResolveStep,
} from "@robo-rumble/shared";
import { cellKey, cornerSpawns, generateRandomBoard, wallKey } from "./board.js";
import { createDeck, createRng, drawCard, type Rng } from "./cards.js";
import { drawOption, optionDeckForSeed } from "./options.js";

/** Registers a player may fill this round; remaining keep last program. */
export function unlockedRegisterCount(damage: number): number {
  return Math.min(4, Math.max(0, 8 - damage));
}

export interface EnginePlayer {
  id: string;
  name: string;
  seat: number;
  position: Position | null;
  facing: Direction | null;
  damage: number;
  alive: boolean;
  optionCards: OptionCard[];
  hand: Card[];
  /** Length 4 once submitted */
  program: (Card | null)[];
  programSubmitted: boolean;
  facingChosen: boolean;
  connected: boolean;
  token: string;
}

/** Planned laser shot (LOS computed at start of laser step). */
export interface LaserShot {
  sourceId: string;
  targetId: string;
  beams: number;
  seat: number;
  canPush: boolean;
  canPull: boolean;
}

export interface GameState {
  roomCode: string;
  phase: GamePhase;
  resolveStep: ResolveStep | null;
  registerIndex: number;
  round: number;
  board: BoardConfig;
  wallSet: Set<string>;
  holeSet: Set<string>;
  players: EnginePlayer[];
  maxPlayers: number;
  hostId: string;
  winnerId: string | null;
  deck: Card[];
  discard: Card[];
  optionDeck: OptionCard[];
  optionDiscard: OptionCard[];
  seed: number;
  /** Cards for this register keyed by player id */
  resolvedRegister: Record<string, Card | null>;
  /** Remaining laser shots for this register (null = not started). */
  laserQueue: LaserShot[] | null;
  /** Waiting for Force/Tractor Beam decision. */
  pendingLaserChoice: PendingLaserChoice | null;
}

export function buildSets(board: BoardConfig): {
  wallSet: Set<string>;
  holeSet: Set<string>;
} {
  return {
    wallSet: new Set(board.walls.map(wallKey)),
    holeSet: new Set(board.holes.map(cellKey)),
  };
}

export function createLobbyState(opts: {
  roomCode: string;
  hostId: string;
  hostName: string;
  hostToken: string;
  maxPlayers?: number;
  boardSize?: number;
  seed?: number;
}): GameState {
  const size = opts.boardSize ?? 9;
  const seed = opts.seed ?? Date.now();
  const board = generateRandomBoard(size, createRng(seed));
  const { wallSet, holeSet } = buildSets(board);

  const host: EnginePlayer = {
    id: opts.hostId,
    name: opts.hostName,
    seat: 0,
    position: null,
    facing: null,
    damage: 0,
    alive: true,
    optionCards: [],
    hand: [],
    program: [null, null, null, null],
    programSubmitted: false,
    facingChosen: false,
    connected: true,
    token: opts.hostToken,
  };

  return {
    roomCode: opts.roomCode,
    phase: "lobby",
    resolveStep: null,
    registerIndex: 0,
    round: 0,
    board,
    wallSet,
    holeSet,
    players: [host],
    maxPlayers: opts.maxPlayers ?? 4,
    hostId: opts.hostId,
    winnerId: null,
    deck: [],
    discard: [],
    optionDeck: [],
    optionDiscard: [],
    seed,
    resolvedRegister: {},
    laserQueue: null,
    pendingLaserChoice: null,
  };
}

export function addPlayer(
  state: GameState,
  player: { id: string; name: string; token: string },
): GameState {
  if (state.phase !== "lobby") {
    throw new Error("Game already started");
  }
  if (state.players.length >= state.maxPlayers) {
    throw new Error("Room is full");
  }
  if (state.players.some((p) => p.name === player.name)) {
    throw new Error("Name already taken");
  }
  const seat = state.players.length;
  const next: EnginePlayer = {
    id: player.id,
    name: player.name,
    seat,
    position: null,
    facing: null,
    damage: 0,
    alive: true,
    optionCards: [],
    hand: [],
    program: [null, null, null, null],
    programSubmitted: false,
    facingChosen: false,
    connected: true,
    token: player.token,
  };
  return { ...state, players: [...state.players, next] };
}

export function reshuffleBoard(state: GameState, seedBump = Date.now()): GameState {
  if (state.phase !== "lobby") {
    throw new Error("Can only reshuffle in lobby");
  }
  const seed = (state.seed ^ seedBump) >>> 0;
  const board = generateRandomBoard(state.board.size, createRng(seed));
  const { wallSet, holeSet } = buildSets(board);
  return { ...state, board, wallSet, holeSet, seed };
}

export function startGame(state: GameState): GameState {
  if (state.phase !== "lobby") throw new Error("Already started");
  if (state.players.length < 2) throw new Error("Need at least 2 players");

  const spawns = cornerSpawns(state.board.size);
  const rng = createRng(state.seed ^ 0x51a77);
  let optionDeck = optionDeckForSeed(state.seed);
  let optionDiscard: OptionCard[] = [];

  const players = state.players.map((p, i) => {
    const drawn = drawOption(optionDeck, optionDiscard, rng);
    optionDeck = drawn.deck;
    optionDiscard = drawn.discard;
    const optionCards = drawn.card ? [drawn.card] : [];
    return {
      ...p,
      position: spawns[i]!,
      facing: null,
      facingChosen: false,
      damage: 0,
      alive: true,
      optionCards,
      hand: [],
      program: [null, null, null, null] as (Card | null)[],
      programSubmitted: false,
    };
  });

  return {
    ...state,
    phase: "chooseFacing",
    resolveStep: null,
    registerIndex: 0,
    round: 0,
    players,
    winnerId: null,
    deck: [],
    discard: [],
    optionDeck,
    optionDiscard,
    resolvedRegister: {},
    laserQueue: null,
    pendingLaserChoice: null,
  };
}

/** Award one option to each alive player standing on a repair station. */
export function awardRepairOptions(state: GameState): {
  state: GameState;
  events: PhaseEvent[];
} {
  const events: PhaseEvent[] = [];
  const stations = new Set(state.board.repairStations.map(cellKey));
  const rng = createRng(state.seed + state.round * 7919 + 42);
  let optionDeck = [...state.optionDeck];
  let optionDiscard = [...state.optionDiscard];
  let players = state.players;

  for (const p of state.players) {
    if (!p.alive || !p.position) continue;
    if (!stations.has(cellKey(p.position))) continue;

    const drawn = drawOption(optionDeck, optionDiscard, rng);
    optionDeck = drawn.deck;
    optionDiscard = drawn.discard;
    if (!drawn.card) continue;

    const option = drawn.card;
    events.push({ type: "optionGained", playerId: p.id, option });
    players = players.map((pl) =>
      pl.id === p.id
        ? { ...pl, optionCards: [...pl.optionCards, option] }
        : pl,
    );
  }

  return {
    state: { ...state, players, optionDeck, optionDiscard },
    events,
  };
}

export function chooseFacing(
  state: GameState,
  playerId: string,
  facing: Direction,
): GameState {
  if (state.phase !== "chooseFacing") throw new Error("Not choosing facing");
  const players = state.players.map((p) =>
    p.id === playerId ? { ...p, facing, facingChosen: true } : p,
  );
  let next: GameState = { ...state, players };

  if (players.every((p) => p.facingChosen)) {
    next = beginRound(next);
  }
  return next;
}

export function beginRound(state: GameState): GameState {
  const rng = createRng(state.seed + state.round * 9973 + 17);
  let deck = createDeck(rng);
  let discard: Card[] = [...state.discard];
  const players = state.players.map((p) => {
    if (!p.alive) {
      return {
        ...p,
        hand: [],
        program: [null, null, null, null] as (Card | null)[],
        programSubmitted: true,
      };
    }

    const unlocked = unlockedRegisterCount(p.damage);
    const dealCount = Math.max(0, 8 - p.damage);
    const nextProgram: (Card | null)[] = [null, null, null, null];

    // Discard cards from registers that are unlocked (being reprogrammed)
    for (let i = 0; i < unlocked; i++) {
      const prev = p.program[i];
      if (prev) discard.push(prev);
    }
    // Keep locked registers from the previous program
    for (let i = unlocked; i < 4; i++) {
      nextProgram[i] = p.program[i] ?? null;
    }

    const hand: Card[] = [];
    for (let i = 0; i < dealCount; i++) {
      const drawn = drawCard(deck, discard, rng);
      hand.push(drawn.card);
      deck = drawn.deck;
      discard = drawn.discard;
    }

    return {
      ...p,
      hand,
      program: nextProgram,
      programSubmitted: unlocked === 0, // nothing to program — auto-ready
    };
  });

  return maybeAutoResolve({
    ...state,
    phase: "programming",
    resolveStep: null,
    registerIndex: 0,
    round: state.round + 1,
    deck,
    discard,
    players,
    resolvedRegister: {},
    laserQueue: null,
    pendingLaserChoice: null,
  });
}

function maybeAutoResolve(state: GameState): GameState {
  const alive = state.players.filter((p) => p.alive);
  if (
    state.phase === "programming" &&
    alive.length > 0 &&
    alive.every((p) => p.programSubmitted)
  ) {
    return {
      ...state,
      phase: "resolving",
      resolveStep: "reveal",
      registerIndex: 0,
    };
  }
  return state;
}

export function submitProgram(
  state: GameState,
  playerId: string,
  cardIds: string[],
): GameState {
  if (state.phase !== "programming") throw new Error("Not programming");

  const player = state.players.find((p) => p.id === playerId);
  if (!player) throw new Error("Player not found");
  if (!player.alive) throw new Error("Player is dead");
  if (player.programSubmitted) throw new Error("Already submitted");

  const unlocked = unlockedRegisterCount(player.damage);
  if (cardIds.length !== unlocked) {
    throw new Error(`Program must be ${unlocked} card(s) for unlocked registers`);
  }

  const handById = new Map(player.hand.map((c) => [c.id, c]));
  const chosen: Card[] = [];
  const used = new Set<string>();
  for (const id of cardIds) {
    if (used.has(id)) throw new Error("Duplicate card in program");
    const card = handById.get(id);
    if (!card) throw new Error("Card not in hand");
    used.add(id);
    chosen.push(card);
  }

  const program: (Card | null)[] = [null, null, null, null];
  for (let i = 0; i < unlocked; i++) {
    program[i] = chosen[i]!;
  }
  for (let i = unlocked; i < 4; i++) {
    const locked = player.program[i];
    if (!locked) throw new Error("Locked register is empty");
    program[i] = locked;
  }

  const discarded = player.hand.filter((c) => !used.has(c.id));
  const players = state.players.map((p) =>
    p.id === playerId
      ? {
          ...p,
          program,
          hand: [],
          programSubmitted: true,
        }
      : p,
  );

  let next: GameState = {
    ...state,
    players,
    discard: [...state.discard, ...discarded],
  };

  const alive = next.players.filter((p) => p.alive);
  if (alive.every((p) => p.programSubmitted)) {
    next = {
      ...next,
      phase: "resolving",
      resolveStep: "reveal",
      registerIndex: 0,
    };
  }
  return next;
}

export function getRng(state: GameState): Rng {
  return createRng(state.seed + state.round * 10007 + state.registerIndex * 13);
}

export type ResolveResult = { state: GameState; events: PhaseEvent[] };

export function checkWinner(state: GameState): GameState {
  const alive = state.players.filter((p) => p.alive);
  if (alive.length <= 1) {
    return {
      ...state,
      phase: "gameOver",
      resolveStep: null,
      winnerId: alive[0]?.id ?? null,
      laserQueue: null,
      pendingLaserChoice: null,
    };
  }
  return state;
}
