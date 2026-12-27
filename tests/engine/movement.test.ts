import { describe, expect, test } from "vitest";
import fixture from "../../fixtures/red-gorge.v1.json";
import { applyCommand } from "../../src/engine/game";
import { hexDistance, neighbors } from "../../src/engine/hex";
import { inspectRange, reachableHexes, validatePath } from "../../src/engine/movement";
import { createGameState, loadScenario, redGorge } from "../../src/engine/scenario";
import type { Command, GameState } from "../../src/engine/types";

const SEED = 1337;
const opening = () => createGameState(redGorge, SEED);
const wait = (unitId: string, ...path: string[]): Command => ({ type: "unit_action", action: "wait", unitId, path });
const endTurn: Command = { type: "end_turn" };

function issue(state: GameState, command: Command): GameState {
  const result = applyCommand(redGorge, state, command);
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

function place(state: GameState, unitId: string, hex: string, remove: readonly string[] = []): GameState {
  return {
    ...state,
    units: state.units.filter((unit) => !remove.includes(unit.id)).map((unit) =>
      unit.id === unitId ? { ...unit, hex } : unit,
    ),
  };
}

describe("scenario and hex geometry", () => {
  test("loads all 63 cells and the eight fixture deployments", () => {
    const state = opening();
    expect(redGorge.cells).toHaveLength(63);
    expect(new Set(redGorge.cells.map((cell) => cell.id)).size).toBe(63);
    for (const cell of redGorge.cells) {
      expect(cell.id).toBe(`${fixture.grid.colLabels[cell.col]}${cell.row + 1}`);
      expect(cell.terrain).toBe(Object.entries(fixture.terrainOverrides)
        .find(([hex]) => hex === cell.id)?.[1] ?? fixture.defaultTerrain);
    }
    expect(state.units.map(({ id, hex, strength }) => [id, hex, strength])).toEqual([
      ["WB", "B3", 10], ["G1", "C4", 10], ["G2", "E3", 10], ["B1", "C7", 10],
      ["FC", "F7", 10], ["SC", "D9", 8], ["S1", "D7", 8], ["S2", "E7", 8],
    ]);
    expect(state.tower).toEqual({ hex: "D2", maxPoints: 20, remainingPoints: 20, capturerUnitId: null });
    expect([state.seed, state.rngState, state.round, state.activeSide]).toEqual([SEED, SEED, 1, "attacker"]);
    expect(Object.isFrozen(state) && Object.isFrozen(state.units) && Object.isFrozen(state.units[0])).toBe(true);
  });

  test("rejects fixture errors at their source and validates the seed", () => {
    expect(() => loadScenario({ ...fixture, terrainOverrides: { H1: "woods" } })).toThrow("terrainOverrides.H1");
    expect(() => loadScenario({ ...fixture, units: [fixture.units[0], fixture.units[0]] })).toThrow("units.WB.id");
    expect(() => loadScenario({
      ...fixture,
      roles: { ...fixture.roles, battery: { ...fixture.roles.battery, minRange: 6 } },
    })).toThrow("roles.battery.maxRange");
    expect(() => createGameState(redGorge, 0x1_0000_0000)).toThrow("unsigned 32-bit");
  });

  test("returns symmetric cube distances and exact odd-r neighbors", () => {
    const cell = (hex: string) => redGorge.cellsById[hex]!;
    expect(hexDistance(cell("B3"), cell("C7"))).toBe(4);
    expect(hexDistance(cell("B3"), cell("F7"))).toBe(6);
    expect(hexDistance(cell("D9"), cell("B3"))).toBe(6);
    expect(neighbors(redGorge, cell("D4")).map(({ id }) => id)).toEqual(["D3", "E3", "C4", "E4", "D5", "E5"]);
    expect(neighbors(redGorge, cell("D5")).map(({ id }) => id)).toEqual(["C4", "D4", "C5", "E5", "C6", "D6"]);
    for (const a of redGorge.cells) {
      const adjacent = neighbors(redGorge, a);
      for (const b of redGorge.cells) {
        const distance = hexDistance(a, b);
        expect(distance).toBe(hexDistance(b, a));
        expect(adjacent.includes(b)).toBe(distance === 1);
      }
    }
  });
});

describe("weighted paths and zone of control", () => {
  test("uses role terrain costs and respects both enemy and friendly occupancy", () => {
    const state = opening();
    const defenderTurn = issue(state, endTurn);
    expect(reachableHexes(redGorge, defenderTurn, "WB")).toContainEqual({
      hex: "B2", cost: 2, path: ["B3", "B2"],
    });
    expect(applyCommand(redGorge, place(state, "B1", "B3", ["WB"]), wait("B1", "B3", "B2")))
      .toEqual({ ok: false, error: "Cannot enter B2" });
    expect(applyCommand(redGorge, place(state, "B1", "C6"), wait("B1", "C6", "C5")))
      .toEqual({ ok: false, error: "Cannot enter C5" });
    expect(applyCommand(redGorge, place(state, "B1", "D4"), wait("B1", "D4", "C4")))
      .toEqual({ ok: false, error: "Cannot enter C4" });
    expect(applyCommand(redGorge, state, wait("B1", "C7", "D7")))
      .toEqual({ ok: false, error: "Cannot stop on occupied hex D7" });
    const moved = issue(state, wait("B1", "C7", "D7", "D8"));
    expect(moved.units.find((unit) => unit.id === "B1")).toMatchObject({ hex: "D8", acted: true });
  });

  test("stops on the live bridge screen and permits a new activation to disengage", () => {
    const state = opening();
    expect(reachableHexes(redGorge, state, "S1")).toContainEqual({
      hex: "D5", cost: 2, path: ["D7", "C6", "D5"],
    });
    expect(reachableHexes(redGorge, state, "S1").some(({ hex }) => hex === "D4")).toBe(false);
    expect(applyCommand(redGorge, state, wait("S1", "D7", "D6", "D5", "D4")))
      .toEqual({ ok: false, error: "Enemy zone of control ends movement at D5" });
    const next = issue(issue(issue(state, wait("S1", "D7", "D6", "D5")), endTurn), endTurn);
    expect(reachableHexes(redGorge, next, "S1")).toContainEqual({
      hex: "D7", cost: 2, path: ["D5", "C6", "D7"],
    });
  });

  test("separates the east Guard screen from the unscreened round-two Tower oracle", () => {
    const state = opening();
    const moveNorth = wait("S1", "D7", "D6", "D5", "D4");
    const roundTwo = (from: GameState) => issue(issue(issue(from, moveNorth), endTurn), endTurn);
    const westCleared = { ...state, units: state.units.filter((unit) => unit.id !== "G1") };
    expect(reachableHexes(redGorge, roundTwo(westCleared), "S1").some(({ hex }) => hex === "D2")).toBe(false);
    const bothCleared = { ...state, units: state.units.filter((unit) => unit.id !== "G1" && unit.id !== "G2") };
    const north = roundTwo(bothCleared);
    const tower = issue(north, wait("S1", "D4", "D3", "D2"));
    expect(tower.round).toBe(2);
    expect(tower.units.find((unit) => unit.id === "S1")?.hex).toBe("D2");
  });

  test("every generated path validates, including the zero-cost origin", () => {
    const state = opening();
    const attacker = state.units.find(({ id }) => id === "S1")!;
    const moves = reachableHexes(redGorge, state, attacker.id);
    expect(moves).toContainEqual({ hex: "D7", cost: 0, path: ["D7"] });
    for (const move of moves) {
      expect(validatePath(redGorge, state, attacker, move.path))
        .toEqual({ ok: true, destination: move.hex, cost: move.cost });
    }
    expect(reachableHexes(redGorge, state, "WB")).toEqual([]);
  });
});

describe("activation and state", () => {
  test("rejects invalid and duplicate actions without consuming a command or RNG", () => {
    const state = opening();
    const before = JSON.stringify(state);
    expect(applyCommand(redGorge, state, wait("WB", "B3")).ok).toBe(false);
    expect(applyCommand(redGorge, state, wait("S1", "D7", "toString")).ok).toBe(false);
    expect(applyCommand(redGorge, state, wait("S1", "D6")).ok).toBe(false);
    expect(JSON.stringify(state)).toBe(before);

    const acted = issue(state, wait("S1", "D7"));
    const snapshot = JSON.stringify(acted);
    expect(applyCommand(redGorge, acted, wait("S1", "D7")).ok).toBe(false);
    expect(reachableHexes(redGorge, acted, "S1")).toEqual([]);
    expect(JSON.stringify(acted)).toBe(snapshot);
    expect([acted.commandCount, acted.rngState, state.commandCount]).toEqual([1, SEED, 0]);
  });

  test("ends turns with unused activations and resets only the next active side", () => {
    const a1 = issue(opening(), wait("S1", "D7"));
    const d1 = issue(a1, endTurn);
    expect([d1.activeSide, d1.round]).toEqual(["defender", 1]);
    const a2 = issue(issue(d1, wait("WB", "B3", "B2")), endTurn);
    expect([a2.activeSide, a2.round, a2.commandCount, a2.rngState]).toEqual(["attacker", 2, 4, SEED]);
    expect(a2.units.find((unit) => unit.id === "S1")?.acted).toBe(false);
    expect(a2.units.find((unit) => unit.id === "WB")?.acted).toBe(true);
    expect(issue(a2, endTurn).units.find((unit) => unit.id === "WB")?.acted).toBe(false);
  });
});

test("inspection respects battery dead zones and fresh melee movement without changing turn state", () => {
  const state = opening();
  const before = structuredClone(state);
  const battery = state.units.find(unit => unit.id === "WB")!;
  const range = inspectRange(redGorge, state, battery);
  expect(range.movement.has("B4")).toBe(true);
  expect(range.threat.has("B4")).toBe(false);
  for (const hex of ["A5", "B5", "C5", "E5", "F5"]) expect(range.threat.has(hex)).toBe(false);
  expect(range.threat.has("D5")).toBe(true);
  expect(range.threat.has("B6")).toBe(true);
  expect(range.threat.has("B9")).toBe(false);
  const spent = issue(state, wait("S1", "D7"));
  const melee = inspectRange(redGorge, spent, spent.units.find(unit => unit.id === "S1")!);
  expect(melee.movement.has("D5")).toBe(true);
  expect(melee.threat.has("C4")).toBe(true);
  expect(reachableHexes(redGorge, spent, "S1")).toEqual([]);
  expect(state).toEqual(before);
});
