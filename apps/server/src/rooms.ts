import { randomBytes } from "node:crypto";
import {
  addPlayer,
  chooseFacing,
  createLobbyState,
  reshuffleBoard,
  resolveEntireRound,
  resolveLaserChoice,
  startGame,
  submitProgram,
  toPrivateState,
  toPublicState,
  type GameState,
} from "@robo-rumble/game-engine";
import type {
  Direction,
  LaserMode,
  PhaseEvent,
  PhaseEventsPayload,
  PrivateGameState,
  PublicGameState,
  RoomCreatePayload,
  RoomJoinPayload,
} from "@robo-rumble/shared";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateRoomCode(): string {
  let code = "";
  const bytes = randomBytes(5);
  for (let i = 0; i < 5; i++) {
    code += CODE_CHARS[bytes[i]! % CODE_CHARS.length];
  }
  return code;
}

export function generateToken(): string {
  return randomBytes(24).toString("hex");
}

export interface Room {
  state: GameState;
  /** socketId -> playerId */
  sockets: Map<string, string>;
}

export class RoomManager {
  private rooms = new Map<string, Room>();

  create(payload: RoomCreatePayload, playerId: string): {
    room: Room;
    token: string;
  } {
    let code = generateRoomCode();
    while (this.rooms.has(code)) code = generateRoomCode();

    const maxPlayers = Math.min(4, Math.max(2, payload.maxPlayers ?? 4));
    const boardSize = payload.boardSize ?? 9;
    const token = generateToken();

    const state = createLobbyState({
      roomCode: code,
      hostId: playerId,
      hostName: payload.name.trim() || "Host",
      hostToken: token,
      maxPlayers,
      boardSize,
    });

    const room: Room = { state, sockets: new Map() };
    this.rooms.set(code, room);
    return { room, token };
  }

  join(
    payload: RoomJoinPayload,
    playerId: string,
  ): { room: Room; token: string } {
    const code = payload.code.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) throw new Error("Room not found");

    const token = generateToken();
    room.state = addPlayer(room.state, {
      id: playerId,
      name: payload.name.trim() || "Player",
      token,
    });
    return { room, token };
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code.trim().toUpperCase());
  }

  bindSocket(room: Room, socketId: string, playerId: string): void {
    room.sockets.set(socketId, playerId);
    room.state = {
      ...room.state,
      players: room.state.players.map((p) =>
        p.id === playerId ? { ...p, connected: true } : p,
      ),
    };
  }

  unbindSocket(room: Room, socketId: string): void {
    const playerId = room.sockets.get(socketId);
    room.sockets.delete(socketId);
    if (!playerId) return;
    const stillConnected = [...room.sockets.values()].includes(playerId);
    if (!stillConnected) {
      room.state = {
        ...room.state,
        players: room.state.players.map((p) =>
          p.id === playerId ? { ...p, connected: false } : p,
        ),
      };
    }
  }

  findBySocket(socketId: string): { room: Room; playerId: string } | null {
    for (const room of this.rooms.values()) {
      const playerId = room.sockets.get(socketId);
      if (playerId) return { room, playerId };
    }
    return null;
  }

  start(room: Room, requesterId: string): void {
    if (room.state.hostId !== requesterId) throw new Error("Only host can start");
    room.state = startGame(room.state);
  }

  reshuffle(room: Room, requesterId: string): void {
    if (room.state.hostId !== requesterId) {
      throw new Error("Only host can reshuffle the board");
    }
    room.state = reshuffleBoard(room.state);
  }

  chooseFacing(room: Room, playerId: string, facing: Direction): PhaseEventsPayload | null {
    room.state = chooseFacing(room.state, playerId, facing);
    if (room.state.phase !== "resolving") return null;
    const startState = toPublicState(room.state);
    const { state, events } = resolveEntireRound(room.state);
    room.state = state;
    return { events, startState, resume: false };
  }

  submitProgram(
    room: Room,
    playerId: string,
    cardIds: string[],
  ): PhaseEventsPayload | null {
    room.state = submitProgram(room.state, playerId, cardIds);
    if (room.state.phase !== "resolving") return null;

    const startState = toPublicState(room.state);
    const { state, events } = resolveEntireRound(room.state);
    room.state = state;
    return { events, startState, resume: false };
  }

  resolveLaserChoice(
    room: Room,
    playerId: string,
    mode: LaserMode,
  ): PhaseEventsPayload {
    const startState = toPublicState(room.state);
    const { state, events } = resolveLaserChoice(room.state, playerId, mode);
    room.state = state;
    return { events, startState, resume: true };
  }

  reconnect(
    roomCode: string,
    playerId: string,
    token: string,
    socketId: string,
  ): Room {
    const room = this.get(roomCode);
    if (!room) throw new Error("Room not found");
    const player = room.state.players.find((p) => p.id === playerId);
    if (!player || player.token !== token) throw new Error("Invalid credentials");
    this.bindSocket(room, socketId, playerId);
    return room;
  }

  publicState(room: Room): PublicGameState {
    return toPublicState(room.state);
  }

  privateState(room: Room, playerId: string): PrivateGameState {
    return toPrivateState(room.state, playerId);
  }
}

export type { PhaseEvent, RoomCreatePayload, RoomJoinPayload };
