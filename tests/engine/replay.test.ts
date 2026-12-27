import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import goldens from "../../fixtures/replays/red-gorge.v1.json";
import { applyCommand } from "../../src/engine/game";
import { exportSave, importSave, replayCommands } from "../../src/engine/replay";
import { createGameState, redGorge } from "../../src/engine/scenario";
import type { Command, GameState, Unit } from "../../src/engine/types";
import { evaluateVictory } from "../../src/engine/victory";

const end = { type: "end_turn" } as const;
const capture = (...path: string[]): Command => ({ type: "unit_action", action: "capture", unitId: "S1", path });
const wait = (unitId: string, ...path: string[]): Command => ({ type: "unit_action", action: "wait", unitId, path });
const attack = (unitId: string, targetUnitId: string, ...path: string[]): Command =>
  ({ type: "unit_action", action: "attack", unitId, path, targetUnitId });

function setup(seed: number, updates: Record<string, Partial<Unit>>, removed: string[] = []): GameState {
  const state = createGameState(redGorge, seed);
  return {
    ...state,
    units: state.units.filter((unit) => !removed.includes(unit.id)).map((unit) => ({ ...unit, ...updates[unit.id] })),
  };
}

function issue(state: GameState, command: Command) {
  const result = applyCommand(redGorge, state, command);
  if (!result.ok) throw new Error(result.error);
  return result;
}

function nextRound(state: GameState): GameState {
  return issue(issue(state, end).state, end).state;
}

describe("Tower capture and victory", () => {
  test("the unscreened round 2 arrival advances the Tower from 12 to 4 to 0", () => {
    const opening = setup(1337, {}, ["G1", "G2"]);
    const onBridge = issue(opening, wait("S1", "D7", "D6", "D5", "D4")).state;
    const first = issue(nextRound(onBridge), capture("D4", "D3", "D2")).state;
    const second = issue(nextRound(first), capture("D2")).state;
    const won = issue(nextRound(second), capture("D2")).state;
    expect([first, second, won].map((state) => state.tower.remainingPoints)).toEqual([12, 4, 0]);
    expect(won.round).toBe(4);
    expect(won.outcome).toEqual({ winner: "attacker", reason: "tower_captured" });
    expect(applyCommand(redGorge, won, end)).toEqual({ ok: false, error: "The match has ended" });
  });

  test("a wound changes future capture speed while the same regiment stays put", () => {
    const start = setup(1, { S1: { hex: "D2" }, G1: { hex: "D3" } });
    const captured = issue(start, capture("D2")).state;
    const wounded = issue(issue(captured, end).state, attack("G1", "S1", "D3")).state;
    expect(wounded.tower).toMatchObject({ remainingPoints: 12, capturerUnitId: "S1" });
    expect(wounded.units.find(({ id }) => id === "S1")?.strength).toBe(5);
    const first = issue(issue(wounded, end).state, capture("D2")).state;
    const second = issue(nextRound(first), capture("D2")).state;
    const won = issue(nextRound(second), capture("D2")).state;
    expect([first, second, won].map((state) => state.tower.remainingPoints)).toEqual([7, 2, 0]);
  });

  test("waiting preserves capture, while leaving, looping off the Tower, or dying resets it", () => {
    const start = setup(1, { S1: { hex: "D2" }, G1: { hex: "D3" } });
    const ready = nextRound(issue(start, capture("D2")).state);
    const waiting = issue(ready, wait("S1", "D2"));
    expect(waiting.state.tower).toMatchObject({ remainingPoints: 12, capturerUnitId: "S1" });
    for (const order of [wait("S1", "D2", "D1"), wait("S1", "D2", "D1", "D2")]) {
      const result = issue(ready, order);
      expect(result.state.tower).toMatchObject({ remainingPoints: 20, capturerUnitId: null });
      expect(result.events[0]).toEqual({ type: "tower_reset", remainingPoints: 20 });
    }

    const exposed = setup(1, { S1: { hex: "D2", strength: 1 }, G1: { hex: "D3" } });
    const defending = issue(issue(exposed, capture("D2")).state, end).state;
    const removed = issue(defending, attack("G1", "S1", "D3")).state;
    expect(removed.units.some(({ id }) => id === "S1")).toBe(false);
    expect(removed.tower).toMatchObject({ remainingPoints: 20, capturerUnitId: null });
  });

  test("a last-round capture wins immediately, otherwise Defender wins at the deadline", () => {
    const start = setup(1337, { S1: { hex: "D2", strength: 4 } });
    const roundFive: GameState = {
      ...start, round: 5, tower: { ...start.tower, remainingPoints: 4, capturerUnitId: "S1" },
    };
    expect(issue(roundFive, capture("D2")).state.outcome?.reason).toBe("tower_captured");
    const defender = issue(roundFive, end).state;
    expect(defender.outcome).toBeNull();
    const expired = issue(defender, end);
    expect(expired.state).toMatchObject({ round: 5, activeSide: "defender", outcome: { reason: "hold_signal" } });
    expect(expired.events[0]).toMatchObject({ type: "turn_ended", nextSide: null, nextRound: null });
  });

  test("checks commander loss after retaliation and Defender elimination without either goblin", () => {
    const danger = setup(5, { FC: { hex: "D4", strength: 1 }, G1: { hex: "D3" } });
    const broken = issue(danger, attack("FC", "G1", "D4"));
    expect(broken.events).toContainEqual(expect.objectContaining({ type: "strike", retaliation: true, targetRemaining: 0 }));
    expect(broken.state.outcome).toEqual({ winner: "defender", reason: "commander_broken" });
    const lastGuard = setup(14, { B1: { hex: "D3" }, G1: { strength: 1 } }, ["S1", "S2", "WB", "G2"]);
    expect(issue(lastGuard, attack("B1", "G1", "D3")).state.outcome)
      .toEqual({ winner: "attacker", reason: "defenders_routed" });
  });

  test("keeps canonical precedence when multiple victory conditions are true", () => {
    const start = createGameState(redGorge, 1);
    const empty = { ...start, units: [] };
    expect(evaluateVictory(redGorge, empty, true)?.reason).toBe("commander_broken");
    expect(evaluateVictory(redGorge, { ...empty, tower: { ...empty.tower, remainingPoints: 0 } }, true)?.reason)
      .toBe("tower_captured");
    const commanderless = { ...redGorge, startingUnits: redGorge.startingUnits.filter((unit) => !unit.isCommander) };
    const defendersOnly = { ...start, units: start.units.filter(({ side }) => side === "defender") };
    expect(evaluateVictory(commanderless, defendersOnly, true)?.reason).toBe("attackers_routed");
    expect(evaluateVictory(commanderless, empty, true)?.reason).toBe("defenders_routed");
  });
});

describe("replay and versioned saves", () => {
  const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

  test.each(goldens)("replays the fixed $outcome history byte-for-byte", (golden) => {
    const replay = replayCommands(redGorge, golden.seed, golden.commands);
    if (!replay.ok) throw new Error(replay.error);
    expect(replay.state.outcome?.reason).toBe(golden.outcome);
    expect(hash(replay.state)).toBe(golden.stateSha256);
    expect(hash(replay.events)).toBe(golden.eventsSha256);
  });

  test("round-trips a mid-match save and preserves the next roll", () => {
    const commands = [attack("SC", "G1", "D9"), end];
    const baseline = replayCommands(redGorge, 1337, commands);
    const restored = importSave(redGorge, exportSave(redGorge, 1337, "solo_defender", commands));
    if (!baseline.ok || !restored.ok) throw new Error("Expected a legal match prefix");
    expect(restored.save).toMatchObject({ mode: "solo_defender", seed: 1337, commands });
    expect(JSON.stringify(restored.state)).toBe(JSON.stringify(baseline.state));
    expect(JSON.stringify(restored.events)).toBe(JSON.stringify(baseline.events));
    const next = attack("WB", "S1", "B3");
    expect(issue(restored.state, next)).toEqual(issue(baseline.state, next));
  });

  test("rejects bad versions, input structure, illegal commands and trailing commands after the outcome", () => {
    const json = exportSave(redGorge, 1337, "local_two_player", []);
    const saved = JSON.parse(json);
    expect(importSave(redGorge, JSON.stringify({ ...saved, scenarioVersion: "2.0.0" })))
      .toEqual({ ok: false, error: "Save scenario version does not match" });
    expect(importSave(redGorge, JSON.stringify({ ...saved, rulesVersion: "2.0.0" })))
      .toEqual({ ok: false, error: "Save rules version does not match" });
    expect(importSave(redGorge, "[")).toEqual({ ok: false, error: "Save is not valid JSON" });
    expect(replayCommands(redGorge, 1337, [{ type: "unit_action", action: "capture", unitId: "S1", path: [] }]))
      .toEqual({ ok: false, error: "Command 1 has an invalid format" });
    expect(replayCommands(redGorge, 1337, [capture("D7")]))
      .toEqual({ ok: false, error: "Command 1: Only attacking infantry on the Tower can capture it" });
    expect(replayCommands(redGorge, 1337, Array.from({ length: 11 }, () => end)))
      .toEqual({ ok: false, error: "Command 11: The match has ended" });
  });
});
