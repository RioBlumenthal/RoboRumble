"use client";

import type { Card, PublicPlayer } from "@robo-rumble/shared";
import { CardFace } from "./CardFace";

const COLORS = ["#2ec4b6", "#e85d04", "#ffd166", "#9b5de5"];

interface RevealedProgramsProps {
  players: PublicPlayer[];
  registerIndex: number;
}

export function RevealedPrograms({
  players,
  registerIndex,
}: RevealedProgramsProps) {
  return (
    <div className="revealed-programs">
      <strong>Programs</strong>
      <p className="muted">Cards appear as each register is revealed.</p>
      {players
        .filter((p) => p.alive || p.revealedProgram.some(Boolean))
        .map((p) => (
          <div key={p.id} className="revealed-row">
            <div
              className="revealed-name"
              style={{ borderColor: COLORS[p.seat % COLORS.length] }}
            >
              {p.name}
            </div>
            <div className="revealed-slots">
              {[0, 1, 2, 3].map((i) => {
                const card = p.revealedProgram[i] as Card | null;
                const active = i === registerIndex;
                return (
                  <div
                    key={i}
                    className={`revealed-slot${card ? " filled" : ""}${active ? " active" : ""}`}
                  >
                    {card ? (
                      <CardFace card={card} as="div" compact />
                    ) : (
                      <span className="revealed-empty">R{i + 1}</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
    </div>
  );
}
