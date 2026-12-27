import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import rawPuzzles from "../../fixtures/tactical-puzzles.v1.json" with { type: "json" };
import {
  applyPuzzleCommand,
  buildPuzzleScenario,
  createPuzzleState,
  getTacticalPuzzle,
  startPuzzleSession,
  tacticalPuzzles,
  verifyPuzzleSequence,
} from "../../src/engine/puzzles";
import { forecastAttack } from "../../src/engine/game";
import type { Command } from "../../src/engine/types";
import { loadPuzzleCompletions, PUZZLES_STORAGE_KEY, recordPuzzleSolve } from "../../src/ui/puzzleStorage";

interface PuzzleOracle {
  readonly winningCommands: readonly Command[];
  readonly failingCommands: readonly Command[];
}

const oracles = rawPuzzles.referenceOracles as Record<string, PuzzleOracle>;

describe("CARD-52 pure tactical puzzles engine", () => {
  it("keeps src/engine/puzzles.ts 100% pure TypeScript with zero React, DOM, storage, UI, or AI imports", () => {
    const src = readFileSync(path.resolve("src/engine/puzzles.ts"), "utf8");
    expect(src).not.toMatch(/\bfrom\s+["']react["']|\blocalStorage\b|\bwindow\b|\bdocument\b|\.\.\/ui\/|\.\.\/ai\//);
  });

  it("loads all 4 curated tactical drills with valid scenarios, seeds, and distinct IDs", () => {
    expect(tacticalPuzzles).toHaveLength(4);
    expect(tacticalPuzzles.map((p) => p.id)).toEqual([
      "banner-aura-kill",
      "fracture-the-tower-clock",
      "paladins-last-stand",
      "bridge-memory-crossing",
    ]);
    for (const puzzle of tacticalPuzzles) {
      const scenario = buildPuzzleScenario(puzzle);
      const state = createPuzzleState(puzzle);
      expect(state.seed).toBe(puzzle.seed);
      expect(state.rngState).toBe(puzzle.seed);
      expect(state.round).toBe(puzzle.startingRound);
      expect(state.activeSide).toBe(puzzle.playerSide);
      expect(scenario.startingUnits.length).toBe(puzzle.units.length);
    }
  });

  it("verifies both the winning command sequence and the naive failing sequence for every drill", () => {
    for (const puzzle of tacticalPuzzles) {
      const oracle = oracles[puzzle.id];
      expect(oracle, `Missing referenceOracle for ${puzzle.id}`).toBeDefined();

      const win = verifyPuzzleSequence(puzzle, oracle.winningCommands);
      expect(win.ok, `${puzzle.id} winning sequence failed: ${win.ok ? "" : win.error}`).toBe(true);
      if (win.ok) {
        expect(win.session.status, `${puzzle.id} should be solved`).toBe("solved");
        expect(win.session.playerOrders).toBe(oracle.winningCommands.length);
      }

      const fail = verifyPuzzleSequence(puzzle, oracle.failingCommands);
      expect(fail.ok, `${puzzle.id} failing sequence returned error: ${fail.ok ? "" : fail.error}`).toBe(true);
      if (fail.ok) {
        expect(fail.session.status, `${puzzle.id} naive sequence should fail`).toBe("failed");
      }
    }
  });

  it("blocks alternative shortcuts and preserves determinism across all 4 drills", () => {
    // Puzzle 1: Banner Aura Kill — skipping FC and ending turn fails; FC cannot reach B4 directly
    const p1 = getTacticalPuzzle("banner-aura-kill")!;
    const p1EndEarly = verifyPuzzleSequence(p1, [{ type: "end_turn" }]);
    expect(p1EndEarly.ok && p1EndEarly.session.status).toBe("failed");

    // Puzzle 2: Fracture the Tower Clock — ending turn on Defender does NOT grant a free hold_signal win
    const p2 = getTacticalPuzzle("fracture-the-tower-clock")!;
    const p2Pass = verifyPuzzleSequence(p2, [{ type: "end_turn" }]);
    expect(p2Pass.ok && p2Pass.session.status).toBe("failed");
    const p2Win = verifyPuzzleSequence(p2, oracles[p2.id].winningCommands);
    expect(p2Win.ok && p2Win.session.state.tower.capturerUnitId).toBeNull();
    expect(p2Win.ok && p2Win.session.state.tower.remainingPoints).toBe(20);

    // Puzzle 3: Paladin's Last Stand — fleeing FC into G4 Woods without conducting still loses N1 to BR
    const p3 = getTacticalPuzzle("paladins-last-stand")!;
    const p3HideWoods = verifyPuzzleSequence(p3, [
      { type: "unit_action", action: "wait", unitId: "FC", path: ["G5", "G4"] },
    ]);
    expect(p3HideWoods.ok && p3HideWoods.session.status).toBe("failed");
    const p3Win = verifyPuzzleSequence(p3, oracles[p3.id].winningCommands);
    expect(p3Win.ok && p3Win.session.status).toBe("solved");
    if (p3Win.ok) {
      expect(p3Win.session.state.units.find((u) => u.id === "FC")?.strength).toBe(3);
      expect(p3Win.session.state.units.find((u) => u.id === "N1")?.strength).toBe(1);
    }

    // Puzzle 4: Bridge Memory Crossing — casting Shelter Chord instead of Imprint Bridge Memory does NOT solve the bridge drill
    const p4 = getTacticalPuzzle("bridge-memory-crossing")!;
    const p4Shelter = verifyPuzzleSequence(p4, [
      { type: "unit_action", action: "shelter", unitId: "N1", targetUnitId: "FC", path: ["E3", "D3"] },
      { type: "unit_action", action: "wait", unitId: "FC", path: ["C3", "D3", "E3", "F3", "G3"] },
    ]);
    expect(p4Shelter.ok && p4Shelter.session.status).toBe("failed");
    // Crossing to H3 instead of G3 after imprinting F3 ALSO solves cleanly!
    const p4AltHex = verifyPuzzleSequence(p4, [
      { type: "unit_action", action: "imprint_bridge", unitId: "N1", path: ["E3", "F3"] },
      { type: "unit_action", action: "wait", unitId: "FC", path: ["C3", "D3", "E3", "F3", "G3", "H3"] },
    ]);
    expect(p4AltHex.ok && p4AltHex.session.status).toBe("solved");
    if (p4AltHex.ok) {
      expect(p4AltHex.session.state.units.find((u) => u.id === "FC")?.strength).toBe(1);
      expect(p4AltHex.session.events.some((e) => e.type === "bridge_imprint_triggered" && e.wardGranted)).toBe(true);
    }
  });

  it("leaves state and rngState untouched on previews, illegal commands, and post-conclusion commands", () => {
    const puzzle = getTacticalPuzzle("fracture-the-tower-clock")!;
    const session = startPuzzleSession(puzzle);
    const rngBefore = session.state.rngState;

    const preview = forecastAttack(session.scenario, session.state, {
      type: "unit_action",
      action: "fracture",
      unitId: "WB",
      path: ["B3"],
      targetUnitId: "S1",
    });
    expect(preview.ok).toBe(true);
    expect(session.state.rngState).toBe(rngBefore);

    const illegal = applyPuzzleCommand(session, {
      type: "unit_action",
      action: "attack",
      unitId: "G1",
      path: ["C3"],
      targetUnitId: "S1",
    });
    expect(illegal.ok).toBe(false);
    expect(session.state.rngState).toBe(rngBefore);

    const solved = applyPuzzleCommand(session, oracles[puzzle.id].winningCommands[0]!);
    expect(solved.ok).toBe(true);
    if (solved.ok) {
      expect(solved.session.status).toBe("solved");
      const rngAfterSolve = solved.session.state.rngState;
      const afterEnd = applyPuzzleCommand(solved.session, { type: "end_turn" });
      expect(afterEnd.ok).toBe(false);
      expect(solved.session.state.rngState).toBe(rngAfterSolve);
    }
  });

  it("tracks isolated puzzle completions lazily under regimental-warfare/puzzles.v1 without touching other saves", () => {
    const store = new Map<string, string>();
    store.set("regimental-warfare/red-gorge.v1/save", "{\"sentinel\":true}");
    const storage: Storage = {
      get length() { return store.size; },
      clear: () => store.clear(),
      key: (i) => [...store.keys()][i] ?? null,
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => { store.set(k, v); },
      removeItem: (k) => { store.delete(k); },
    };

    // Reading before any solve writes nothing
    expect(loadPuzzleCompletions(storage)).toEqual({});
    expect(store.has(PUZZLES_STORAGE_KEY)).toBe(false);

    const first = recordPuzzleSolve("banner-aura-kill", 2, "2026-12-25", storage);
    expect(first).toMatchObject({ updated: true, persisted: true, record: { puzzleId: "banner-aura-kill", bestOrders: 2 } });
    expect(store.get("regimental-warfare/red-gorge.v1/save")).toBe("{\"sentinel\":true}");

    // Worse or equal order count does not overwrite
    const worse = recordPuzzleSolve("banner-aura-kill", 3, "2026-12-25", storage);
    expect(worse.updated).toBe(false);
    expect(worse.record.bestOrders).toBe(2);

    // Strictly fewer orders improves personal best
    const better = recordPuzzleSolve("banner-aura-kill", 1, "2026-12-25", storage);
    expect(better.updated).toBe(true);
    expect(better.record.bestOrders).toBe(1);
    expect(loadPuzzleCompletions(storage)["banner-aura-kill"]?.bestOrders).toBe(1);
  });
});
