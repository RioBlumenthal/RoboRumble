"use client";

import type {
  BoardConfig,
  Direction,
  PhaseEvent,
  Position,
  PublicPlayer,
} from "@robo-rumble/shared";
import { useEffect, useRef, useState } from "react";
import {
  facingToDeg,
  moveTransitionMs,
  nextRotationDeg,
} from "@/lib/phaseAnimation";

const COLORS = ["#2ec4b6", "#e85d04", "#ffd166", "#9b5de5"];

export interface FacingTarget {
  x: number;
  y: number;
  facing: Direction;
}

interface BoardViewProps {
  board: BoardConfig;
  players: PublicPlayer[];
  activeEvent?: PhaseEvent | null;
  selfPlayerId?: string | null;
  facingPickTargets?: FacingTarget[];
  onFacingTargetClick?: (facing: Direction) => void;
}

function cellCenterPct(x: number, y: number, size: number): { left: number; top: number } {
  const cell = 100 / size;
  return {
    left: x * cell + cell / 2,
    top: y * cell + cell / 2,
  };
}

export function BoardView({
  board,
  players,
  activeEvent,
  selfPlayerId,
  facingPickTargets,
  onFacingTargetClick,
}: BoardViewProps) {
  const size = board.size;
  const holeSet = new Set(board.holes.map((h) => `${h.x},${h.y}`));
  const repairSet = new Set(board.repairStations.map((r) => `${r.x},${r.y}`));
  const facingSet = new Map(
    (facingPickTargets ?? []).map((t) => [`${t.x},${t.y}`, t]),
  );

  const rotationRef = useRef<Record<string, number>>({});
  const [, bump] = useState(0);

  useEffect(() => {
    let changed = false;
    for (const p of players) {
      if (!p.facing) continue;
      const cur = rotationRef.current[p.id];
      if (cur === undefined) {
        rotationRef.current[p.id] = facingToDeg(p.facing);
        changed = true;
      } else {
        const next = nextRotationDeg(cur, p.facing);
        if (next !== cur) {
          rotationRef.current[p.id] = next;
          changed = true;
        }
      }
    }
    if (changed) bump((n) => n + 1);
  }, [players]);

  const moveMs = moveTransitionMs(activeEvent ?? null);
  const laserEvent = activeEvent?.type === "laser" ? activeEvent : null;
  const flashId =
    activeEvent?.type === "laser"
      ? activeEvent.targetId
      : activeEvent && "playerId" in activeEvent
        ? (activeEvent as { playerId: string }).playerId
        : null;

  const laserBeams =
    laserEvent &&
    laserEvent.sourceIds
      .map((sid) => {
        const source = players.find((p) => p.id === sid);
        const target = players.find((p) => p.id === laserEvent.targetId);
        if (!source?.position || !target?.position) return null;
        const a = cellCenterPct(source.position.x, source.position.y, size);
        const b = cellCenterPct(target.position.x, target.position.y, size);
        const dx = b.left - a.left;
        const dy = b.top - a.top;
        const length = Math.hypot(dx, dy);
        const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
        return { key: sid, left: a.left, top: a.top, length, angle, hit: b };
      })
      .filter(Boolean);

  return (
    <div className="board-wrap" style={{ ["--size" as string]: size }}>
      <div
        className="board-grid"
        style={{
          gridTemplateColumns: `repeat(${size}, 1fr)`,
          gridTemplateRows: `repeat(${size}, 1fr)`,
        }}
      >
        {Array.from({ length: size * size }, (_, i) => {
          const x = i % size;
          const y = Math.floor(i / size);
          const key = `${x},${y}`;
          const isHole = holeSet.has(key);
          const isRepair = repairSet.has(key);
          const alt = (x + y) % 2 === 1;
          const faceTarget = facingSet.get(key);
          return (
            <button
              type="button"
              key={key}
              className={`tile${alt ? " alt" : ""}${isHole ? " hole" : ""}${isRepair ? " repair" : ""}${faceTarget ? " tile-facing" : ""}`}
              disabled={!faceTarget}
              onClick={() => {
                if (faceTarget && onFacingTargetClick) {
                  onFacingTargetClick(faceTarget.facing);
                }
              }}
              aria-label={
                faceTarget ? `Face ${faceTarget.facing}` : undefined
              }
            />
          );
        })}
      </div>

      {board.walls.map((w) => {
        const cell = 100 / size;
        if (w.dir === "N") {
          return (
            <div
              key={`w-${w.x}-${w.y}-N`}
              className="wall-h"
              style={{
                left: `${w.x * cell}%`,
                top: `${w.y * cell}%`,
                width: `${cell}%`,
                height: "3px",
                transform: "translateY(-1.5px)",
              }}
            />
          );
        }
        return (
          <div
            key={`w-${w.x}-${w.y}-E`}
            className="wall-v"
            style={{
              left: `${(w.x + 1) * cell}%`,
              top: `${w.y * cell}%`,
              width: "3px",
              height: `${cell}%`,
              transform: "translateX(-1.5px)",
            }}
          />
        );
      })}

      {laserBeams &&
        laserBeams.map((beam) =>
          beam ? (
            <div key={beam.key}>
              <div
                className="laser-beam"
                style={{
                  left: `${beam.left}%`,
                  top: `${beam.top}%`,
                  width: `${beam.length}%`,
                  transform: `rotate(${beam.angle}deg)`,
                }}
              />
              <div
                className="laser-hit"
                style={{
                  left: `${beam.hit.left}%`,
                  top: `${beam.hit.top}%`,
                }}
              />
            </div>
          ) : null,
        )}

      {players
        .filter((p) => p.alive && p.position)
        .map((p) => {
          const cell = 100 / size;
          const inset = cell * 0.14;
          const pos = p.position as Position;
          const left = pos.x * cell + inset;
          const top = pos.y * cell + inset;
          const color = COLORS[p.seat % COLORS.length];
          const rot =
            rotationRef.current[p.id] ??
            (p.facing ? facingToDeg(p.facing) : 0);
          const flash = flashId === p.id;
          const isSelf = selfPlayerId === p.id;
          const transition =
            moveMs != null
              ? `left ${moveMs}ms cubic-bezier(0.33, 1, 0.68, 1), top ${moveMs}ms cubic-bezier(0.33, 1, 0.68, 1), transform 0.5s cubic-bezier(0.33, 1, 0.68, 1)`
              : undefined;
          return (
            <div
              key={p.id}
              className={`robot${flash ? " robot-flash" : ""}${isSelf ? " robot-self" : ""}`}
              title={`${p.name}${isSelf ? " (you)" : ""}${p.facing ? ` facing ${p.facing}` : ""} · ${p.damage} dmg`}
              style={{
                left: `${left}%`,
                top: `${top}%`,
                background: color,
                transform: `rotate(${rot}deg)`,
                transition,
              }}
            >
              <span className="nose" />
              <span className="robot-seat">{p.seat + 1}</span>
              {p.damage > 0 && (
                <span
                  className="robot-dmg"
                  aria-label={`${p.damage} damage`}
                  style={{ transform: `rotate(${-rot}deg)` }}
                >
                  {p.damage}
                </span>
              )}
            </div>
          );
        })}
    </div>
  );
}
