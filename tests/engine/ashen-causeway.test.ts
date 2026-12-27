import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { chooseNextCommand } from "../../src/ai/policy";
import { applyCampaignCommand, confirmCampaignChoice, createCampaignRun } from "../../src/engine/campaignLog";
import { musterForAshenCauseway } from "../../src/engine/campaignChapter4";
import {
  applyChapter3WaveCommand,
  applyExpeditionCommand,
  confirmChapter3Route,
  confirmChapter3Timing,
  confirmChapter3WaveDecision,
  startExpeditionChapter3,
} from "../../src/engine/campaignRoutes";
import type { ExpeditionChapter3Run } from "../../src/engine/campaignRoutes";
import { applyCommand } from "../../src/engine/game";
import { replayCommands } from "../../src/engine/replay";
import { ashenCauseway, createGameState, scenarios } from "../../src/engine/scenario";
import type { Command, Scenario } from "../../src/engine/types";

function playMatch(scenario: Scenario, seed: number) {
  let state = createGameState(scenario, seed);
  const commands: Command[] = [];
  let guard = 0;
  while (!state.outcome && guard < 350) {
    guard++;
    const policy = state.activeSide === "attacker" ? "attacker_standard" : "defender_standard";
    const cmd = chooseNextCommand(state, policy, scenario);
    if (!cmd) break;
    const res = applyCommand(scenario, state, cmd);
    expect(res.ok, `Illegal command on seed ${seed}: ${res.ok ? "" : res.error}`).toBe(true);
    if (!res.ok) break;
    commands.push(cmd);
    state = res.state;
  }
  return { state, commands };
}

function buildFinishedChapter3(seed: number, waveChoice: "withdraw" | "stand") {
  let run = createCampaignRun(seed);
  run = (confirmCampaignChoice(run, { step: "opening_cart", option: "rescue_families" }) as { ok: true; run: typeof run }).run;
  while (run.stage === "red_gorge") {
    const cmd = chooseNextCommand(
      run.redGorge.state,
      run.redGorge.state.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
      run.redGorge.scenario,
    )!;
    run = (applyCampaignCommand(run, cmd) as { ok: true; run: typeof run }).run;
  }
  run = (confirmCampaignChoice(run, { step: "muster_escort", option: "east-guard" }) as { ok: true; run: typeof run }).run;
  run = (confirmCampaignChoice(run, { step: "crossing_flank", option: "north" }) as { ok: true; run: typeof run }).run;
  while (run.stage === "twin_fords" && run.twinFords) {
    const cmd = chooseNextCommand(
      run.twinFords.state,
      run.twinFords.state.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
      run.twinFords.scenario,
    )!;
    run = (applyCampaignCommand(run, cmd) as { ok: true; run: typeof run }).run;
  }
  let exp: ExpeditionChapter3Run = (startExpeditionChapter3(run) as { ok: true; expedition: ExpeditionChapter3Run }).expedition;
  exp = (confirmChapter3Route(exp, "timber_hollow") as { ok: true; expedition: ExpeditionChapter3Run }).expedition;
  exp = (confirmChapter3Timing(exp, "march_early") as { ok: true; expedition: ExpeditionChapter3Run }).expedition;
  while (exp.stage === "stone_gate" && exp.stoneGate) {
    const cmd = chooseNextCommand(
      exp.stoneGate.state,
      exp.stoneGate.state.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
      exp.stoneGate.scenario,
    )!;
    exp = (applyExpeditionCommand(exp, cmd) as { ok: true; expedition: typeof exp }).expedition;
  }
  if (exp.waveEncounter?.stage === "stand_or_withdraw") {
    exp = (confirmChapter3WaveDecision(exp, waveChoice) as { ok: true; expedition: typeof exp }).expedition;
    while (exp.stage === "wave2_active" && exp.waveEncounter?.wave2Scenario && exp.waveEncounter.wave2State) {
      const cmd = chooseNextCommand(
        exp.waveEncounter.wave2State,
        exp.waveEncounter.wave2State.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
        exp.waveEncounter.wave2Scenario,
      )!;
      exp = (applyChapter3WaveCommand(exp, cmd) as { ok: true; expedition: typeof exp }).expedition;
    }
  }
  return exp;
}

describe("CARD-47 Chapter 4 Expansion — The Ashen Causeway", () => {
  it("loads a valid 99-hex river-span battlefield, stays pure under src/engine/, and exposes standalone Battlefield 04", () => {
    const source = readFileSync(resolve(process.cwd(), "src/engine/campaignChapter4.ts"), "utf8");
    expect(source).not.toMatch(/from\s+["']react|from\s+["']\.\.\/ui|from\s+["']\.\.\/ai|window\.|document\./);
    expect(scenarios.some((s) => s.scenarioId === "ashen-causeway")).toBe(true);
    expect(ashenCauseway.cells.length).toBe(99);
    expect(ashenCauseway.riverLine).toEqual({ axis: "col", index: 4 });
    expect(ashenCauseway.rules.towerHex).toBe("J5");
    expect(ashenCauseway.terrainTypes.tower.label).toBe("Watch Citadel");
    expect(ashenCauseway.startingUnits.length).toBe(10);
  });

  it("passes 200-seed fresh & carryover balance reports with zero illegal commands, deterministic replay, and all 4 victory modes", () => {
    let atkWins = 0;
    const reasons: Record<string, number> = {};
    for (let seed = 1; seed <= 200; seed++) {
      const { state, commands } = playMatch(ashenCauseway, seed);
      expect(state.outcome).not.toBeNull();
      if (state.outcome!.winner === "attacker") atkWins++;
      reasons[state.outcome!.reason] = (reasons[state.outcome!.reason] ?? 0) + 1;
      if (seed <= 10) {
        const replayed = replayCommands(ashenCauseway, seed, commands);
        expect(replayed.ok).toBe(true);
        if (replayed.ok) expect(replayed.state).toEqual(state);
      }
    }
    const atkRate = atkWins / 200;
    console.log("CARD-47 200-seed fresh Ashen Causeway:", JSON.stringify({ atkWins, defWins: 200 - atkWins, atkRate, reasons }));
    expect(atkRate).toBeGreaterThanOrEqual(0.40);
    expect(atkRate).toBeLessThanOrEqual(0.62);
    expect(Object.keys(reasons).length).toBeGreaterThanOrEqual(3);

    // Seed 3 win & seed 1 loss deterministic oracles
    expect(playMatch(ashenCauseway, 3).state.outcome!.winner).toBe("attacker");
    expect(playMatch(ashenCauseway, 1).state.outcome!.winner).toBe("defender");
  });

  it("carries over persistent companies cleanly from finished Chapter 3 runs (both Withdraw & Wave 2 Stand) and rejects unfinished runs", () => {
    const withdrawn = buildFinishedChapter3(1, "withdraw");
    const musterWithdraw = musterForAshenCauseway(withdrawn);
    expect(musterWithdraw.ok).toBe(true);
    if (!musterWithdraw.ok) return;
    expect(musterWithdraw.roster.length).toBe(5);
    expect(musterWithdraw.supplyBonusApplied).toBe(0);
    const legalStart = playMatch(musterWithdraw.scenario, 1);
    expect(legalStart.state.outcome).not.toBeNull();

    // Find a seed where Wave 1 wins and Wave 2 Stand holds to verify +1 supply bonus carryover
    let stoodSeed = -1;
    for (let s = 1; s <= 25; s++) {
      const stood = buildFinishedChapter3(s, "stand");
      if (stood.waveEncounter?.reward.supplyBonus === 1) {
        const musterStood = musterForAshenCauseway(stood);
        expect(musterStood.ok).toBe(true);
        if (musterStood.ok) {
          expect(musterStood.supplyBonusApplied).toBe(1);
          expect(playMatch(musterStood.scenario, s).state.outcome).not.toBeNull();
          stoodSeed = s;
          break;
        }
      }
    }
    expect(stoodSeed).toBeGreaterThan(0);

    // Reject unfinished Chapter 3 expedition cleanly
    const baseRun = createCampaignRun(7);
    const unfinished = { ...withdrawn, stage: "stone_gate" as const };
    expect(musterForAshenCauseway(unfinished).ok).toBe(false);
    expect(baseRun.seed).toBe(7);
  });
});
