"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useGameSocket } from "@/lib/useGameSocket";

export default function HomePage() {
  const router = useRouter();
  const { connected, createRoom, joinRoom, error, setError } = useGameSocket();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [boardSize, setBoardSize] = useState(9);
  const [busy, setBusy] = useState(false);

  async function onCreate() {
    setBusy(true);
    setError(null);
    try {
      const s = await createRoom({
        name: name || "Pilot",
        maxPlayers,
        boardSize,
      });
      router.push(`/room/${s.roomCode}`);
    } catch {
      /* error state set */
    } finally {
      setBusy(false);
    }
  }

  async function onJoin() {
    setBusy(true);
    setError(null);
    try {
      const s = await joinRoom({
        code: code.trim().toUpperCase(),
        name: name || "Pilot",
      });
      router.push(`/room/${s.roomCode}`);
    } catch {
      /* error state set */
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="app-shell">
      <h1 className="brand">Robo Rumble</h1>
      <p className="tagline">
        Program your robot in secret. Push rivals into holes. Survive the
        lasers.
      </p>

      <p className="muted" style={{ marginTop: "1.25rem" }}>
        Server: {connected ? "online" : "connecting…"}
      </p>

      <div className="field" style={{ maxWidth: "28rem", marginTop: "1rem" }}>
        <label htmlFor="name">Callsign</label>
        <input
          id="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Pilot"
          maxLength={20}
        />
      </div>

      <div className="lobby-columns">
        <section className="lobby-col">
          <h2 className="lobby-col-title">Create room</h2>
          <div className="field">
            <label htmlFor="max">Max players</label>
            <select
              id="max"
              value={maxPlayers}
              onChange={(e) => setMaxPlayers(Number(e.target.value))}
            >
              <option value={2}>2</option>
              <option value={3}>3</option>
              <option value={4}>4</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="size">Board size</label>
            <select
              id="size"
              value={boardSize}
              onChange={(e) => setBoardSize(Number(e.target.value))}
            >
              <option value={7}>7×7</option>
              <option value={9}>9×9</option>
              <option value={11}>11×11</option>
            </select>
          </div>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={!connected || busy}
              onClick={() => void onCreate()}
            >
              Create room
            </button>
          </div>
        </section>

        <div className="lobby-divider" aria-hidden>
          <span>Or</span>
        </div>

        <section className="lobby-col">
          <h2 className="lobby-col-title">Join existing room</h2>
          <div className="field">
            <label htmlFor="code">Room code</label>
            <input
              id="code"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="ABCDE"
              maxLength={5}
            />
          </div>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!connected || busy || code.trim().length < 4}
              onClick={() => void onJoin()}
            >
              Join room
            </button>
          </div>
        </section>
      </div>

      {error && <p className="error">{error}</p>}
    </main>
  );
}
