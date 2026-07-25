/** Shared domain + wire types for Robo Rumble */

export type Direction = "N" | "E" | "S" | "W";

export type CardType =
  | "move1"
  | "move2"
  | "move3"
  | "backup"
  | "turnLeft"
  | "turnRight"
  | "uTurn";

export type OptionCardId =
  | "fasterProcessor"
  | "jetBoots"
  | "armorCoating"
  | "doubleBarreledLaser"
  | "forceBeam"
  | "tractorBeam";

/** Choice when Force/Tractor Beam can replace laser damage. */
export type LaserMode = "damage" | "push" | "pull";

export interface OptionCard {
  /** Unique instance id (deck / discard tracking) */
  uid: string;
  id: OptionCardId;
  /** Remaining prevented hits for Armor Coating */
  charges?: number;
}

export const OPTION_CARD_META: Record<
  OptionCardId,
  { name: string; description: string }
> = {
  fasterProcessor: {
    name: "Faster Processor",
    description: "Your priority for all cards is increased by 200.",
  },
  jetBoots: {
    name: "Jet Boots",
    description:
      "Jump over holes when passing them with Move 2 or Move 3. You still fall if you land in a hole or are pushed into one.",
  },
  armorCoating: {
    name: "Armor Coating",
    description:
      "The next 3 damage you take are prevented. Discard when the 3rd is prevented.",
  },
  doubleBarreledLaser: {
    name: "Double-Barreled Laser",
    description: "Your laser shoots 2 beams instead of 1, dealing double damage.",
  },
  forceBeam: {
    name: "Force Beam",
    description:
      "If your laser would hit another robot, you may instead push them 1 space away from you.",
  },
  tractorBeam: {
    name: "Tractor Beam",
    description:
      "If your laser would hit another robot, you may instead pull them 1 space toward you.",
  },
};

/** Mid-resolution prompt for Force/Tractor Beam. */
export interface PendingLaserChoice {
  sourceId: string;
  targetId: string;
  beams: number;
  canPush: boolean;
  canPull: boolean;
}

export interface Card {
  id: string;
  type: CardType;
  /** Priority 1–1000 for movement cards; rotates may be 0 */
  priority: number;
}

export interface Position {
  x: number;
  y: number;
}

/** Wall on the north or east edge of cell (x,y). Normalized storage. */
export interface Wall {
  x: number;
  y: number;
  dir: "N" | "E";
}

export interface BoardConfig {
  size: number;
  holes: Position[];
  walls: Wall[];
  repairStations: Position[];
}

export type GamePhase =
  | "lobby"
  | "chooseFacing"
  | "programming"
  | "resolving"
  | "gameOver";

export type ResolveStep =
  | "reveal"
  | "moves"
  | "rotates"
  | "lasers"
  | "repair"
  | "done";

export interface PublicPlayer {
  id: string;
  name: string;
  seat: number;
  position: Position | null;
  facing: Direction | null;
  damage: number;
  alive: boolean;
  optionCards: OptionCard[];
  /** Revealed registers only (null slots still hidden) */
  revealedProgram: (Card | null)[];
  programSubmitted: boolean;
  facingChosen: boolean;
  connected: boolean;
  /** Leading registers the player can program this round (rest stay locked). */
  unlockedRegisters: number;
}

export interface PublicGameState {
  roomCode: string;
  phase: GamePhase;
  resolveStep: ResolveStep | null;
  registerIndex: number;
  board: BoardConfig;
  players: PublicPlayer[];
  maxPlayers: number;
  hostId: string;
  winnerId: string | null;
  round: number;
  /** Set while waiting for a Force/Tractor Beam decision. */
  pendingLaserChoice: PendingLaserChoice | null;
}

export interface PrivateGameState {
  hand: Card[];
  /**
   * During programming: locked registers (from prior round) are filled;
   * unlocked registers are null until the player submits.
   * After submit: full 4-card program.
   */
  program: (Card | null)[];
  /** How many leading registers the player may set this round (0–4). */
  unlockedRegisters: number;
  /** Your facing while choosing (hidden from others until everyone locks). */
  myFacing: Direction | null;
}

/** Micro-events for client animation */
export type PhaseEvent =
  | { type: "reveal"; playerId: string; registerIndex: number; card: Card }
  | {
      type: "move";
      playerId: string;
      from: Position;
      to: Position;
      /** Squares traveled (for animation duration) */
      distance: number;
      pushed?: { playerId: string; from: Position; to: Position }[];
    }
  | { type: "rotate"; playerId: string; facing: Direction }
  | { type: "laser"; targetId: string; sourceIds: string[]; damageTaken: number }
  | {
      type: "laserPush";
      sourceId: string;
      targetId: string;
      from: Position;
      to: Position;
    }
  | {
      type: "laserPull";
      sourceId: string;
      targetId: string;
      from: Position;
      to: Position;
    }
  | {
      type: "armorAbsorb";
      playerId: string;
      optionUid: string;
      prevented: number;
      chargesLeft: number;
    }
  | { type: "optionGained"; playerId: string; option: OptionCard }
  | { type: "optionDiscarded"; playerId: string; option: OptionCard }
  | { type: "repair"; playerId: string; damageAfter: number }
  | { type: "death"; playerId: string; reason: "hole" | "edge" | "pushed" }
  | { type: "blocked"; playerId: string; position: Position }
  | { type: "registerComplete"; registerIndex: number }
  | { type: "roundComplete"; round: number }
  | { type: "gameOver"; winnerId: string | null };

// --- Socket protocol ---

export const SERVER_EVENTS = {
  ROOM_STATE: "room:state",
  GAME_PRIVATE: "game:private",
  PHASE_EVENTS: "game:phaseEvents",
  ERROR: "error",
} as const;

export const CLIENT_EVENTS = {
  ROOM_CREATE: "room:create",
  ROOM_JOIN: "room:join",
  ROOM_START: "room:start",
  ROOM_RESHUFFLE: "room:reshuffle",
  GAME_CHOOSE_FACING: "game:chooseFacing",
  GAME_SUBMIT_PROGRAM: "game:submitProgram",
  GAME_RESOLVE_LASER_CHOICE: "game:resolveLaserChoice",
  GAME_RECONNECT: "game:reconnect",
} as const;

/** Emitted when a round resolves — clients animate from startState through events */
export interface PhaseEventsPayload {
  events: PhaseEvent[];
  startState: PublicGameState;
  /** True when continuing after a mid-resolve pause (e.g. laser choice). */
  resume?: boolean;
}

export interface RoomCreatePayload {
  name: string;
  maxPlayers?: number;
  boardSize?: number;
}

export interface RoomJoinPayload {
  code: string;
  name: string;
}

export interface ChooseFacingPayload {
  facing: Direction;
}

export interface SubmitProgramPayload {
  /** Card ids from hand, length 4 */
  cardIds: string[];
}

export interface ResolveLaserChoicePayload {
  mode: LaserMode;
}

export interface ReconnectPayload {
  roomCode: string;
  playerId: string;
  token: string;
}

export interface RoomCreateResult {
  roomCode: string;
  playerId: string;
  token: string;
}

export interface RoomJoinResult {
  roomCode: string;
  playerId: string;
  token: string;
}
