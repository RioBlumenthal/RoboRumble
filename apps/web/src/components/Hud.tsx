"use client";

import {
  OPTION_CARD_META,
  type PhaseEvent,
  type PublicGameState,
  type PublicPlayer,
} from "@robo-rumble/shared";

const COLORS = ["#2ec4b6", "#e85d04", "#ffd166", "#9b5de5"];

function describeEvent(e: PhaseEvent, players: PublicPlayer[]): string {
  const name = (id: string) =>
    players.find((p) => p.id === id)?.name ?? id.slice(0, 6);

  switch (e.type) {
    case "reveal":
      return `${name(e.playerId)} reveals ${e.card.type}`;
    case "move":
      return `${name(e.playerId)} moves ${e.distance} → (${e.to.x},${e.to.y})`;
    case "rotate":
      return `${name(e.playerId)} faces ${e.facing}`;
    case "laser":
      return e.damageTaken > 0
        ? `${name(e.targetId)} takes ${e.damageTaken} laser`
        : `${name(e.targetId)} hit by laser (absorbed)`;
    case "laserPush":
      return `${name(e.sourceId)} force-pushes ${name(e.targetId)}`;
    case "laserPull":
      return `${name(e.sourceId)} tractor-pulls ${name(e.targetId)}`;
    case "armorAbsorb":
      return `${name(e.playerId)} armor absorbs ${e.prevented} (${e.chargesLeft} left)`;
    case "optionGained":
      return `${name(e.playerId)} gains ${OPTION_CARD_META[e.option.id].name}`;
    case "optionDiscarded":
      return `${name(e.playerId)} discards ${OPTION_CARD_META[e.option.id].name}`;
    case "repair":
      return `${name(e.playerId)} repairs → ${e.damageAfter} dmg`;
    case "death":
      return `${name(e.playerId)} destroyed (${e.reason})`;
    case "blocked":
      return `${name(e.playerId)} blocked by wall`;
    case "registerComplete":
      return `Register ${e.registerIndex + 1} complete`;
    case "roundComplete":
      return `Round ${e.round} complete`;
    case "gameOver":
      return e.winnerId
        ? `Winner: ${name(e.winnerId)}`
        : "Draw — no survivors";
    default:
      return "…";
  }
}

interface HudProps {
  state: PublicGameState;
  meId: string | null;
  events: PhaseEvent[];
}

export function Hud({ state, meId, events }: HudProps) {
  return (
    <div className="side-panel">
      <div className="hud">
        <span>
          <strong>Room</strong> {state.roomCode}
        </span>
        <span>
          <strong>Phase</strong> {state.phase}
          {state.resolveStep ? ` / ${state.resolveStep}` : ""}
        </span>
        <span>
          <strong>Round</strong> {state.round || "—"}
        </span>
        <span>
          <strong>Register</strong>{" "}
          {state.phase === "resolving" ? state.registerIndex + 1 : "—"}
        </span>
      </div>

      <ul className="player-list">
        {state.players.map((p) => (
          <li
            key={p.id}
            style={{ ["--accent" as string]: COLORS[p.seat % COLORS.length] }}
          >
            <span>
              {p.name}
              {p.id === meId ? " (you)" : ""}
              {p.id === state.hostId ? " ★" : ""}
              {!p.alive ? " ✕" : ""}
              {!p.connected ? " · offline" : ""}
            </span>
            <span>
              dmg {p.damage}
              {state.phase === "programming" &&
                (p.programSubmitted ? " · locked" : " · …")}
              {state.phase === "chooseFacing" &&
                (p.facingChosen ? " · ready" : " · facing")}
            </span>
            {p.optionCards.length > 0 && (
              <span className="player-options">
                {p.optionCards
                  .map((c) => {
                    const n = OPTION_CARD_META[c.id].name;
                    return c.id === "armorCoating" && c.charges != null
                      ? `${n} (${c.charges})`
                      : n;
                  })
                  .join(" · ")}
              </span>
            )}
          </li>
        ))}
      </ul>

      {state.phase === "gameOver" && (
        <p>
          <strong>Game over.</strong>{" "}
          {state.winnerId
            ? `Winner: ${state.players.find((p) => p.id === state.winnerId)?.name}`
            : "No survivors."}
        </p>
      )}

      {events.length > 0 && (
        <div>
          <strong>Phase log</strong>
          <div className="event-feed">
            {events.map((e, i) => (
              <div key={i}>{describeEvent(e, state.players)}</div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
