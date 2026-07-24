"use client";

import type { Card } from "@robo-rumble/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { CardFace } from "./CardFace";

interface HandProgrammerProps {
  hand: Card[];
  /** Server program: locked trailing registers filled, unlocked null */
  lockedProgram: (Card | null)[];
  unlockedRegisters: number;
  round: number;
  disabled?: boolean;
  onSubmit: (cardIds: string[]) => void;
}

interface FlyingCard {
  card: Card;
  from: DOMRect;
  to: DOMRect;
}

export function HandProgrammer({
  hand,
  lockedProgram,
  unlockedRegisters,
  round,
  disabled,
  onSubmit,
}: HandProgrammerProps) {
  /** Player-chosen ids for unlocked slots only (length unlockedRegisters conceptually via sparse array 0..3) */
  const [slots, setSlots] = useState<(string | null)[]>([null, null, null, null]);
  const [flying, setFlying] = useState<FlyingCard | null>(null);
  const [animating, setAnimating] = useState(false);
  const slotRefs = useRef<(HTMLDivElement | null)[]>([]);
  const handRefs = useRef<Map<string, HTMLElement>>(new Map());

  const handKey = useMemo(() => hand.map((c) => c.id).join("|"), [hand]);
  const lockedKey = useMemo(
    () => lockedProgram.map((c) => c?.id ?? "").join("|"),
    [lockedProgram],
  );

  useEffect(() => {
    setSlots([null, null, null, null]);
    setFlying(null);
    setAnimating(false);
  }, [handKey, lockedKey, round, unlockedRegisters]);

  const cardById = useMemo(() => {
    const map = new Map<string, Card>();
    for (const c of hand) map.set(c.id, c);
    for (const c of lockedProgram) {
      if (c) map.set(c.id, c);
    }
    return map;
  }, [hand, lockedProgram]);

  const displaySlots = useMemo(() => {
    return [0, 1, 2, 3].map((i) => {
      if (i >= unlockedRegisters) {
        return lockedProgram[i] ?? null;
      }
      const id = slots[i];
      return id ? cardById.get(id) ?? null : null;
    });
  }, [slots, unlockedRegisters, lockedProgram, cardById]);

  const usedIds = useMemo(() => {
    const s = new Set<string>();
    for (let i = 0; i < unlockedRegisters; i++) {
      const id = slots[i];
      if (id) s.add(id);
    }
    return s;
  }, [slots, unlockedRegisters]);

  const handAvailable = hand.filter((c) => !usedIds.has(c.id));

  function placeInSlot(slotIndex: number, cardId: string) {
    if (disabled || animating) return;
    if (slotIndex < 0 || slotIndex >= unlockedRegisters) return;
    if (!hand.some((c) => c.id === cardId)) return;
    setSlots((prev) => {
      const next = [...prev] as (string | null)[];
      for (let i = 0; i < unlockedRegisters; i++) {
        if (next[i] === cardId) next[i] = null;
      }
      next[slotIndex] = cardId;
      return next;
    });
  }

  function clearSlot(slotIndex: number) {
    if (disabled || animating) return;
    if (slotIndex >= unlockedRegisters) return;
    setSlots((prev) => {
      const next = [...prev] as (string | null)[];
      next[slotIndex] = null;
      return next;
    });
  }

  async function flyThenPlace(cardId: string, slotIndex: number) {
    if (disabled || animating) return;
    const card = hand.find((c) => c.id === cardId);
    if (!card) return;
    const fromEl = handRefs.current.get(cardId);
    const toEl = slotRefs.current[slotIndex];
    if (!fromEl || !toEl) {
      placeInSlot(slotIndex, cardId);
      return;
    }

    const from = fromEl.getBoundingClientRect();
    const to = toEl.getBoundingClientRect();
    setAnimating(true);
    setFlying({ card, from, to });

    await new Promise((r) => setTimeout(r, 320));
    placeInSlot(slotIndex, cardId);
    setFlying(null);
    setAnimating(false);
  }

  function addToFirstEmpty(cardId: string) {
    if (disabled || animating) return;
    const empty = slots.findIndex(
      (s, i) => i < unlockedRegisters && s === null,
    );
    if (empty === -1) return;
    void flyThenPlace(cardId, empty);
  }

  function onDragStartCard(e: React.DragEvent, cardId: string) {
    e.dataTransfer.setData("text/card-id", cardId);
    e.dataTransfer.effectAllowed = "move";
  }

  function onDropSlot(e: React.DragEvent, slotIndex: number) {
    e.preventDefault();
    if (slotIndex >= unlockedRegisters) return;
    const cardId = e.dataTransfer.getData("text/card-id");
    if (cardId) placeInSlot(slotIndex, cardId);
  }

  function clear() {
    if (animating) return;
    setSlots([null, null, null, null]);
  }

  const unlockedFilled = Array.from(
    { length: unlockedRegisters },
    (_, i) => slots[i],
  ).every((s) => s !== null);

  const ready = unlockedRegisters === 0 || unlockedFilled;

  return (
    <div className="side-panel">
      <div>
        <strong>Program</strong>
        <p className="muted">
          Drag or click cards onto open registers. Click a placed card to remove
          it. Locked registers keep last round&apos;s card.
        </p>
        <div className="program-slots">
          {[0, 1, 2, 3].map((i) => {
            const c = displaySlots[i];
            const locked = i >= unlockedRegisters;
            return (
              <div
                key={i}
                ref={(el) => {
                  slotRefs.current[i] = el;
                }}
                className={`slot${c ? " filled" : ""}${locked ? " locked" : ""}`}
                onDragOver={(e) => {
                  if (locked || disabled) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                }}
                onDrop={(e) => onDropSlot(e, i)}
                onClick={() => {
                  if (!locked && c) clearSlot(i);
                }}
                title={
                  locked
                    ? "Locked by damage"
                    : c
                      ? "Click to remove"
                      : `Register ${i + 1}`
                }
              >
                {c ? (
                  <CardFace card={c} as="div" compact />
                ) : (
                  `R${i + 1}`
                )}
                {locked && <span className="slot-lock">Locked</span>}
              </div>
            );
          })}
        </div>
      </div>

      <div>
        <strong>Hand ({handAvailable.length})</strong>
        {unlockedRegisters < 4 && (
          <p className="muted">
            {unlockedRegisters} open register
            {unlockedRegisters === 1 ? "" : "s"} · {4 - unlockedRegisters} locked
          </p>
        )}
        <div className="card-strip" style={{ marginTop: "0.5rem" }}>
          {handAvailable.map((c) => (
            <div
              key={c.id}
              ref={(el) => {
                if (el) handRefs.current.set(c.id, el);
                else handRefs.current.delete(c.id);
              }}
            >
              <CardFace
                card={c}
                disabled={disabled || animating}
                draggable={!disabled && !animating}
                onDragStart={(e) => onDragStartCard(e, c.id)}
                onClick={() => addToFirstEmpty(c.id)}
              />
            </div>
          ))}
        </div>
      </div>

      <div className="btn-row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={disabled || animating || !ready}
          onClick={() => {
            const ids = Array.from(
              { length: unlockedRegisters },
              (_, i) => slots[i]!,
            );
            onSubmit(ids);
          }}
        >
          Lock program
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={
            disabled ||
            animating ||
            Array.from({ length: unlockedRegisters }, (_, i) => slots[i]).every(
              (s) => s === null,
            )
          }
          onClick={clear}
        >
          Clear
        </button>
      </div>

      {flying && (
        <FlyingCardGhost
          card={flying.card}
          from={flying.from}
          to={flying.to}
        />
      )}
    </div>
  );
}

function FlyingCardGhost({
  card,
  from,
  to,
}: {
  card: Card;
  from: DOMRect;
  to: DOMRect;
}) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setOn(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const scale = Math.min(to.width / from.width, to.height / from.height) * 0.92;

  return (
    <div
      className={`flying-card${on ? " flying-card-on" : ""}`}
      style={{
        left: from.left,
        top: from.top,
        width: from.width,
        height: from.height,
        transform: on
          ? `translate(${dx}px, ${dy}px) scale(${scale})`
          : "translate(0, 0) scale(1)",
      }}
    >
      <CardFace card={card} as="div" />
    </div>
  );
}
