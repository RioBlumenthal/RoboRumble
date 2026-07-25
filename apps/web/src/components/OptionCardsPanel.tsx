"use client";

import { OPTION_CARD_META, type OptionCard, type PublicPlayer } from "@robo-rumble/shared";

interface OptionCardsPanelProps {
  me: PublicPlayer | null;
}

function optionLabel(card: OptionCard): string {
  const meta = OPTION_CARD_META[card.id];
  if (card.id === "armorCoating" && card.charges != null) {
    return `${meta.name} (${card.charges})`;
  }
  return meta.name;
}

export function OptionCardsPanel({ me }: OptionCardsPanelProps) {
  if (!me || me.optionCards.length === 0) return null;

  return (
    <div className="option-panel">
      <strong>Option Cards</strong>
      <ul className="option-list">
        {me.optionCards.map((card) => (
          <li key={card.uid} title={OPTION_CARD_META[card.id].description}>
            {optionLabel(card)}
          </li>
        ))}
      </ul>
    </div>
  );
}
