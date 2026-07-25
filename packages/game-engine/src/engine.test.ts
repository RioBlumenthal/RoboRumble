import { describe, expect, it } from "vitest";
import {
  advanceLasers,
  answerLaserChoice,
  applyDamage,
  awardRepairOptions,
  buildSets,
  cellKey,
  createDeck,
  createLobbyState,
  createOptionCard,
  createRng,
  defaultBoard,
  effectivePriority,
  hasWallBetween,
  moveRobot,
  resolveLasers,
  startGame,
  chooseFacing,
  submitProgram,
  beginRound,
  addPlayer,
  stepOnce,
  wallKey,
} from "./index.js";

function twoPlayerGame(seed = 42) {
  let state = createLobbyState({
    roomCode: "TEST1",
    hostId: "p1",
    hostName: "A",
    hostToken: "t1",
    maxPlayers: 2,
    boardSize: 5,
    seed,
  });
  state = {
    ...state,
    board: {
      size: 5,
      holes: [{ x: 2, y: 2 }],
      walls: [{ x: 1, y: 0, dir: "E" }],
      repairStations: [{ x: 2, y: 2 }], // same as hole for isolation tests we override
    },
  };
  // Separate repair from hole for general tests
  state = {
    ...state,
    board: {
      size: 5,
      holes: [{ x: 4, y: 1 }],
      walls: [{ x: 1, y: 0, dir: "E" }],
      repairStations: [{ x: 2, y: 2 }],
    },
    ...buildSets({
      size: 5,
      holes: [{ x: 4, y: 1 }],
      walls: [{ x: 1, y: 0, dir: "E" }],
      repairStations: [{ x: 2, y: 2 }],
    }),
  };
  state = addPlayer(state, { id: "p2", name: "B", token: "t2" });
  state = startGame(state);
  state = chooseFacing(state, "p1", "E");
  state = chooseFacing(state, "p2", "W");
  return state;
}

describe("board walls", () => {
  it("detects wall between cells", () => {
    const walls = new Set([wallKey({ x: 1, y: 0, dir: "E" })]);
    expect(hasWallBetween(walls, { x: 1, y: 0 }, "E")).toBe(true);
    expect(hasWallBetween(walls, { x: 2, y: 0 }, "W")).toBe(true);
    expect(hasWallBetween(walls, { x: 1, y: 0 }, "N")).toBe(false);
  });
});

describe("movement & push", () => {
  it("blocks movement through a wall", () => {
    let state = twoPlayerGame();
    // Place p1 at (1,0) facing E — wall on E edge of (1,0)
    state = {
      ...state,
      players: state.players.map((p) =>
        p.id === "p1"
          ? { ...p, position: { x: 1, y: 0 }, facing: "E" as const }
          : p,
      ),
    };
    const { state: next, events } = stepOnce(state, "p1", "E");
    expect(next.players.find((p) => p.id === "p1")!.position).toEqual({
      x: 1,
      y: 0,
    });
    expect(events.some((e) => e.type === "blocked")).toBe(true);
  });

  it("kills a robot pushed into a hole", () => {
    let state = twoPlayerGame();
    // p1 at (3,1) facing E, p2 at (4,1) which is a hole — actually put p2 on (3,1) and push into hole at (4,1)
    state = {
      ...state,
      players: state.players.map((p) => {
        if (p.id === "p1")
          return { ...p, position: { x: 2, y: 1 }, facing: "E" as const, alive: true };
        return { ...p, position: { x: 3, y: 1 }, facing: "N" as const, alive: true };
      }),
    };
    const { state: next, events } = moveRobot(state, "p1", 1);
    expect(next.players.find((p) => p.id === "p2")!.alive).toBe(false);
    expect(events.some((e) => e.type === "death" && e.playerId === "p2")).toBe(
      true,
    );
    expect(next.players.find((p) => p.id === "p1")!.position).toEqual({
      x: 3,
      y: 1,
    });
  });

  it("kills robot that steps onto a hole", () => {
    let state = twoPlayerGame();
    state = {
      ...state,
      players: state.players.map((p) =>
        p.id === "p1"
          ? { ...p, position: { x: 3, y: 1 }, facing: "E" as const }
          : { ...p, position: { x: 0, y: 4 }, facing: "N" as const },
      ),
    };
    const { state: next } = moveRobot(state, "p1", 1);
    expect(next.players.find((p) => p.id === "p1")!.alive).toBe(false);
  });
});

describe("deck & deal", () => {
  it("builds a full deck with correct counts", () => {
    const deck = createDeck(createRng(1));
    expect(deck.length).toBe(18 + 12 + 6 + 6 + 18 + 18 + 6);
    expect(deck.filter((c) => c.type === "move3").length).toBe(6);
    expect(deck.filter((c) => c.type === "uTurn").length).toBe(6);
    const movePriorities = deck
      .filter((c) => c.type.startsWith("move") || c.type === "backup")
      .map((c) => c.priority);
    expect(new Set(movePriorities).size).toBe(movePriorities.length);
  });

  it("deals 8 - damage cards", () => {
    let state = twoPlayerGame();
    // beginRound already ran after facing; re-deal with damage
    state = {
      ...state,
      players: state.players.map((p) =>
        p.id === "p1" ? { ...p, damage: 3 } : p,
      ),
      round: state.round,
    };
    // Force new round deal
    state = {
      ...state,
      phase: "chooseFacing" as const,
      players: state.players.map((p) => ({
        ...p,
        facingChosen: true,
        facing: p.facing ?? ("N" as const),
      })),
    };
    state = beginRound(state);
    expect(state.players.find((p) => p.id === "p1")!.hand.length).toBe(5);
    expect(state.players.find((p) => p.id === "p2")!.hand.length).toBe(8);
  });
});

describe("coalesced moves", () => {
  it("emits a single move event spanning multiple squares", () => {
    let state = twoPlayerGame();
    state = {
      ...state,
      holeSet: new Set(),
      wallSet: new Set(),
      players: state.players.map((p) =>
        p.id === "p1"
          ? { ...p, position: { x: 0, y: 2 }, facing: "E" as const, alive: true }
          : { ...p, position: { x: 4, y: 4 }, facing: "N" as const, alive: true },
      ),
    };
    const { state: next, events } = moveRobot(state, "p1", 3);
    const moves = events.filter((e) => e.type === "move");
    expect(moves.length).toBe(1);
    expect(moves[0]).toMatchObject({
      type: "move",
      from: { x: 0, y: 2 },
      to: { x: 3, y: 2 },
      distance: 3,
    });
    expect(next.players.find((p) => p.id === "p1")!.position).toEqual({
      x: 3,
      y: 2,
    });
  });
});

describe("lasers", () => {
  it("damages a robot with clear LOS from a facing robot", () => {
    let state = twoPlayerGame();
    state = {
      ...state,
      wallSet: new Set(),
      holeSet: new Set(),
      players: state.players.map((p) => {
        if (p.id === "p1")
          return {
            ...p,
            position: { x: 0, y: 2 },
            facing: "E" as const,
            alive: true,
            damage: 0,
          };
        return {
          ...p,
          position: { x: 3, y: 2 },
          facing: "N" as const,
          alive: true,
          damage: 0,
        };
      }),
    };
    const { state: next, events } = resolveLasers(state);
    expect(events.some((e) => e.type === "laser" && e.targetId === "p2")).toBe(
      true,
    );
    expect(next.players.find((p) => p.id === "p2")!.damage).toBe(1);
    expect(next.players.find((p) => p.id === "p1")!.damage).toBe(0);
  });

  it("does not damage through a wall", () => {
    let state = twoPlayerGame();
    const walls = new Set([wallKey({ x: 1, y: 2, dir: "E" })]);
    state = {
      ...state,
      wallSet: walls,
      holeSet: new Set(),
      players: state.players.map((p) => {
        if (p.id === "p1")
          return {
            ...p,
            position: { x: 0, y: 2 },
            facing: "E" as const,
            damage: 0,
          };
        return {
          ...p,
          position: { x: 3, y: 2 },
          facing: "W" as const,
          damage: 0,
        };
      }),
    };
    const { state: next } = resolveLasers(state);
    expect(next.players.find((p) => p.id === "p2")!.damage).toBe(0);
    expect(next.players.find((p) => p.id === "p1")!.damage).toBe(0);
  });
});

describe("program validation", () => {
  it("accepts unlocked cards from the hand", () => {
    let state = twoPlayerGame();
    const p1 = state.players.find((p) => p.id === "p1")!;
    expect(p1.hand.length).toBe(8);
    const ids = p1.hand.slice(0, 4).map((c) => c.id);
    state = submitProgram(state, "p1", ids);
    expect(state.players.find((p) => p.id === "p1")!.programSubmitted).toBe(
      true,
    );
  });

  it("keeps locked registers from the previous program", () => {
    let state = twoPlayerGame();
    const p1 = state.players.find((p) => p.id === "p1")!;
    const firstProgram = p1.hand.slice(0, 4);
    state = submitProgram(
      state,
      "p1",
      firstProgram.map((c) => c.id),
    );
    const p2 = state.players.find((p) => p.id === "p2")!;
    state = submitProgram(
      state,
      "p2",
      p2.hand.slice(0, 4).map((c) => c.id),
    );

    // Force next programming round with high damage on p1
    state = {
      ...state,
      phase: "programming",
      players: state.players.map((p) =>
        p.id === "p1"
          ? {
              ...p,
              damage: 5,
              program: firstProgram as (typeof p.program),
              programSubmitted: false,
              hand: [],
            }
          : {
              ...p,
              damage: 0,
              programSubmitted: false,
              hand: [],
            },
      ),
      round: state.round,
    };
    state = beginRound(state);
    const after = state.players.find((p) => p.id === "p1")!;
    expect(after.hand.length).toBe(3);
    expect(after.program[3]?.id).toBe(firstProgram[3]!.id);
    expect(after.program[0]).toBeNull();
    expect(after.program[1]).toBeNull();
    expect(after.program[2]).toBeNull();

    const ids = after.hand.slice(0, 3).map((c) => c.id);
    state = submitProgram(state, "p1", ids);
    const submitted = state.players.find((p) => p.id === "p1")!;
    expect(submitted.program[0]?.id).toBe(ids[0]);
    expect(submitted.program[3]?.id).toBe(firstProgram[3]!.id);
  });
});

describe("default board", () => {
  it("places repair at center and respects caps", () => {
    const b = defaultBoard(9);
    expect(b.repairStations[0]).toEqual({ x: 4, y: 4 });
    expect(b.holes.length).toBeLessThanOrEqual(8);
    expect(b.walls.length).toBeLessThanOrEqual(14);
    expect(b.holes.every((h) => !(h.x === 4 && h.y === 4))).toBe(true);
  });

  it("cellKey roundtrips", () => {
    expect(cellKey({ x: 3, y: 7 })).toBe("3,7");
  });
});

describe("option cards", () => {
  it("deals one option card to each player at game start", () => {
    const state = twoPlayerGame();
    for (const p of state.players) {
      expect(p.optionCards.length).toBe(1);
    }
    expect(state.optionDeck.length).toBeGreaterThan(0);
  });

  it("Faster Processor increases effective priority by 200", () => {
    let state = twoPlayerGame();
    state = {
      ...state,
      players: state.players.map((p) =>
        p.id === "p1"
          ? {
              ...p,
              optionCards: [createOptionCard("fasterProcessor")],
            }
          : p,
      ),
    };
    const p1 = state.players.find((p) => p.id === "p1")!;
    expect(effectivePriority(500, p1)).toBe(700);
  });

  it("Jet Boots lets Move 2 pass over a hole but not land in one", () => {
    let state = twoPlayerGame();
    // hole at (1,2); p1 at (0,2) facing E with jet boots, move 2 → should land on (2,2)
    state = {
      ...state,
      holeSet: new Set([cellKey({ x: 1, y: 2 })]),
      wallSet: new Set(),
      players: state.players.map((p) => {
        if (p.id === "p1")
          return {
            ...p,
            position: { x: 0, y: 2 },
            facing: "E" as const,
            alive: true,
            optionCards: [createOptionCard("jetBoots")],
          };
        return {
          ...p,
          position: { x: 4, y: 4 },
          facing: "N" as const,
          alive: true,
        };
      }),
    };
    const { state: next } = moveRobot(state, "p1", 2);
    const p1 = next.players.find((p) => p.id === "p1")!;
    expect(p1.alive).toBe(true);
    expect(p1.position).toEqual({ x: 2, y: 2 });

    // Landing on a hole still kills
    state = {
      ...state,
      holeSet: new Set([cellKey({ x: 2, y: 2 })]),
      players: state.players.map((p) =>
        p.id === "p1"
          ? {
              ...p,
              position: { x: 0, y: 2 },
              facing: "E" as const,
              optionCards: [createOptionCard("jetBoots")],
            }
          : p,
      ),
    };
    const { state: landed } = moveRobot(state, "p1", 2);
    expect(landed.players.find((p) => p.id === "p1")!.alive).toBe(false);
  });

  it("Armor Coating prevents damage and discards after 3", () => {
    let state = twoPlayerGame();
    const armor = createOptionCard("armorCoating");
    expect(armor.charges).toBe(3);
    state = {
      ...state,
      players: state.players.map((p) =>
        p.id === "p1" ? { ...p, optionCards: [armor], damage: 0 } : p,
      ),
    };

    let result = applyDamage(state, "p1", 2);
    state = result.state;
    expect(result.damageTaken).toBe(0);
    expect(state.players.find((p) => p.id === "p1")!.damage).toBe(0);
    expect(
      state.players.find((p) => p.id === "p1")!.optionCards[0]?.charges,
    ).toBe(1);

    result = applyDamage(state, "p1", 2);
    state = result.state;
    expect(result.damageTaken).toBe(1);
    expect(state.players.find((p) => p.id === "p1")!.damage).toBe(1);
    expect(state.players.find((p) => p.id === "p1")!.optionCards.length).toBe(
      0,
    );
    expect(result.events.some((e) => e.type === "optionDiscarded")).toBe(true);
  });

  it("Double-Barreled Laser deals 2 damage", () => {
    let state = twoPlayerGame();
    state = {
      ...state,
      wallSet: new Set(),
      holeSet: new Set(),
      players: state.players.map((p) => {
        if (p.id === "p1")
          return {
            ...p,
            position: { x: 0, y: 2 },
            facing: "E" as const,
            alive: true,
            damage: 0,
            optionCards: [createOptionCard("doubleBarreledLaser")],
          };
        return {
          ...p,
          position: { x: 3, y: 2 },
          facing: "N" as const,
          alive: true,
          damage: 0,
        };
      }),
    };
    const { state: next } = resolveLasers(state);
    expect(next.players.find((p) => p.id === "p2")!.damage).toBe(2);
  });

  it("Force Beam pauses for a push-or-damage choice", () => {
    let state = twoPlayerGame();
    state = {
      ...state,
      wallSet: new Set(),
      holeSet: new Set(),
      resolveStep: "lasers" as const,
      laserQueue: null,
      pendingLaserChoice: null,
      players: state.players.map((p) => {
        if (p.id === "p1")
          return {
            ...p,
            position: { x: 0, y: 2 },
            facing: "E" as const,
            alive: true,
            optionCards: [createOptionCard("forceBeam")],
          };
        return {
          ...p,
          position: { x: 2, y: 2 },
          facing: "N" as const,
          alive: true,
          damage: 0,
        };
      }),
    };

    const paused = advanceLasers(state);
    expect(paused.laserComplete).toBe(false);
    expect(paused.state.pendingLaserChoice).toMatchObject({
      sourceId: "p1",
      targetId: "p2",
      canPush: true,
      canPull: false,
    });
    expect(paused.state.players.find((p) => p.id === "p2")!.damage).toBe(0);

    const pushed = answerLaserChoice(paused.state, "p1", "push");
    expect(pushed.state.pendingLaserChoice).toBeNull();
    expect(pushed.laserComplete).toBe(true);
    expect(pushed.state.players.find((p) => p.id === "p2")!.damage).toBe(0);
    expect(pushed.state.players.find((p) => p.id === "p2")!.position).toEqual({
      x: 3,
      y: 2,
    });
    expect(pushed.events.some((e) => e.type === "laserPush")).toBe(true);
  });

  it("Tractor Beam can choose damage instead of pull", () => {
    let state = twoPlayerGame();
    state = {
      ...state,
      wallSet: new Set(),
      holeSet: new Set(),
      resolveStep: "lasers" as const,
      laserQueue: null,
      pendingLaserChoice: null,
      players: state.players.map((p) => {
        if (p.id === "p1")
          return {
            ...p,
            position: { x: 0, y: 2 },
            facing: "E" as const,
            alive: true,
            optionCards: [createOptionCard("tractorBeam")],
          };
        return {
          ...p,
          position: { x: 3, y: 2 },
          facing: "N" as const,
          alive: true,
          damage: 0,
        };
      }),
    };

    const paused = advanceLasers(state);
    expect(paused.state.pendingLaserChoice?.canPull).toBe(true);

    const damaged = answerLaserChoice(paused.state, "p1", "damage");
    expect(damaged.laserComplete).toBe(true);
    expect(damaged.state.players.find((p) => p.id === "p2")!.damage).toBe(1);
    expect(damaged.state.players.find((p) => p.id === "p2")!.position).toEqual({
      x: 3,
      y: 2,
    });
  });

  it("awards an option when ending a round on a repair station", () => {
    let state = twoPlayerGame();
    const before = state.players.find((p) => p.id === "p1")!.optionCards.length;
    state = {
      ...state,
      players: state.players.map((p) =>
        p.id === "p1"
          ? { ...p, position: { x: 2, y: 2 }, alive: true }
          : { ...p, position: { x: 0, y: 0 }, alive: true },
      ),
    };
    const { state: next, events } = awardRepairOptions(state);
    expect(
      next.players.find((p) => p.id === "p1")!.optionCards.length,
    ).toBe(before + 1);
    expect(events.some((e) => e.type === "optionGained" && e.playerId === "p1")).toBe(
      true,
    );
    expect(
      next.players.find((p) => p.id === "p2")!.optionCards.length,
    ).toBe(state.players.find((p) => p.id === "p2")!.optionCards.length);
  });
});
