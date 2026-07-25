import cors from "cors";
import express from "express";
import { createServer } from "node:http";
import { Server } from "socket.io";
import { v4 as uuid } from "uuid";
import {
  CLIENT_EVENTS,
  SERVER_EVENTS,
  type ChooseFacingPayload,
  type ReconnectPayload,
  type ResolveLaserChoicePayload,
  type RoomCreatePayload,
  type RoomJoinPayload,
  type SubmitProgramPayload,
} from "@robo-rumble/shared";
import { RoomManager } from "./rooms.js";

const PORT = Number(process.env.PORT ?? 3001);

/** Strip trailing slash so `https://app.vercel.app/` matches browser Origin. */
function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, "");
}

/** Comma-separated allowlist, or reflect any localhost origin in dev. */
const EXTRA_ORIGINS = (process.env.CLIENT_ORIGIN ?? "")
  .split(",")
  .map((s) => normalizeOrigin(s.trim()))
  .filter(Boolean);

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  if (EXTRA_ORIGINS.includes(normalizeOrigin(origin))) return true;
  // Next may fall back to 3002+ when 3000 is taken
  try {
    const url = new URL(origin);
    const local =
      url.hostname === "localhost" ||
      url.hostname === "127.0.0.1" ||
      url.hostname === "[::1]";
    return local && (url.protocol === "http:" || url.protocol === "https:");
  } catch {
    return false;
  }
}

const corsOptions = {
  origin(
    origin: string | undefined,
    callback: (err: Error | null, allow?: boolean | string) => void,
  ) {
    if (isAllowedOrigin(origin)) {
      callback(null, origin ?? true);
      return;
    }
    callback(new Error(`CORS blocked origin: ${origin}`));
  },
  credentials: true,
};

const app = express();
app.use(cors(corsOptions));
app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: corsOptions,
});

const rooms = new RoomManager();

function emitRoom(roomCode: string): void {
  const room = rooms.get(roomCode);
  if (!room) return;
  const publicState = rooms.publicState(room);
  io.to(roomCode).emit(SERVER_EVENTS.ROOM_STATE, publicState);

  for (const [socketId, playerId] of room.sockets) {
    io.to(socketId).emit(
      SERVER_EVENTS.GAME_PRIVATE,
      rooms.privateState(room, playerId),
    );
  }
}

io.on("connection", (socket) => {
  socket.on(CLIENT_EVENTS.ROOM_CREATE, (payload: RoomCreatePayload, ack?) => {
    try {
      const playerId = uuid();
      const { room, token } = rooms.create(payload, playerId);
      rooms.bindSocket(room, socket.id, playerId);
      void socket.join(room.state.roomCode);
      const result = {
        roomCode: room.state.roomCode,
        playerId,
        token,
      };
      if (typeof ack === "function") ack({ ok: true, ...result });
      emitRoom(room.state.roomCode);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Create failed";
      if (typeof ack === "function") ack({ ok: false, error: message });
      socket.emit(SERVER_EVENTS.ERROR, { message });
    }
  });

  socket.on(CLIENT_EVENTS.ROOM_JOIN, (payload: RoomJoinPayload, ack?) => {
    try {
      const playerId = uuid();
      const { room, token } = rooms.join(payload, playerId);
      rooms.bindSocket(room, socket.id, playerId);
      void socket.join(room.state.roomCode);
      const result = {
        roomCode: room.state.roomCode,
        playerId,
        token,
      };
      if (typeof ack === "function") ack({ ok: true, ...result });
      emitRoom(room.state.roomCode);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Join failed";
      if (typeof ack === "function") ack({ ok: false, error: message });
      socket.emit(SERVER_EVENTS.ERROR, { message });
    }
  });

  socket.on(CLIENT_EVENTS.ROOM_START, (_payload, ack?) => {
    try {
      const found = rooms.findBySocket(socket.id);
      if (!found) throw new Error("Not in a room");
      rooms.start(found.room, found.playerId);
      if (typeof ack === "function") ack({ ok: true });
      emitRoom(found.room.state.roomCode);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Start failed";
      if (typeof ack === "function") ack({ ok: false, error: message });
      socket.emit(SERVER_EVENTS.ERROR, { message });
    }
  });

  socket.on(CLIENT_EVENTS.ROOM_RESHUFFLE, (_payload, ack?) => {
    try {
      const found = rooms.findBySocket(socket.id);
      if (!found) throw new Error("Not in a room");
      rooms.reshuffle(found.room, found.playerId);
      if (typeof ack === "function") ack({ ok: true });
      emitRoom(found.room.state.roomCode);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Reshuffle failed";
      if (typeof ack === "function") ack({ ok: false, error: message });
      socket.emit(SERVER_EVENTS.ERROR, { message });
    }
  });

  socket.on(
    CLIENT_EVENTS.GAME_CHOOSE_FACING,
    (payload: ChooseFacingPayload, ack?) => {
      try {
        const found = rooms.findBySocket(socket.id);
        if (!found) throw new Error("Not in a room");
        const payloadEvents = rooms.chooseFacing(
          found.room,
          found.playerId,
          payload.facing,
        );
        if (typeof ack === "function") ack({ ok: true });
        if (payloadEvents) {
          io.to(found.room.state.roomCode).emit(
            SERVER_EVENTS.PHASE_EVENTS,
            payloadEvents,
          );
        }
        emitRoom(found.room.state.roomCode);
      } catch (e) {
        const message = e instanceof Error ? e.message : "Facing failed";
        if (typeof ack === "function") ack({ ok: false, error: message });
        socket.emit(SERVER_EVENTS.ERROR, { message });
      }
    },
  );

  socket.on(
    CLIENT_EVENTS.GAME_SUBMIT_PROGRAM,
    (payload: SubmitProgramPayload, ack?) => {
      try {
        const found = rooms.findBySocket(socket.id);
        if (!found) throw new Error("Not in a room");
        const payloadEvents = rooms.submitProgram(
          found.room,
          found.playerId,
          payload.cardIds,
        );
        if (typeof ack === "function") ack({ ok: true });
        if (payloadEvents) {
          // Clients animate from startState; final room state is applied after
          io.to(found.room.state.roomCode).emit(
            SERVER_EVENTS.PHASE_EVENTS,
            payloadEvents,
          );
        }
        emitRoom(found.room.state.roomCode);
      } catch (e) {
        const message = e instanceof Error ? e.message : "Submit failed";
        if (typeof ack === "function") ack({ ok: false, error: message });
        socket.emit(SERVER_EVENTS.ERROR, { message });
      }
    },
  );

  socket.on(
    CLIENT_EVENTS.GAME_RESOLVE_LASER_CHOICE,
    (payload: ResolveLaserChoicePayload, ack?) => {
      try {
        const found = rooms.findBySocket(socket.id);
        if (!found) throw new Error("Not in a room");
        const payloadEvents = rooms.resolveLaserChoice(
          found.room,
          found.playerId,
          payload.mode,
        );
        if (typeof ack === "function") ack({ ok: true });
        io.to(found.room.state.roomCode).emit(
          SERVER_EVENTS.PHASE_EVENTS,
          payloadEvents,
        );
        emitRoom(found.room.state.roomCode);
      } catch (e) {
        const message = e instanceof Error ? e.message : "Laser choice failed";
        if (typeof ack === "function") ack({ ok: false, error: message });
        socket.emit(SERVER_EVENTS.ERROR, { message });
      }
    },
  );

  socket.on(CLIENT_EVENTS.GAME_RECONNECT, (payload: ReconnectPayload, ack?) => {
    try {
      const room = rooms.reconnect(
        payload.roomCode,
        payload.playerId,
        payload.token,
        socket.id,
      );
      void socket.join(room.state.roomCode);
      if (typeof ack === "function") ack({ ok: true });
      emitRoom(room.state.roomCode);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Reconnect failed";
      if (typeof ack === "function") ack({ ok: false, error: message });
      socket.emit(SERVER_EVENTS.ERROR, { message });
    }
  });

  socket.on("disconnect", () => {
    const found = rooms.findBySocket(socket.id);
    if (!found) return;
    rooms.unbindSocket(found.room, socket.id);
    emitRoom(found.room.state.roomCode);
  });
});

httpServer.listen(PORT, () => {
  console.log(`Robo Rumble server on http://localhost:${PORT}`);
});
