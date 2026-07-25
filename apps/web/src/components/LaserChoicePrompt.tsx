"use client";

import type { LaserMode, PendingLaserChoice, PublicPlayer } from "@robo-rumble/shared";

interface LaserChoicePromptProps {
  choice: PendingLaserChoice;
  players: PublicPlayer[];
  meId: string | null;
  disabled?: boolean;
  onChoose: (mode: LaserMode) => void;
}

export function LaserChoicePrompt({
  choice,
  players,
  meId,
  disabled,
  onChoose,
}: LaserChoicePromptProps) {
  const source = players.find((p) => p.id === choice.sourceId);
  const target = players.find((p) => p.id === choice.targetId);
  const isMine = meId === choice.sourceId;
  const targetName = target?.name ?? "enemy";

  if (!isMine) {
    return (
      <div className="laser-choice-prompt">
        <p className="muted">
          Waiting for {source?.name ?? "a player"} to choose their laser
          effect…
        </p>
      </div>
    );
  }

  return (
    <div className="laser-choice-prompt">
      <strong>Laser hit on {targetName}</strong>
      <p className="muted">
        Deal damage, or use your beam option
        {choice.beams > 1 ? ` (${choice.beams} beams)` : ""}?
      </p>
      <div className="laser-mode-btns">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChoose("damage")}
        >
          Damage
        </button>
        {choice.canPush && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChoose("push")}
          >
            Push
          </button>
        )}
        {choice.canPull && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChoose("pull")}
          >
            Pull
          </button>
        )}
      </div>
    </div>
  );
}
