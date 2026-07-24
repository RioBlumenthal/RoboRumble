"use client";

import type { Card, CardType } from "@robo-rumble/shared";

const LABELS: Record<CardType, string> = {
  move1: "Move 1",
  move2: "Move 2",
  move3: "Move 3",
  backup: "Backup",
  turnLeft: "Turn Left",
  turnRight: "Turn Right",
  uTurn: "U-Turn",
};

function category(type: CardType): "move" | "turn" {
  if (
    type === "turnLeft" ||
    type === "turnRight" ||
    type === "uTurn"
  ) {
    return "turn";
  }
  return "move";
}

function Symbol({ type }: { type: CardType }) {
  switch (type) {
    case "move1":
      return <span className="card-symbol-text">1</span>;
    case "move2":
      return <span className="card-symbol-text">2</span>;
    case "move3":
      return <span className="card-symbol-text">3</span>;
    case "backup":
      return (
        <svg className="card-symbol-svg" viewBox="0 0 64 64" aria-hidden>
          <path
            d="M32 48 V18 M32 48 l-12-14 M32 48 l12-14"
            fill="none"
            stroke="currentColor"
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "turnLeft":
      return (
        <svg className="card-symbol-svg" viewBox="0 0 64 64" aria-hidden>
          <path
            d="M44 46 V28 a12 12 0 0 0-12-12 H18"
            fill="none"
            stroke="currentColor"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <path
            d="M26 8 L14 16 L26 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "turnRight":
      return (
        <svg className="card-symbol-svg" viewBox="0 0 64 64" aria-hidden>
          <path
            d="M20 46 V28 a12 12 0 0 1 12-12 H46"
            fill="none"
            stroke="currentColor"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <path
            d="M38 8 L50 16 L38 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "uTurn":
      return (
        <svg className="card-symbol-svg" viewBox="0 0 64 64" aria-hidden>
          {/* U-shape opening upward, arrow tip pointing up */}
          <path
            d="M18 14 V36 a14 14 0 0 0 28 0 V14"
            fill="none"
            stroke="currentColor"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <path
            d="M38 22 L46 14 L54 22"
            fill="none"
            stroke="currentColor"
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    default:
      return null;
  }
}

interface CardFaceProps {
  card: Card;
  selected?: boolean;
  compact?: boolean;
  onClick?: () => void;
  disabled?: boolean;
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
  as?: "button" | "div";
}

export function CardFace({
  card,
  selected,
  compact,
  onClick,
  disabled,
  draggable,
  onDragStart,
  as = "button",
}: CardFaceProps) {
  const cat = category(card.type);
  const className = [
    "card",
    `card-${cat}`,
    selected ? "selected" : "",
    compact ? "card-compact" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const inner = (
    <>
      <span className="card-label">{LABELS[card.type]}</span>
      <span className="card-symbol">
        <Symbol type={card.type} />
      </span>
      <span className="card-prio">
        {card.priority > 0 ? `#${card.priority}` : "\u00a0"}
      </span>
    </>
  );

  if (as === "div") {
    return (
      <div
        className={className}
        draggable={draggable}
        onDragStart={onDragStart}
        onClick={onClick}
        role={onClick ? "button" : undefined}
      >
        {inner}
      </div>
    );
  }

  return (
    <button
      type="button"
      className={className}
      onClick={onClick}
      disabled={disabled}
      draggable={draggable && !disabled}
      onDragStart={onDragStart}
    >
      {inner}
    </button>
  );
}
