import { describe, expect, test } from "vitest";
import resonanceFixture from "../../fixtures/resonance-variant.v1.json";
import { applyCommand, forecastAttack, forecastShelter } from "../../src/engine/game";
import { rollDie } from "../../src/engine/random";
import { exportSave, importSave, replayCommands } from "../../src/engine/replay";
import {
  effectiveDefense,
  loadResonanceVariant,
  redGorgeResonance,
  resonanceStarter,
  withResonanceVariant,
} from "../../src/engine/resonance";
import { createGameState, redGorge, twinFords } from "../../src/engine/scenario";
import type {
  AttackCommand,
  Command,
  FractureCommand,
  GameState,
  Scenario,
  ShelterCommand,
  Side,
  Unit,
} from "../../src/engine/types";

const end: Command = { type: "end_turn" };
const wait = (unitId: string, ...path: string[]): Command => ({ type: "unit_action", action: "wait", unitId, path });
const capture = (unitId: string, ...path: string[]): Command =>
  ({ type: "unit_action", action: "capture", unitId, path });
const attack = (unitId: string, targetUnitId: string, ...path: string[]): AttackCommand =>
  ({ type: "unit_action", action: "attack", unitId, targetUnitId, path });
const shelter = (
  unitId: string,
  targetUnitId: string,
  path: string[],
  payment?: "tuning" | "quartz",
): ShelterCommand => ({
  type: "unit_action",
  action: "shelter",
  unitId,
  targetUnitId,
  path,
  ...(payment ? { payment } : {}),
});
const fracture = (
  unitId: string,
  targetUnitId: string,
  path: string[],
  payment?: "tuning" | "quartz",
): FractureCommand => ({
  type: "unit_action",
  action: "fracture",
  unitId,
  targetUnitId,
  path,
  ...(payment ? { payment } : {}),
});

function setup(
  seed: number,
  updates: Record<string, Partial<Unit>>,
  options?: {
    activeSide?: Side;
    removed?: string[];
    quartz?: Record<Side, number>;
    scenario?: Scenario;
  },
): GameState {
  const scenario = options?.scenario ?? redGorgeResonance;
  const state = createGameState(scenario, seed);
  const removed = options?.removed ?? [];
  return {
    ...state,
    activeSide: options?.activeSide ?? state.activeSide,
    ...(options?.quartz ? { quartz: Object.freeze({ ...options.quartz }) } : {}),
    units: state.units
      .filter((unit) => !removed.includes(unit.id))
      .map((unit) => Object.freeze({ ...unit, ...updates[unit.id] })),
  };
}

function issue(state: GameState, command: Command, scenario: Scenario = redGorgeResonance) {
  const result = applyCommand(scenario, state, command);
  if (!result.ok) throw new Error(result.error);
  return result;
}

function nextRound(state: GameState, scenario: Scenario = redGorgeResonance): GameState {
  return issue(issue(state, end, scenario).state, end, scenario).state;
}

function countHits(seed: number, diceCount: number): { hits: number; nextRng: number } {
  let rng = seed;
  let hits = 0;
  for (let index = 0; index < diceCount; index++) {
    const roll = rollDie(rng, 6);
    rng = roll.state;
    if (roll.value >= 4) hits++;
  }
  return { hits, nextRng: rng };
}

function findSeedForHits(primaryDice: number, primaryHits: number, replyDice?: number, replyHits?: number): number {
  for (let seed = 0; seed < 20000; seed++) {
    const first = countHits(seed, primaryDice);
    if (first.hits !== primaryHits) continue;
    if (replyDice === undefined || replyHits === undefined) return seed;
    const second = countHits(first.nextRng, replyDice);
    if (second.hits === replyHits) return seed;
  }
  throw new Error(`No seed found for ${primaryHits}/${primaryDice} and ${replyHits}/${replyDice}`);
}

describe("Resonance variant overlay and baseline isolation", () => {
  test("loads resonance-variant.v1.json into redGorgeResonance without modifying baseline redGorge", () => {
    expect(resonanceStarter.variantId).toBe("resonance-starter");
    expect(resonanceStarter.variantVersion).toBe("1.0.0");
    expect(redGorgeResonance.resonance).toBe(resonanceStarter);
    expect(redGorge.resonance).toBeUndefined();

    const baseState = createGameState(redGorge, 1337);
    expect("variantId" in baseState).toBe(false);
    expect("quartz" in baseState).toBe(false);
    expect("readiness" in baseState.units[0]!).toBe(false);
    expect("ward" in baseState.units[0]!).toBe(false);
    expect(applyCommand(redGorge, baseState, shelter("S1", "S1", ["D7"])).ok).toBe(false);
    expect(applyCommand(redGorge, baseState, fracture("SC", "G1", ["D9"])).ok).toBe(false);

    const resState = createGameState(redGorgeResonance, 1337);
    expect(resState.variantId).toBe("resonance-starter");
    expect(resState.variantVersion).toBe("1.0.0");
    expect(resState.quartz).toEqual({ attacker: 2, defender: 2 });
    for (const unit of resState.units) {
      expect(unit.ward).toBeNull();
      expect(unit.readiness).toBe(unit.role === "heavy" ? null : "neutral");
    }

    expect(() => withResonanceVariant(twinFords, resonanceStarter)).toThrow(/requires scenario/);
    expect(() => loadResonanceVariant({ ...resonanceFixture, rules: null })).toThrow(/Invalid resonance variant/);
  });
});

describe("Readiness state machine and Ward lifecycle", () => {
  test("stationary wait tunes, move+wait recovers scattered without tuning, and end_turn preserves readiness", () => {
    const start = setup(1337, { S1: { readiness: "scattered" }, S2: { readiness: "neutral" }, SC: { readiness: "tuned" } });

    // Move + wait recovers scattered -> neutral, does not tune.
    const moved = issue(start, wait("S1", "D7", "D6")).state;
    expect(moved.units.find(({ id }) => id === "S1")?.readiness).toBe("neutral");

    // Stationary wait sets tuned (even from neutral or scattered).
    const tunedFromNeutral = issue(moved, wait("S2", "E7")).state;
    expect(tunedFromNeutral.units.find(({ id }) => id === "S2")?.readiness).toBe("tuned");

    const scatteredStart = setup(1337, { S2: { readiness: "scattered" } });
    const tunedFromScattered = issue(scatteredStart, wait("S2", "E7")).state;
    expect(tunedFromScattered.units.find(({ id }) => id === "S2")?.readiness).toBe("tuned");

    // End turn preserves readiness of unactivated units (tuned stays tuned, scattered stays scattered).
    const preservedStart = setup(1337, { S1: { readiness: "scattered" }, SC: { readiness: "tuned" } });
    const afterEnd = issue(preservedStart, end).state;
    expect(afterEnd.units.find(({ id }) => id === "S1")?.readiness).toBe("scattered");
    expect(afterEnd.units.find(({ id }) => id === "SC")?.readiness).toBe("tuned");
  });

  test("Shelter Ward moves with wearer, survives caster loss, preserves Tower capture, and expires at casting side turn start", () => {
    // S1 on D2 capturing, S2 adjacent at D3 casts Quartz Shelter on S1, S1 casts self-wait / shelter checks.
    const start = setup(1337, {
      S1: { hex: "D2", readiness: "neutral" },
      S2: { hex: "D5", readiness: "tuned" },
    }, { removed: ["G1", "G2"] });

    // S1 captures D2 (20 -> 12), then S2 moves D5 -> D4 -> D3 and casts Tuned Shelter on S1 (+2* ward, 0 quartz spent).
    const captured = issue(start, capture("S1", "D2")).state;
    const sheltered = issue(captured, shelter("S2", "S1", ["D5", "D4", "D3"]));
    expect(sheltered.events).toContainEqual({
      type: "unit_sheltered",
      unitId: "S2",
      targetUnitId: "S1",
      path: ["D5", "D4", "D3"],
      resourceSpent: "tuning",
      wardStars: 2,
    });
    expect(sheltered.state.quartz).toEqual({ attacker: 2, defender: 2 });
    expect(sheltered.state.units.find(({ id }) => id === "S2")?.readiness).toBe("neutral");
    expect(sheltered.state.units.find(({ id }) => id === "S1")?.ward).toEqual({ stars: 2, expiresOnSide: "attacker" });

    // Defender turn starts: Attacker ward stays active through Defender turn!
    const defTurn = issue(sheltered.state, end).state;
    expect(defTurn.units.find(({ id }) => id === "S1")?.ward).toEqual({ stars: 2, expiresOnSide: "attacker" });

    // Even if Defender kills caster S2, S1's Ward survives until expiry.
    const fragileS2 = {
      ...defTurn,
      units: defTurn.units.map((u) => u.id === "S2" ? Object.freeze({ ...u, strength: 1 }) : u),
    };
    const killSeed = findSeedForHits(10, 6);
    const killedCaster = issue({ ...fragileS2, rngState: killSeed }, attack("WB", "S2", "B3")).state;
    expect(killedCaster.units.some(({ id }) => id === "S2")).toBe(false);
    expect(killedCaster.units.find(({ id }) => id === "S1")?.ward).toEqual({ stars: 2, expiresOnSide: "attacker" });

    // Ending Defender turn starts Attacker turn: unused Attacker ward expires before turn_ended.
    const atkTurn = issue(killedCaster, end);
    expect(atkTurn.state.units.find(({ id }) => id === "S1")?.ward).toBeNull();
    expect(atkTurn.events[0]).toEqual({ type: "ward_expired", unitId: "S1" });
    expect(atkTurn.events[1]?.type).toBe("turn_ended");

    // Self-cast Shelter on D2 preserves existing Tower capture progress (12) without reducing it.
    const selfCast = issue(atkTurn.state, shelter("S1", "S1", ["D2"])).state;
    expect(selfCast.tower).toEqual({ hex: "D2", remainingPoints: 12, maxPoints: 20, capturerUnitId: "S1" });
    expect(selfCast.units.find(({ id }) => id === "S1")?.ward).toEqual({ stars: 1, expiresOnSide: "attacker" });
    expect(selfCast.quartz).toEqual({ attacker: 1, defender: 2 });

    // Ward moves with wearer when it repositions.
    const movedWard = issue(nextRound(selfCast), wait("S1", "D2", "D1")).state;
    // Note: nextRound expired the attacker ward; cast fresh ward on S2 and move S2 on next turn? No, test Defender ward moving on Defender turn.
    expect(movedWard.tower.remainingPoints).toBe(20);
    const wardMovesStart = setup(1337, { G1: { hex: "C4" }, G2: { hex: "E3" } }, { activeSide: "defender" });
    const g2WardsG1 = issue(wardMovesStart, shelter("G2", "G1", ["E3", "D3"])).state;
    const g1Moves = issue(g2WardsG1, wait("G1", "C4", "C3")).state;
    expect(g1Moves.units.find(({ id }) => id === "G1")).toMatchObject({
      hex: "C3",
      ward: { stars: 1, expiresOnSide: "defender" },
    });
  });
});

describe("Fixed-dice combat oracles (fixtures/resonance-variant.v1.json)", () => {
  const oracles = Object.fromEntries(
    resonanceFixture.referenceOracles.fixedDiceCombat.map((entry) => [entry.name, entry]),
  );

  test("WB 5 hits vs B1 on Plain unwarded (6 loss) and with Quartz Ward (4 loss, ward consumed)", () => {
    const seed = findSeedForHits(10, 5);
    const unwardedOracle = oracles.wb_5_hits_vs_b1_plain_unwarded_7x9!;
    const s1 = setup(seed, { B1: { hex: "C6", ward: null } }, { activeSide: "defender" });
    const r1 = issue(s1, attack("WB", "B1", "B3"));
    const strike1 = r1.events.find((e) => e.type === "strike")!;
    expect(strike1).toMatchObject({
      rolledHits: unwardedOracle.attackerHits,
      loss: unwardedOracle.expectedDefenderLoss,
      targetRemaining: unwardedOracle.expectedDefenderRemaining,
    });

    const wardOracle = oracles.wb_5_hits_vs_b1_plain_quartz_ward!;
    const s2 = setup(seed, { B1: { hex: "C6", ward: { stars: 1, expiresOnSide: "attacker" } } }, { activeSide: "defender" });
    const r2 = issue(s2, attack("WB", "B1", "B3"));
    const strike2 = r2.events.find((e) => e.type === "strike")!;
    expect(strike2).toMatchObject({
      rolledHits: wardOracle.attackerHits,
      loss: wardOracle.expectedDefenderLoss,
      targetRemaining: wardOracle.expectedDefenderRemaining,
    });
    expect(r2.state.units.find(({ id }) => id === "B1")?.ward).toBeNull();
  });

  test("Tower clock 6-hit teaching lines: Ordinary (3 loss -> Atk R5), Quartz Fracture (4 -> Atk R5), Tuned Fracture (5 -> Def R5), and Counterplay Wards (4 & 3)", () => {
    const seed = findSeedForHits(10, 6);

    const cases = [
      {
        oracle: oracles.wb_6_hits_vs_s1_tower_ordinary_attack!,
        wbReadiness: "neutral" as const,
        s1Ward: null,
        cmd: attack("WB", "S1", "B3") as Command,
        expectedWinner: "attacker" as const,
      },
      {
        oracle: oracles.wb_6_hits_vs_s1_tower_quartz_fracture!,
        wbReadiness: "neutral" as const,
        s1Ward: null,
        cmd: fracture("WB", "S1", ["B3"]) as Command,
        expectedWinner: "attacker" as const,
      },
      {
        oracle: oracles.wb_6_hits_vs_s1_tower_tuned_fracture!,
        wbReadiness: "tuned" as const,
        s1Ward: null,
        cmd: fracture("WB", "S1", ["B3"]) as Command,
        expectedWinner: "defender" as const,
      },
      {
        oracle: oracles.wb_6_hits_vs_s1_tower_tuned_fracture_against_quartz_ward!,
        wbReadiness: "tuned" as const,
        s1Ward: { stars: 1, expiresOnSide: "attacker" as const },
        cmd: fracture("WB", "S1", ["B3"]) as Command,
        expectedWinner: "attacker" as const,
      },
      {
        oracle: oracles.wb_6_hits_vs_s1_tower_tuned_fracture_against_tuned_ward_symmetry!,
        wbReadiness: "tuned" as const,
        s1Ward: { stars: 2, expiresOnSide: "attacker" as const },
        cmd: fracture("WB", "S1", ["B3"]) as Command,
        expectedWinner: "attacker" as const,
      },
    ];

    for (const entry of cases) {
      const base = setup(seed, {
        S1: { hex: "D2", strength: 8, ward: entry.s1Ward },
        WB: { hex: "B3", strength: 10, readiness: entry.wbReadiness },
      }, { activeSide: "defender", removed: ["G1", "G2"] });
      const round2: GameState = {
        ...base,
        round: 2,
        tower: { hex: "D2", remainingPoints: 12, maxPoints: 20, capturerUnitId: "S1" },
      };

      const res = issue(round2, entry.cmd);
      const strike = res.events.find((e) => e.type === "strike")!;
      expect(strike.loss).toBe(entry.oracle.expectedDefenderLoss);
      expect(strike.targetRemaining).toBe(entry.oracle.expectedDefenderRemaining);
      const s1 = res.state.units.find(({ id }) => id === "S1")!;
      expect(s1.readiness).toBe(entry.oracle.expectedDefenderScattered ? "scattered" : "neutral");
      expect(s1.ward).toBeNull();

      if (entry.oracle.expectedTowerRemainingR3R4R5) {
        // Advance through Attacker R3, R4, R5 captures while Defenders pass.
        let cursor = issue(res.state, end).state; // -> Attacker R3
        const towerProgression: number[] = [];
        for (let r = 3; r <= 5; r++) {
          cursor = issue(cursor, capture("S1", "D2")).state;
          towerProgression.push(cursor.tower.remainingPoints);
          if (cursor.outcome) break;
          cursor = issue(cursor, end).state; // -> Defender R{r}
          cursor = issue(cursor, end).state; // -> Attacker R{r+1} or hold_signal
        }
        expect(towerProgression).toEqual(entry.oracle.expectedTowerRemainingR3R4R5);
        expect(cursor.outcome?.winner).toBe(entry.expectedWinner);
      }
    }
  });

  test("SC Quartz Fracture with FC Banner Aura vs WB on Ridge B2 deals 3 loss and scatters WB", () => {
    const oracle = oracles.sc_quartz_fracture_with_fc_aura_vs_wb_on_ridge!;
    const seed = findSeedForHits(8, oracle.attackerHits);
    const state = setup(seed, {
      SC: { hex: "D7", strength: 8, readiness: "neutral" },
      FC: { hex: "E7" },
      S1: { hex: "A7" },
      S2: { hex: "G7" },
      WB: { hex: "B2", strength: 10, readiness: "tuned" },
    });
    const res = issue(state, fracture("SC", "WB", ["D7"]));
    const strike = res.events.find((e) => e.type === "strike")!;
    expect(strike).toMatchObject({
      rolledHits: oracle.attackerHits,
      bonusHits: oracle.attackerBonusHits,
      loss: oracle.expectedDefenderLoss,
      targetRemaining: oracle.expectedDefenderRemaining,
    });
    expect(res.state.units.find(({ id }) => id === "WB")?.readiness).toBe("scattered");
    expect(res.state.quartz).toEqual({ attacker: 1, defender: 2 });
  });

  test("warded Guard attacking Boars burns Ward on retaliation across 0, 1, and 2 loss and only scatters at 2+", () => {
    const oracle = oracles.warded_guard_attacks_boars_retaliation_burns_ward_and_checks_threshold!;
    for (const replyCase of oracle.retaliationCases!) {
      const seed = findSeedForHits(10, oracle.attackerHits, oracle.expectedDefenderRemaining!, replyCase.retaliationHits);
      const state = setup(seed, {
        G1: { hex: "C4", strength: 10, readiness: "tuned", ward: { stars: 2, expiresOnSide: "defender" } },
        B1: { hex: "C5", strength: 10 },
      }, { activeSide: "defender" });
      const res = issue(state, attack("G1", "B1", "C4"));
      const strikes = res.events.filter((e) => e.type === "strike");
      expect(strikes).toHaveLength(2);
      expect(strikes[0]).toMatchObject({
        loss: oracle.expectedDefenderLoss,
        targetRemaining: oracle.expectedDefenderRemaining,
      });
      expect(strikes[1]).toMatchObject({
        retaliation: true,
        loss: replyCase.expectedAttackerLoss,
      });
      const g1 = res.state.units.find(({ id }) => id === "G1")!;
      expect(g1.ward).toBeNull();
      expect(g1.readiness).toBe(replyCase.expectedAttackerScattered ? "scattered" : "tuned");
    }

    // Also verify retaliation never recovers a scattered defender.
    const seed = findSeedForHits(2, 0, 2, 1);
    const scatteredDef = setup(seed, {
      B1: { hex: "C5", strength: 2 },
      G1: { hex: "C4", strength: 2, readiness: "scattered" },
    });
    const noRecovery = issue(scatteredDef, attack("B1", "G1", "C5"));
    expect(noRecovery.events.some((e) => e.type === "strike" && e.retaliation)).toBe(true);
    expect(noRecovery.state.units.find(({ id }) => id === "G1")?.readiness).toBe("scattered");
  });
});

describe("Exact closed-form 5-die Tower forecast oracles (zero PRNG drift)", () => {
  test.each(resonanceFixture.referenceOracles.exactForecastsFiveDieTower)(
    "matches exact forecast oracle: $name",
    (oracle) => {
      const isFracture = oracle.ignoredStars > 0;
      const wbReadiness = oracle.ignoredStars === 2 ? "tuned" : "neutral";
      const s1Ward = oracle.defenderWardStars > 0
        ? { stars: oracle.defenderWardStars, expiresOnSide: "attacker" as const }
        : null;
      const state = setup(1337, {
        WB: { hex: "B3", strength: oracle.attackerStrength, readiness: wbReadiness },
        S1: { hex: "D2", strength: oracle.defenderStrength, readiness: "neutral", ward: s1Ward },
      }, { activeSide: "defender" });
      const before = JSON.stringify(state);
      const cmd = isFracture ? fracture("WB", "S1", ["B3"]) : attack("WB", "S1", "B3");
      const preview = forecastAttack(redGorgeResonance, state, cmd);
      if (!preview.ok) throw new Error(preview.error);
      const { forecast } = preview;
      expect(forecast.effectiveStars).toBe(oracle.expectedEffectiveStars);
      expect(forecast.mitigationPct).toBe(oracle.expectedMitigationPct);
      expect(forecast.expectedLoss).toBeCloseTo(oracle.expectedEv, 10);
      expect(forecast.minLoss).toBe(oracle.expectedMin);
      expect(forecast.maxLoss).toBe(oracle.expectedMax);
      expect(forecast.chanceToDamage).toBeCloseTo(oracle.expectedChanceToDamage, 10);
      expect(forecast.killChance).toBeCloseTo(oracle.expectedKillChance, 10);
      expect(forecast.scatterChance).toBeCloseTo(oracle.expectedScatterChance, 10);
      expect(forecast.defenderWardConsumed).toBe(oracle.defenderWardStars > 0);
      expect(forecast.resourceSpent).toBe(
        !isFracture ? null : oracle.ignoredStars === 2 ? "tuning" : "quartz",
      );
      if (isFracture) {
        expect(forecast.ordinaryComparison).toBeDefined();
        expect(forecast.ordinaryComparison!.deltaExpectedLoss).toBeGreaterThan(0);
      }
      expect(JSON.stringify(state)).toBe(before);
    },
  );

  test("flags attackerWardBurnedOnRetaliation for warded melee and keeps previews side-effect free", () => {
    const state = setup(1337, {
      G1: { hex: "C4", ward: { stars: 2, expiresOnSide: "defender" } },
      B1: { hex: "C5" },
      WB: { hex: "B3", readiness: "tuned" },
      S1: { hex: "D2" },
    }, { activeSide: "defender" });

    const meleePreview = forecastAttack(redGorgeResonance, state, attack("G1", "B1", "C4"));
    if (!meleePreview.ok) throw new Error(meleePreview.error);
    expect(meleePreview.forecast.attackerWardBurnedOnRetaliation).toBe(true);
    expect(meleePreview.forecast.scatterChance).toBeNull(); // B1 is heavy (non-caster)

    // Preview zero-side-effect checklist (DESIGN-RESONANCE.md §9.2):
    const direct = issue(state, attack("WB", "S1", "B3"));
    expect(forecastShelter(redGorgeResonance, state, shelter("G2", "G1", ["E3", "D3"])).ok).toBe(false);
    expect(forecastShelter(redGorgeResonance, state, shelter("G2", "G2", ["E3"])).ok).toBe(true);
    expect(forecastAttack(redGorgeResonance, state, fracture("WB", "S1", ["B3"])).ok).toBe(true);
    expect(forecastAttack(redGorgeResonance, state, fracture("WB", "S1", ["B3"])).ok).toBe(true);
    const afterPreviews = issue(state, attack("WB", "S1", "B3"));
    expect(JSON.stringify(afterPreviews)).toBe(JSON.stringify(direct));
  });
});

describe("Legality rejections leave GameState and rngState untouched", () => {
  test("enforces all 9 reference legalityRejections cleanly", () => {
    const assertRejected = (state: GameState, cmd: Command, expectedSubstring: string) => {
      const before = JSON.stringify(state);
      const res = applyCommand(redGorgeResonance, state, cmd);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toContain(expectedSubstring);
      expect(JSON.stringify(state)).toBe(before);
    };

    // 1. fracture_after_battery_move
    assertRejected(
      setup(1337, { WB: { hex: "B3" }, S1: { hex: "D2" } }, { activeSide: "defender" }),
      fracture("WB", "S1", ["B3", "B4"]),
      "Moved this turn",
    );

    // 2. fracture_distance_1_or_6
    assertRejected(
      setup(1337, { WB: { hex: "B3" }, B1: { hex: "C3", ward: { stars: 1, expiresOnSide: "attacker" } } }, { activeSide: "defender" }),
      fracture("WB", "B1", ["B3"]),
      "out of range",
    );
    assertRejected(
      setup(1337, { WB: { hex: "B3" }, FC: { hex: "F7", ward: { stars: 1, expiresOnSide: "attacker" } } }, { activeSide: "defender" }),
      fracture("WB", "FC", ["B3"]),
      "out of range",
    );

    // 3. fracture_unwarded_plain_zero_delta
    assertRejected(
      setup(1337, { WB: { hex: "B3" }, B1: { hex: "C6", ward: null } }, { activeSide: "defender" }),
      fracture("WB", "B1", ["B3"]),
      "No stars to fracture",
    );

    // 4. fracture_quartz_vs_heavy_on_tower_with_tuned_ward_70pct_cap_zero_delta
    const capState = setup(1337, {
      WB: { hex: "B3", readiness: "neutral" },
      B1: { hex: "D2", ward: { stars: 2, expiresOnSide: "attacker" } },
    }, { activeSide: "defender" });
    expect(effectiveDefense(redGorgeResonance, capState.units.find(({ id }) => id === "B1")!, 0).mitigationPct).toBe(70);
    expect(effectiveDefense(redGorgeResonance, capState.units.find(({ id }) => id === "B1")!, 1).mitigationPct).toBe(70);
    assertRejected(capState, fracture("WB", "B1", ["B3"]), "70% mitigation cap");
    // Meanwhile Tuned Fracture (-2*) drops 95% -> 65% < 70% and IS legal!
    const tunedCapState = setup(1337, {
      WB: { hex: "B3", readiness: "tuned" },
      B1: { hex: "D2", ward: { stars: 2, expiresOnSide: "attacker" } },
    }, { activeSide: "defender" });
    expect(forecastAttack(redGorgeResonance, tunedCapState, fracture("WB", "B1", ["B3"])).ok).toBe(true);

    // 5. shelter_target_already_has_active_ward
    assertRejected(
      setup(1337, { S2: { hex: "D3" }, S1: { hex: "D2", ward: { stars: 1, expiresOnSide: "attacker" } } }),
      shelter("S2", "S1", ["D3"]),
      "Target already warded",
    );

    // 6. neutral_cast_with_zero_quartz
    assertRejected(
      setup(1337, { S1: { hex: "D7", readiness: "neutral" } }, { quartz: { attacker: 0, defender: 2 } }),
      shelter("S1", "S1", ["D7"]),
      "Needs quartz or tuning",
    );

    // 7. scattered_unit_cast
    assertRejected(
      setup(1337, { S1: { hex: "D7", readiness: "scattered" } }),
      shelter("S1", "S1", ["D7"]),
      "Scattered — cannot cast",
    );
    assertRejected(
      setup(1337, { SC: { hex: "D9", readiness: "scattered" } }),
      fracture("SC", "G1", ["D9"]),
      "Scattered — cannot cast",
    );

    // 8. tuned_unit_attempting_to_spend_quartz_instead_of_tuning
    assertRejected(
      setup(1337, { S1: { hex: "D7", readiness: "tuned" } }),
      shelter("S1", "S1", ["D7"], "quartz"),
      "Tuned regiments must spend Tuning",
    );
    assertRejected(
      setup(1337, { SC: { hex: "D9", readiness: "tuned" } }),
      fracture("SC", "G1", ["D9"], "quartz"),
      "Tuned regiments must spend Tuning",
    );

    // 9. heavy_unit_attempting_shelter_or_fracture
    assertRejected(setup(1337, {}), shelter("B1", "B1", ["C7"]), "cannot cast Shelter");
    assertRejected(setup(1337, {}), fracture("FC", "G1", ["F7"]), "cannot cast Fracture");
  });
});

describe("Example 2 save/restore round-trip and strict variant replay", () => {
  test("saves and restores Example 2 mid-match with identical 6-hit Tuned Fracture resolution and rejects mismatched variants", () => {
    const sixHitSeed = findSeedForHits(10, 6);
    const unscreened = Object.freeze({
      ...redGorgeResonance,
      startingUnits: Object.freeze(redGorgeResonance.startingUnits.filter(({ id }) => id !== "G1" && id !== "G2")),
    });
    const prefix: Command[] = [
      wait("S1", "D7", "D6", "D5", "D4"),
      wait("S2", "E7", "D6", "D5"),
      end,
      wait("WB", "B3"), // Stationary wait -> WB becomes Tuned!
      end,
      capture("S1", "D4", "D3", "D2"), // Tower 20 -> 12
      shelter("S2", "S1", ["D5", "D4", "D3"]), // Quartz Shelter (+1* ward on S1)
      end,
    ];

    const live = replayCommands(unscreened, sixHitSeed, prefix);
    if (!live.ok) throw new Error(live.error);
    expect(live.state.quartz).toEqual({ attacker: 1, defender: 2 });
    expect(live.state.tower.remainingPoints).toBe(12);
    expect(live.state.units.find(({ id }) => id === "S1")?.ward).toEqual({ stars: 1, expiresOnSide: "attacker" });
    expect(live.state.units.find(({ id }) => id === "WB")?.readiness).toBe("tuned");

    const json = exportSave(unscreened, sixHitSeed, "solo_defender", prefix);
    const restored = importSave([redGorge, unscreened], json);
    if (!restored.ok) throw new Error(restored.error);
    expect(restored.save).toMatchObject({ variantId: "resonance-starter", variantVersion: "1.0.0" });
    expect(JSON.stringify(restored.state)).toBe(JSON.stringify(live.state));

    // Resolve WB 6-hit Tuned Fracture on restored state and live state:
    const fracCmd = fracture("WB", "S1", ["B3"]);
    const resolvedRestored = issue(restored.state, fracCmd, unscreened);
    const resolvedLive = issue(live.state, fracCmd, unscreened);
    expect(JSON.stringify(resolvedRestored)).toBe(JSON.stringify(resolvedLive));
    const strike = resolvedRestored.events.find((e) => e.type === "strike")!;
    expect(strike).toMatchObject({ rolledHits: 6, loss: 4, targetRemaining: 4 });
    expect(resolvedRestored.state.units.find(({ id }) => id === "S1")).toMatchObject({
      strength: 4,
      readiness: "scattered",
      ward: null,
    });
    expect(resolvedRestored.state.tower.remainingPoints).toBe(12);

    // Strict variant version rejection:
    const parsed = JSON.parse(json);
    expect(importSave(unscreened, JSON.stringify({ ...parsed, variantVersion: "2.0.0" })))
      .toEqual({ ok: false, error: "Save variant version does not match" });
    expect(importSave(unscreened, JSON.stringify({ ...parsed, variantId: "other-variant" })))
      .toEqual({ ok: false, error: "Save variant does not match" });
    expect(importSave(redGorge, json))
      .toEqual({ ok: false, error: "Save variant does not match" });
    const baseJson = exportSave(redGorge, 1337, "local_two_player", []);
    expect(importSave(redGorgeResonance, baseJson))
      .toEqual({ ok: false, error: "Save variant does not match" });
  });
});
