"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { io, type Socket } from "socket.io-client";
import {
  CLIENT_EVENTS,
  SERVER_EVENTS,
  type Direction,
  type LaserMode,
  type PhaseEvent,
  type PhaseEventsPayload,
  type PrivateGameState,
  type PublicGameState,
  type RoomCreatePayload,
  type RoomJoinPayload,
} from "@robo-rumble/shared";
import { applyPhaseEvent, eventDelayMs } from "./phaseAnimation";

const SERVER_URL =
  process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:3001";

const SESSION_KEY = "robo-rumble-session";

interface Session {
  roomCode: string;
  playerId: string;
  token: string;
}

interface GameSocketValue {
  connected: boolean;
  publicState: PublicGameState | null;
  privateState: PrivateGameState | null;
  phaseEvents: PhaseEvent[];
  playedEvents: PhaseEvent[];
  animating: boolean;
  activeEvent: PhaseEvent | null;
  session: Session | null;
  me: PublicGameState["players"][number] | null;
  error: string | null;
  setError: (e: string | null) => void;
  createRoom: (payload: RoomCreatePayload) => Promise<Session>;
  joinRoom: (payload: RoomJoinPayload) => Promise<Session>;
  startGame: () => void;
  reshuffleBoard: () => void;
  chooseFacing: (facing: Direction) => void;
  submitProgram: (cardIds: string[]) => void;
  resolveLaserChoice: (mode: LaserMode) => void;
  clearPhaseEvents: () => void;
}

const GameSocketContext = createContext<GameSocketValue | null>(null);

function loadSession(): Session | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

function saveSession(s: Session | null): void {
  if (!s) localStorage.removeItem(SESSION_KEY);
  else localStorage.setItem(SESSION_KEY, JSON.stringify(s));
}

export function GameSocketProvider({ children }: { children: ReactNode }) {
  const socketRef = useRef<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [publicState, setPublicState] = useState<PublicGameState | null>(null);
  const [privateState, setPrivateState] = useState<PrivateGameState | null>(
    null,
  );
  const [phaseEvents, setPhaseEvents] = useState<PhaseEvent[]>([]);
  const [playedEvents, setPlayedEvents] = useState<PhaseEvent[]>([]);
  const [animating, setAnimating] = useState(false);
  const [activeEvent, setActiveEvent] = useState<PhaseEvent | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);

  const animatingRef = useRef(false);
  const pendingPublicRef = useRef<PublicGameState | null>(null);
  const pendingPrivateRef = useRef<PrivateGameState | null>(null);
  const cancelAnimRef = useRef(false);

  const finishAnimation = useCallback(() => {
    animatingRef.current = false;
    setAnimating(false);
    setActiveEvent(null);
    if (pendingPublicRef.current) {
      setPublicState(pendingPublicRef.current);
      pendingPublicRef.current = null;
    }
    if (pendingPrivateRef.current) {
      setPrivateState(pendingPrivateRef.current);
      pendingPrivateRef.current = null;
    }
  }, []);

  const runAnimation = useCallback(
    async (payload: PhaseEventsPayload) => {
      cancelAnimRef.current = false;
      animatingRef.current = true;
      setAnimating(true);
      setPhaseEvents((prev) =>
        payload.resume ? [...prev, ...payload.events] : payload.events,
      );
      if (!payload.resume) setPlayedEvents([]);

      let display: PublicGameState;
      if (payload.resume) {
        display = payload.startState;
        setPublicState(display);
      } else {
        // Start with empty revealed programs so cards appear one register at a time
        display = {
          ...payload.startState,
          phase: "resolving",
          registerIndex: 0,
          players: payload.startState.players.map((p) => ({
            ...p,
            revealedProgram: [null, null, null, null],
          })),
        };
        setPublicState(display);
      }

      for (const event of payload.events) {
        if (cancelAnimRef.current) break;
        setActiveEvent(event);
        display = applyPhaseEvent(display, event);
        setPublicState(display);
        setPlayedEvents((prev) => [...prev, event]);
        await new Promise((r) => setTimeout(r, eventDelayMs(event)));
      }

      if (!cancelAnimRef.current) {
        finishAnimation();
      }
    },
    [finishAnimation],
  );

  useEffect(() => {
    const socket = io(SERVER_URL, { autoConnect: true });
    socketRef.current = socket;

    socket.on("connect", () => {
      setConnected(true);
      const saved = loadSession();
      if (saved) {
        socket.emit(
          CLIENT_EVENTS.GAME_RECONNECT,
          {
            roomCode: saved.roomCode,
            playerId: saved.playerId,
            token: saved.token,
          },
          (res: { ok: boolean; error?: string }) => {
            if (res?.ok) setSession(saved);
            else {
              saveSession(null);
              setSession(null);
            }
          },
        );
      }
    });
    socket.on("disconnect", () => setConnected(false));

    socket.on(SERVER_EVENTS.ROOM_STATE, (state: PublicGameState) => {
      if (animatingRef.current) {
        pendingPublicRef.current = state;
        return;
      }
      setPublicState(state);
    });

    socket.on(SERVER_EVENTS.GAME_PRIVATE, (state: PrivateGameState) => {
      if (animatingRef.current) {
        pendingPrivateRef.current = state;
        return;
      }
      setPrivateState(state);
    });

    socket.on(SERVER_EVENTS.PHASE_EVENTS, (payload: PhaseEventsPayload) => {
      // Lock immediately so the following ROOM_STATE / PRIVATE land in pending
      animatingRef.current = true;
      setAnimating(true);
      if (Array.isArray(payload)) return;
      void runAnimation(payload);
    });

    socket.on(SERVER_EVENTS.ERROR, (payload: { message: string }) => {
      setError(payload.message);
    });

    return () => {
      cancelAnimRef.current = true;
      socket.disconnect();
      socketRef.current = null;
    };
  }, [runAnimation]);

  const createRoom = useCallback(async (payload: RoomCreatePayload) => {
    setError(null);
    const socket = socketRef.current;
    if (!socket) throw new Error("Not connected");
    return new Promise<Session>((resolve, reject) => {
      socket.emit(
        CLIENT_EVENTS.ROOM_CREATE,
        payload,
        (res: {
          ok: boolean;
          roomCode?: string;
          playerId?: string;
          token?: string;
          error?: string;
        }) => {
          if (!res?.ok || !res.roomCode || !res.playerId || !res.token) {
            setError(res?.error ?? "Create failed");
            reject(new Error(res?.error ?? "Create failed"));
            return;
          }
          const s = {
            roomCode: res.roomCode,
            playerId: res.playerId,
            token: res.token,
          };
          saveSession(s);
          setSession(s);
          resolve(s);
        },
      );
    });
  }, []);

  const joinRoom = useCallback(async (payload: RoomJoinPayload) => {
    setError(null);
    const socket = socketRef.current;
    if (!socket) throw new Error("Not connected");
    return new Promise<Session>((resolve, reject) => {
      socket.emit(
        CLIENT_EVENTS.ROOM_JOIN,
        payload,
        (res: {
          ok: boolean;
          roomCode?: string;
          playerId?: string;
          token?: string;
          error?: string;
        }) => {
          if (!res?.ok || !res.roomCode || !res.playerId || !res.token) {
            setError(res?.error ?? "Join failed");
            reject(new Error(res?.error ?? "Join failed"));
            return;
          }
          const s = {
            roomCode: res.roomCode,
            playerId: res.playerId,
            token: res.token,
          };
          saveSession(s);
          setSession(s);
          resolve(s);
        },
      );
    });
  }, []);

  const startGame = useCallback(() => {
    socketRef.current?.emit(
      CLIENT_EVENTS.ROOM_START,
      {},
      (res: { ok: boolean; error?: string }) => {
        if (!res?.ok) setError(res?.error ?? "Start failed");
      },
    );
  }, []);

  const reshuffleBoard = useCallback(() => {
    socketRef.current?.emit(
      CLIENT_EVENTS.ROOM_RESHUFFLE,
      {},
      (res: { ok: boolean; error?: string }) => {
        if (!res?.ok) setError(res?.error ?? "Reshuffle failed");
      },
    );
  }, []);

  const chooseFacing = useCallback((facing: Direction) => {
    socketRef.current?.emit(
      CLIENT_EVENTS.GAME_CHOOSE_FACING,
      { facing },
      (res: { ok: boolean; error?: string }) => {
        if (!res?.ok) setError(res?.error ?? "Facing failed");
      },
    );
  }, []);

  const submitProgram = useCallback((cardIds: string[]) => {
    socketRef.current?.emit(
      CLIENT_EVENTS.GAME_SUBMIT_PROGRAM,
      { cardIds },
      (res: { ok: boolean; error?: string }) => {
        if (!res?.ok) setError(res?.error ?? "Submit failed");
      },
    );
  }, []);

  const resolveLaserChoice = useCallback((mode: LaserMode) => {
    socketRef.current?.emit(
      CLIENT_EVENTS.GAME_RESOLVE_LASER_CHOICE,
      { mode },
      (res: { ok: boolean; error?: string }) => {
        if (!res?.ok) setError(res?.error ?? "Laser choice failed");
      },
    );
  }, []);

  const clearPhaseEvents = useCallback(() => {
    setPhaseEvents([]);
    setPlayedEvents([]);
  }, []);

  const me = useMemo(() => {
    if (!publicState || !session) return null;
    return publicState.players.find((p) => p.id === session.playerId) ?? null;
  }, [publicState, session]);

  const value: GameSocketValue = {
    connected,
    publicState,
    privateState,
    phaseEvents,
    playedEvents,
    animating,
    activeEvent,
    session,
    me,
    error,
    setError,
    createRoom,
    joinRoom,
    startGame,
    reshuffleBoard,
    chooseFacing,
    submitProgram,
    resolveLaserChoice,
    clearPhaseEvents,
  };

  return (
    <GameSocketContext.Provider value={value}>
      {children}
    </GameSocketContext.Provider>
  );
}

export function useGameSocket(): GameSocketValue {
  const ctx = useContext(GameSocketContext);
  if (!ctx) {
    throw new Error("useGameSocket must be used within GameSocketProvider");
  }
  return ctx;
}
