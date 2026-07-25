"use client";

import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { Direction } from "@robo-rumble/shared";
import { BoardView } from "@/components/BoardView";
import { HandProgrammer } from "@/components/HandProgrammer";
import { Hud } from "@/components/Hud";
import { LaserChoicePrompt } from "@/components/LaserChoicePrompt";
import { OptionCardsPanel } from "@/components/OptionCardsPanel";
import { RevealedPrograms } from "@/components/RevealedPrograms";
import { useGameSocket } from "@/lib/useGameSocket";

function facingTargetsFor(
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

export default function RoomPage() {
  const params = useParams();
  const code = String(params.code ?? "").toUpperCase();
  const {
    connected,
    publicState,
    privateState,
    playedEvents,
    animating,
    activeEvent,
    session,
    me,
    error,
    startGame,
    reshuffleBoard,
    chooseFacing,
    submitProgram,
    resolveLaserChoice,
  } = useGameSocket();

  const [localFacing, setLocalFacing] = useState<Direction | null>(null);

  useEffect(() => {
    document.title = `Room ${code} · Robo Rumble`;
  }, [code]);

  useEffect(() => {
    if (publicState?.phase !== "chooseFacing") {
      setLocalFacing(null);
      return;
    }
    if (privateState?.myFacing) {
      setLocalFacing(privateState.myFacing);
    }
  }, [publicState?.phase, privateState?.myFacing]);

  const inRoom =
    publicState &&
    session &&
    publicState.roomCode === code &&
    publicState.players.some((p) => p.id === session.playerId);

  const canProgram =
    !animating &&
    publicState?.phase === "programming" &&
    me?.alive &&
    !me.programSubmitted &&
    privateState &&
    (privateState.hand.length > 0 || privateState.unlockedRegisters === 0);

  const displayPlayers = useMemo(() => {
    if (!publicState || !session) return [];
    return publicState.players.map((p) => {
      if (
        publicState.phase === "chooseFacing" &&
        p.id === session.playerId &&
        localFacing
      ) {
        return { ...p, facing: localFacing };
      }
      return p;
    });
  }, [publicState, session, localFacing]);

  const facingPickTargets =
    publicState?.phase === "chooseFacing" &&
    me &&
    !me.facingChosen &&
    me.position
      ? facingTargetsFor(me.position, publicState.board.size)
      : undefined;

  function onFacingTargetClick(facing: Direction) {
    setLocalFacing(facing);
    chooseFacing(facing);
  }

  const showPrograms =
    animating || publicState?.phase === "resolving";

  return (
    <main
      className={`app-shell${animating || publicState?.phase === "resolving" ? " resolving" : ""}`}
    >
      <h1 className="brand" style={{ fontSize: "clamp(1.4rem, 4vw, 2rem)" }}>
        Robo Rumble
      </h1>

      {!connected && <p className="muted">Connecting to server…</p>}
      {connected && !inRoom && (
        <p className="muted">
          Reconnecting to room {code}… If this persists, return home and join
          with the code.
        </p>
      )}
      {error && <p className="error">{error}</p>}

      {inRoom && publicState && session && (
        <div className="game-layout">
          <div>
            <BoardView
              board={publicState.board}
              players={displayPlayers}
              activeEvent={activeEvent}
              selfPlayerId={session.playerId}
              facingPickTargets={facingPickTargets}
              onFacingTargetClick={onFacingTargetClick}
            />
          </div>

          <div className="side-panel">
            <Hud
              state={publicState}
              meId={session.playerId}
              events={playedEvents}
            />

            {publicState.phase === "lobby" && (
              <div>
                <p className="muted">
                  Waiting for pilots ({publicState.players.length}/
                  {publicState.maxPlayers}). Share code{" "}
                  <strong>{publicState.roomCode}</strong>.
                </p>
                <p className="muted">
                  Board: {publicState.board.holes.length} holes,{" "}
                  {publicState.board.walls.length} walls.
                </p>
                {session.playerId === publicState.hostId && (
                  <div className="btn-row">
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={reshuffleBoard}
                    >
                      Reshuffle board
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={publicState.players.length < 2}
                      onClick={startGame}
                    >
                      Start game
                    </button>
                  </div>
                )}
              </div>
            )}

            {publicState.phase === "chooseFacing" && me && !me.facingChosen && (
              <div>
                <strong>Choose facing</strong>
                <p className="muted">
                  Click a highlighted square next to your robot (pulsing) to face
                  that direction. Others won&apos;t see your choice until
                  everyone locks in.
                </p>
              </div>
            )}
            {publicState.phase === "chooseFacing" && me?.facingChosen && (
              <p className="muted">Facing locked. Waiting for others…</p>
            )}

            {canProgram && privateState && privateState.unlockedRegisters > 0 && (
              <HandProgrammer
                key={`hand-r${publicState.round}-${privateState.hand.map((c) => c.id).join("-")}-${privateState.unlockedRegisters}`}
                hand={privateState.hand}
                lockedProgram={privateState.program}
                unlockedRegisters={privateState.unlockedRegisters}
                round={publicState.round}
                onSubmit={submitProgram}
              />
            )}
            <OptionCardsPanel me={me} />
            {!animating && publicState.pendingLaserChoice && (
              <LaserChoicePrompt
                choice={publicState.pendingLaserChoice}
                players={publicState.players}
                meId={session?.playerId ?? null}
                onChoose={resolveLaserChoice}
              />
            )}
            {!animating &&
              publicState.phase === "programming" &&
              me?.programSubmitted &&
              (me.unlockedRegisters === 0 ? (
                <p className="muted">
                  All registers locked by damage. Waiting for others…
                </p>
              ) : (
                <p className="muted">Program locked. Waiting for others…</p>
              ))}
            {!animating &&
              publicState.phase === "programming" &&
              me &&
              !me.alive && (
                <p className="muted">
                  You are destroyed. Spectating this round.
                </p>
              )}

            {showPrograms && (
              <>
                <p className="muted">
                  Executing registers…
                  {activeEvent ? ` (${activeEvent.type})` : ""}
                </p>
                <RevealedPrograms
                  players={displayPlayers}
                  registerIndex={publicState.registerIndex}
                />
              </>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
