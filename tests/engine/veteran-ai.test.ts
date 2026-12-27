import { describe, expect, it } from "vitest";
import { chooseNextCommand } from "../../src/ai/policy";
import type { Policy } from "../../src/ai/policy";
import { trainVeteranModelOffline } from "../../src/ai/veteranTrainer";
import { applyCommand } from "../../src/engine/game";
import { veteranWeights } from "../../src/ai/veteran";
import { exportSave, importSave, replayCommands } from "../../src/engine/replay";
import { redGorgeResonance, twinFordsResonanceV2 } from "../../src/engine/resonance";
import { ashenCauseway, createGameState, redGorge, stoneGate, twinFords } from "../../src/engine/scenario";
import type { Command, Scenario } from "../../src/engine/types";

function simulate(scenario: Scenario, seed: number, atkPolicy: Policy, defPolicy: Policy) {
  let state = createGameState(scenario, seed);
  const commands: Command[] = [];
  let illegal = 0;
  let guard = 0;
  while (!state.outcome && guard < 240) {
    const policy = state.activeSide === "attacker" ? atkPolicy : defPolicy;
    const beforeRng = state.rngState;
    const cmd = chooseNextCommand(state, policy, scenario)!;
    // Veteran AI MUST consume zero PRNG during decision evaluation
    expect(state.rngState).toBe(beforeRng);
    const res = applyCommand(scenario, state, cmd);
    if (!res.ok) {
      illegal++;
      break;
    }
    commands.push(cmd);
    state = res.state;
    guard++;
  }
  return { state, commands, illegal };
}

describe("CARD-18 Veteran AI offline value model & positional affordances", () => {
  it("trains reproducible offline logistic weights from pure-TS self-play without ML dependencies", () => {
    const trained = trainVeteranModelOffline(40, 160);
    expect(trained.model.trainedMatches).toBe(160);
    expect(trained.model).toEqual(trainVeteranModelOffline(40, 160).model);
    expect(veteranWeights.trainedMatches).toBe(10000);
    expect(trained.model.trainingSamples).toBeGreaterThan(200);
    expect(trained.accuracy).toBeGreaterThan(0.65);
    expect(trained.brier).toBeLessThan(0.25);
    console.log("CARD-18 offline self-play fit (160 matches):", JSON.stringify({
      trainedMatches: trained.model.trainedMatches,
      samples: trained.model.trainingSamples,
      accuracy: trained.accuracy,
      brier: trained.brier,
      bias: trained.model.bias,
      weights: trained.model.weights,
    }));
  });

  it("preserves Veteran on solo load while leaving old saves unchanged", () => {
    const json = exportSave(redGorge, 1, "solo_defender", [], true);
    const old = exportSave(redGorge, 1, "solo_defender", []);
    expect(old).not.toContain("veteran");
    expect(importSave(redGorge, old)).toMatchObject({ ok: true });
    expect(importSave(redGorge, json)).toMatchObject({ ok: true, save: { veteran: true } });
    expect(importSave(redGorge, json.replace("solo_defender", "local_two_player")).ok).toBe(false);
    expect(importSave(redGorge, json.replace("true", "7")).ok).toBe(false);
  });

  it("plays legally with zero RNG consumption across all 6 modes including Ashen Causeway & Codex v2 and replays deterministically", () => {
    for (const scenario of [redGorge, twinFords, stoneGate, redGorgeResonance, ashenCauseway, twinFordsResonanceV2]) {
      const res = simulate(scenario, 7, "attacker_veteran", "defender_veteran");
      expect(res.illegal).toBe(0);
      expect(res.state.outcome).not.toBeNull();
      const replayed = replayCommands(scenario, 7, res.commands);
      expect(replayed.ok).toBe(true);
      if (replayed.ok) {
        expect(replayed.state).toEqual(res.state);
      }
    }
  });

  it("uses Paladin Conductor conduct and tactical Bridge Memory imprints with zero RNG consumption in Codex v2", () => {
    // 1. Damaged Paladin FC at 6/6 pips casts conduct to heal +3 and shield nearby allies
    const base = createGameState(twinFordsResonanceV2, 11);
    const conductState = {
      ...base,
      units: base.units.map((u) => {
        if (u.id === "FC") {
          return { ...u, hex: "E4", strength: 4, conductor: { pips: 6, maxPips: 6 }, acted: false };
        }
        if (u.id === "N1") return { ...u, hex: "E3", acted: true };
        if (u.id === "C1") return { ...u, hex: "E5", acted: true };
        if (u.id === "S1" || u.id === "WB") return { ...u, acted: true };
        if (u.id === "GN") return { ...u, hex: "G3" };
        return u;
      }),
    };
    const beforeConductRng = conductState.rngState;
    const conductCmd = chooseNextCommand(conductState, "attacker_veteran", twinFordsResonanceV2);
    expect(conductState.rngState).toBe(beforeConductRng);
    expect(conductCmd).toMatchObject({ type: "unit_action", action: "conduct", unitId: "FC" });
    const afterConduct = applyCommand(twinFordsResonanceV2, conductState, conductCmd!);
    expect(afterConduct.ok).toBe(true);
    if (afterConduct.ok) {
      expect(afterConduct.state.units.find((u) => u.id === "FC")?.strength).toBe(7);
      expect(afterConduct.state.units.find((u) => u.id === "FC")?.conductor?.pips).toBe(0);
    }

    // 2. Tuned infantry on/near a bridge imprints when friendly reinforcement is closer than enemies,
    //    and declines to donate an imprint when an enemy melee unit stands right beside the bridge.
    const safeImprintState = {
      ...base,
      units: base.units.map((u) => {
        if (u.id === "N1") return { ...u, hex: "F3", readiness: "tuned" as const, acted: false };
        if (u.id === "C1") return { ...u, hex: "E3", acted: true };
        if (u.side === "attacker") return { ...u, acted: true };
        if (u.id === "GN") return { ...u, hex: "J3" };
        if (u.id === "GS") return { ...u, hex: "J7" };
        if (u.id === "BR") return { ...u, hex: "J5" };
        if (u.id === "SC") return { ...u, hex: "K4" };
        return u;
      }),
    };
    const beforeImpRng = safeImprintState.rngState;
    const impCmd = chooseNextCommand(safeImprintState, "attacker_veteran", twinFordsResonanceV2);
    expect(safeImprintState.rngState).toBe(beforeImpRng);
    expect(impCmd).toEqual({
      type: "unit_action",
      action: "imprint_bridge",
      unitId: "N1",
      path: ["F3"],
    });

    const riskyImprintState = {
      ...safeImprintState,
      units: safeImprintState.units.map((u) => {
        if (u.id === "C1") return { ...u, hex: "A1", acted: true };
        if (u.id === "FC") return { ...u, hex: "A5", acted: true };
        if (u.id === "S1") return { ...u, hex: "A9", acted: true };
        if (u.id === "GN") return { ...u, hex: "G3" };
        return u;
      }),
    };
    const riskyCmd = chooseNextCommand(riskyImprintState, "attacker_veteran", twinFordsResonanceV2);
    expect(riskyCmd?.type === "unit_action" ? riskyCmd.action : null).not.toBe("imprint_bridge");
  });

  it("avoids feeding Paladin Conduct retaliation pips with wounded non-lethal melee while pinning with Heavy ZoC", () => {
    const base = createGameState(twinFordsResonanceV2, 21);
    const pinState = {
      ...base,
      activeSide: "defender" as const,
      units: base.units.map((u) => {
        if (u.id === "FC") {
          return { ...u, hex: "F3", strength: 5, conductor: { pips: 4, maxPips: 6 }, acted: true };
        }
        if (u.id === "BR") return { ...u, hex: "I5", strength: 4, acted: false };
        if (u.side === "defender") return { ...u, acted: true };
        return u;
      }),
    };
    const beforeRng = pinState.rngState;
    const cmd = chooseNextCommand(pinState, "defender_veteran", twinFordsResonanceV2);
    expect(pinState.rngState).toBe(beforeRng);
    expect(cmd).toMatchObject({ type: "unit_action", action: "wait", unitId: "BR" });
    if (cmd && cmd.type === "unit_action") {
      expect(cmd.path.at(-1)).toBe("G3");
    }
  });

  it.each([
    { name: "Red Gorge", scenario: redGorge, first: 1, expected: 92 },
    { name: "Twin Fords", scenario: twinFords, first: 1001, expected: 104 },
    { name: "Stone Gate", scenario: stoneGate, first: 1001, expected: 116 },
    { name: "Resonance", scenario: redGorgeResonance, first: 1001, expected: 118 },
    { name: "Ashen Causeway", scenario: ashenCauseway, first: 1001, expected: 117 },
    { name: "Resonance Codex v2", scenario: twinFordsResonanceV2, first: 1001, expected: 106 },
  ])("improves both sides across 200 seeds on $name and preserves Standard", ({ name, scenario, first, expected }) => {
    let baseAtkWins = 0;
    let vetAtkWins = 0;
    let vetDefWins = 0;
    let illegal = 0;

    for (let seed = first; seed < first + 200; seed++) {
      const base = simulate(scenario, seed, "attacker_standard", "defender_standard");
      const vetAtk = simulate(scenario, seed, "attacker_veteran", "defender_standard");
      const vetDef = simulate(scenario, seed, "attacker_standard", "defender_veteran");
      illegal += base.illegal + vetAtk.illegal + vetDef.illegal;
      if (base.state.outcome?.winner === "attacker") baseAtkWins++;
      if (vetAtk.state.outcome?.winner === "attacker") vetAtkWins++;
      if (vetDef.state.outcome?.winner === "defender") vetDefWins++;
    }

    const baseDefWins = 200 - baseAtkWins;
    console.log(
      `CARD-18 200-seed ${name} Veteran AI lift:`,
      JSON.stringify({
        baseAtkWins,
        vetAtkWins,
        atkLiftPp: Number((((vetAtkWins - baseAtkWins) / 200) * 100).toFixed(1)),
        baseDefWins,
        vetDefWins,
        defLiftPp: Number((((vetDefWins - baseDefWins) / 200) * 100).toFixed(1)),
        illegal,
      }),
    );

    expect(illegal).toBe(0);
    expect(baseAtkWins).toBe(expected);
    expect(vetAtkWins).toBeGreaterThan(baseAtkWins);
    expect(vetDefWins).toBeGreaterThan(baseDefWins);
  }, 30_000);
});
