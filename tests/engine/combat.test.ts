import { describe, expect, test } from "vitest";
import fixture from "../../fixtures/red-gorge.v1.json";
import { applyCommand, forecastAttack } from "../../src/engine/game";
import { createGameState, redGorge } from "../../src/engine/scenario";
import type { AttackCommand, GameState, Unit } from "../../src/engine/types";

const [boars, auraBoars, chip, battery] = fixture.referenceOracles.fixedDiceCombat;
const [towerOracle] = fixture.referenceOracles.exactForecasts;

function setup(seed: number, updates: Record<string, Partial<Unit>>, activeSide: GameState["activeSide"] = "attacker"): GameState {
  const state = createGameState(redGorge, seed);
  return {
    ...state,
    activeSide,
    units: state.units.map((unit) => ({ ...unit, ...updates[unit.id] })),
  };
}

const attack = (unitId: string, targetUnitId: string, ...path: string[]): AttackCommand =>
  ({ type: "unit_action", action: "attack", unitId, path, targetUnitId });

function execute(state: GameState, command: AttackCommand) {
  const result = applyCommand(redGorge, state, command);
  if (!result.ok) throw new Error(result.error);
  return { ...result, strikes: result.events.filter((event) => event.type === "strike") };
}

function preview(state: GameState, command: AttackCommand) {
  const result = forecastAttack(redGorge, state, command);
  if (!result.ok) throw new Error(result.error);
  return result.forecast;
}

describe("combat resolution", () => {
  test("five Boar hits give 5/0 with two retaliation hits and 5/1 with three", () => {
    const positions = { B1: { hex: "D3" }, G1: { strength: 8, acted: true } };
    const state = setup(14, positions);
    const command = attack("B1", "G1", "D3");
    const result = execute(state, command);
    expect(result.strikes).toMatchObject([
      { rolledHits: boars.attackerHits, bonusHits: boars.attackerBonusHits, loss: boars.expectedDefenderLoss },
      { rolledHits: boars.retaliationHits, loss: boars.expectedAttackerLoss, retaliation: true },
    ]);
    expect(result.strikes[0].dice).toEqual([3, 4, 1, 4, 6, 2, 4, 3, 2, 6]);
    expect(result.strikes[1].dice).toEqual([6, 5, 1]);
    expect(result.state.units.find(({ id }) => id === "G1")?.strength).toBe(boars.expectedDefenderRemaining);
    expect(result.state.units.find(({ id }) => id === "B1")?.acted).toBe(true);
    expect(result.state.rngState).toBe(2335519103);
    expect(execute(state, command)).toEqual(result);

    const threeHits = execute(setup(5, positions), command);
    expect(threeHits.strikes[1]).toMatchObject({ rolledHits: chip.attackerHits, loss: chip.expectedDefenderLoss });
    expect(threeHits.strikes[1].dice).toHaveLength(boars.expectedDefenderRemaining!);
  });

  test("applies the Banner Aura at the attack destination and on counterattacks but never to the commander", () => {
    const state = setup(14, { B1: { hex: "D4" }, FC: { hex: "D2" }, G1: { strength: 8 } });
    const withAura = execute(state, attack("B1", "G1", "D4", "D3"));
    expect(withAura.strikes[0]).toMatchObject({
      rolledHits: auraBoars.attackerHits, bonusHits: auraBoars.attackerBonusHits,
      loss: auraBoars.expectedDefenderLoss,
    });
    expect(withAura.strikes[1].dice).toHaveLength(2);
    expect(preview(state, attack("B1", "G1", "D4", "D3")).bonusHits).toBe(1);

    const commander = setup(14, { FC: { hex: "D3" }, G1: { strength: 8 } });
    expect(execute(commander, attack("FC", "G1", "D3")).strikes[0].bonusHits).toBe(0);

    const defenderTurn = setup(5, {
      S1: { hex: "D3", strength: 8, acted: true }, FC: { hex: "D2" }, G1: { strength: 1 },
    }, "defender");
    expect(execute(defenderTurn, attack("G1", "S1", "C4")).strikes[1])
      .toMatchObject({ attackerId: "S1", bonusHits: 1, retaliation: true });
  });

  test("uses battery range 2–5, ignores intervening terrain, and never retaliates to indirect fire", () => {
    const defenderTurn = (hex: string) => setup(14, { B1: { hex }, G1: { hex: "C3" } }, "defender");
    const shot = attack("WB", "B1", "B3");
    expect(applyCommand(redGorge, setup(14, { B1: { hex: "C3" } }, "defender"), shot).ok).toBe(false);
    expect(applyCommand(redGorge, defenderTurn("F6"), shot).ok).toBe(false);
    expect(preview(defenderTurn("E6"), shot).retaliation).toBeNull();
    const onPlain = execute(defenderTurn("D3"), shot);
    expect(onPlain.strikes).toMatchObject([{ rolledHits: battery.plain!.hits, loss: battery.plain!.expectedLoss }]);
    const inWoods = execute(defenderTurn("C4"), shot);
    expect(inWoods.strikes).toMatchObject([{ rolledHits: battery.woods!.hits, loss: battery.woods!.expectedLoss }]);
    const movingBattery = attack("WB", "B1", "B3", "B4");
    expect(forecastAttack(redGorge, defenderTurn("E6"), movingBattery))
      .toEqual({ ok: false, error: "A battery cannot fire after moving" });
    expect(applyCommand(redGorge, defenderTurn("E6"), movingBattery))
      .toEqual({ ok: false, error: "A battery cannot fire after moving" });
  });

  test("removes routed regiments and consumes no retaliation dice after a kill", () => {
    const state = setup(14, { B1: { hex: "D3" }, G1: { strength: 1 } });
    const command = attack("B1", "G1", "D3");
    const result = execute(state, command);
    expect(result.strikes).toMatchObject([{ loss: 1, targetRemaining: 0, retaliation: false }]);
    expect(result.state.units.some(({ id }) => id === "G1")).toBe(false);
    expect(result.state.rngState).toBe(1135788960);
    expect(state.rngState).toBe(14);
  });
});

describe("closed-form forecasts", () => {
  test("matches the exact Tower oracle while leaving the entire state and RNG alone", () => {
    const state = setup(1337, {
      S1: { hex: "D3", strength: towerOracle.attackerStrength },
      G1: { hex: "D2", strength: towerOracle.defenderStrength },
    });
    const original = JSON.stringify(state);
    const command = attack("S1", "G1", "D3");
    const expected = {
      expectedLoss: towerOracle.expectedEv,
      minLoss: towerOracle.expectedMin,
      maxLoss: towerOracle.expectedMax,
      chanceToDamage: towerOracle.expectedChanceToDamage,
      killChance: towerOracle.expectedKillChance,
      bonusHits: towerOracle.bonusHits,
    };
    for (let index = 0; index < 100; index++) expect(preview(state, command)).toMatchObject(expected);
    expect(JSON.stringify(state)).toBe(original);
    expect(applyCommand(redGorge, state, attack("S1", "S2", "D3")).ok).toBe(false);
    expect(JSON.stringify(state)).toBe(original);
  });

  test("conditions retaliation on defender survival", () => {
    const state = setup(1337, { S1: { hex: "D3", strength: 1 }, G1: { hex: "D4", strength: 1 } });
    expect(preview(state, attack("S1", "G1", "D3"))).toMatchObject({
      expectedLoss: 0.5, killChance: 0.5, retaliation: { expectedLoss: 0.5, bonusHits: 0 },
    });
  });
});
