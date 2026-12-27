import { describe, expect, it } from "vitest";
import { chooseNextCommand } from "../../src/ai/policy";
import { musterForTwinFords } from "../../src/engine/campaign";
import { musterForStoneGate } from "../../src/engine/campaignChapter3";
import { previewFlankDeployment } from "../../src/engine/campaignConvoy";
import {
  applyCampaignCommand,
  confirmCampaignChoice,
  createCampaignRun,
} from "../../src/engine/campaignLog";
import type { CampaignRun } from "../../src/engine/campaignLog";
import {
  applyExpeditionCommand,
  campaignRoutes,
  confirmChapter3Route,
  confirmChapter3Timing,
  exportExpeditionSave,
  importExpeditionSave,
  previewCampTiming,
  previewRouteApproach,
  startExpeditionChapter3,
  validateRoutesManifest,
} from "../../src/engine/campaignRoutes";
import { applyCommand } from "../../src/engine/game";
import { replayCommands } from "../../src/engine/replay";
import { createGameState, redGorge } from "../../src/engine/scenario";
import type { Command, GameState, Scenario } from "../../src/engine/types";

function sweepScenario(scenario: Scenario, seeds: number) {
  let wins = 0;
  let totalRounds = 0;
  let illegal = 0;
  let drift = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    let state = createGameState(scenario, seed);
    const cmds: Command[] = [];
    let guard = 0;
    while (!state.outcome && guard < 240) {
      const policy = state.activeSide === "attacker" ? "attacker_standard" : "defender_standard";
      const cmd = chooseNextCommand(state, policy, scenario)!;
      const next = applyCommand(scenario, state, cmd);
      if (!next.ok) {
        illegal++;
        break;
      }
      cmds.push(cmd);
      state = next.state;
      guard++;
    }
    if (state.outcome?.winner === "attacker") wins++;
    totalRounds += state.round;
    const rep = replayCommands(scenario, seed, cmds);
    if (!rep.ok || JSON.stringify(rep.state) !== JSON.stringify(state)) drift++;
  }
  return { wins, winRate: Number((wins / seeds).toFixed(4)), avgRounds: Number((totalRounds / seeds).toFixed(2)), illegal, drift };
}

function makeCompletedCampaign(seed: number, cart: "keep_cart" | "rescue_families"): CampaignRun {
  const opened = confirmCampaignChoice(createCampaignRun(seed), { step: "opening_cart", option: cart });
  if (!opened.ok) throw new Error(opened.error);
  let run = opened.run;
  let guard = 0;
  while (run.stage === "red_gorge" && guard < 200) {
    const policy = run.redGorge.state.activeSide === "defender" ? "defender_standard" : "attacker_standard";
    const next = applyCampaignCommand(run, chooseNextCommand(run.redGorge.state, policy, run.redGorge.scenario)!);
    if (!next.ok) throw new Error(next.error);
    run = next.run;
    guard++;
  }
  const escorted = confirmCampaignChoice(run, { step: "muster_escort", option: "west-guard" });
  if (!escorted.ok) throw new Error(escorted.error);
  const deployed = confirmCampaignChoice(escorted.run, { step: "crossing_flank", option: "north" });
  if (!deployed.ok) throw new Error(deployed.error);
  run = deployed.run;
  guard = 0;
  while (run.stage === "twin_fords" && guard < 240) {
    const battle = run.twinFords!;
    const policy = battle.state.activeSide === "attacker" ? "attacker_standard" : "defender_standard";
    const next = applyCampaignCommand(run, chooseNextCommand(battle.state, policy, battle.scenario)!);
    if (!next.ok) throw new Error(next.error);
    run = next.run;
    guard++;
  }
  return run;
}

describe("CARD-32 rest or march timing, capped recovery, zero supplies, and paired comparison", () => {
  it("enforces zero-supply march_early availability so armies are never stranded or negative", () => {
    const badManifest = {
      ...campaignRoutes,
      campTimings: {
        ...campaignRoutes.campTimings,
        march_early: { ...campaignRoutes.campTimings.march_early, supplyCost: 1 },
      },
    };
    expect(validateRoutesManifest(badManifest).ok).toBe(false);

    // Build a battered post-rout roster at 0 supplies
    const baseRg = createGameState(redGorge, 1337);
    const rgRout: GameState = {
      ...baseRg,
      units: baseRg.units.filter((u) => u.side === "attacker"),
      round: 5,
      activeSide: "defender",
      outcome: { winner: "attacker", reason: "defenders_routed" },
    };
    const musteredRg = musterForTwinFords(rgRout);
    if (!musteredRg.ok) throw new Error(musteredRg.error);
    const dep = previewFlankDeployment(musteredRg.roster, "rescue_families", "west-guard", "north");
    if (!dep.ok) throw new Error(dep.error);
    const tfBase = createGameState(dep.deployment.scenario, 1337);
    const tfRout: GameState = {
      ...tfBase,
      units: tfBase.units.filter((u) => u.side === "defender"),
      outcome: { winner: "defender", reason: "commander_broken" },
    };
    const sgMuster = musterForStoneGate(tfRout, dep.deployment);
    if (!sgMuster.ok) throw new Error(sgMuster.error);

    const route0 = previewRouteApproach(sgMuster.scenario, sgMuster.roster, "highland_ridge", 0);
    if (!route0.ok) throw new Error(route0.error);

    const restPreview = previewCampTiming(route0.preview, "rest");
    expect(restPreview.ok).toBe(true);
    if (restPreview.ok) {
      expect(restPreview.preview.available).toBe(false);
      expect(restPreview.preview.remainingSupplies).toBe(0);
      expect(restPreview.preview.disabledReason).toContain("Requires 1 supply");
    }

    const marchPreview = previewCampTiming(route0.preview, "march_early");
    expect(marchPreview.ok).toBe(true);
    if (marchPreview.ok) {
      expect(marchPreview.preview.available).toBe(true);
      expect(marchPreview.preview.remainingSupplies).toBe(0);
      expect(marchPreview.preview.maxRounds).toBe(8);
      expect(marchPreview.preview.enemyBatteryPenaltyApplied).toBe(1);
    }
  });

  it("caps recovery strictly at maxStrength when resting and round-trips both timings cleanly", () => {
    // Seed 19 wins Twin Fords -> Fort taken gives >=1 supply!
    const winCampaign = makeCompletedCampaign(19, "keep_cart");
    expect(winCampaign.ending!.fortTaken).toBe(true);

    const started = startExpeditionChapter3(winCampaign);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.expedition.startingSupplies).toBeGreaterThanOrEqual(1);

    const routed = confirmChapter3Route(started.expedition, "timber_hollow");
    expect(routed.ok).toBe(true);
    if (!routed.ok) return;

    const restPreview = previewCampTiming(routed.expedition.selectedRoute!, "rest");
    expect(restPreview.ok).toBe(true);
    if (restPreview.ok) {
      expect(restPreview.preview.available).toBe(true);
      expect(restPreview.preview.remainingSupplies).toBe(started.expedition.startingSupplies - 1);
      for (const c of restPreview.preview.companies) {
        expect(c.strength).toBeLessThanOrEqual(c.maxStrength);
        expect(c.strength).toBe(Math.min(c.maxStrength, c.beforeStrength + 1));
      }
    }

    const rested = confirmChapter3Timing(routed.expedition, "rest");
    expect(rested.ok).toBe(true);
    if (!rested.ok) return;
    // Duplicate timing confirmation rejected
    expect(confirmChapter3Timing(rested.expedition, "march_early").ok).toBe(false);

    // Issue one legal order & round-trip full 3-battle save
    const firstOrder = chooseNextCommand(
      rested.expedition.stoneGate!.state,
      "attacker_standard",
      rested.expedition.stoneGate!.scenario,
    )!;
    const stepped = applyExpeditionCommand(rested.expedition, firstOrder);
    expect(stepped.ok).toBe(true);
    if (!stepped.ok) return;

    const imported = importExpeditionSave(exportExpeditionSave(stepped.expedition));
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.expedition.selectedTiming!.timing).toBe("rest");
    expect(imported.expedition.remainingSupplies).toBe(rested.expedition.remainingSupplies);
    expect(imported.expedition.stoneGate!.state).toEqual(stepped.expedition.stoneGate!.state);
  });

  it("compares resting versus marching early on 100 paired seeds on a wounded carryover roster", () => {
    const baseRg = createGameState(redGorge, 1337);
    const rgRout: GameState = {
      ...baseRg,
      units: baseRg.units.filter((u) => u.side === "attacker"),
      round: 5,
      activeSide: "defender",
      outcome: { winner: "attacker", reason: "defenders_routed" },
    };
    const musteredRg = musterForTwinFords(rgRout);
    if (!musteredRg.ok) throw new Error(musteredRg.error);
    const dep = previewFlankDeployment(musteredRg.roster, "keep_cart", "west-guard", "north");
    if (!dep.ok) throw new Error(dep.error);
    const tfBase = createGameState(dep.deployment.scenario, 1337);
    const tfRout: GameState = {
      ...tfBase,
      units: tfBase.units.filter((u) => u.side === "defender"),
      outcome: { winner: "defender", reason: "commander_broken" },
    };
    const sgMuster = musterForStoneGate(tfRout, dep.deployment);
    if (!sgMuster.ok) throw new Error(sgMuster.error);

    const route = previewRouteApproach(sgMuster.scenario, sgMuster.roster, "highland_ridge", 1);
    if (!route.ok) throw new Error(route.error);
    const restP = previewCampTiming(route.preview, "rest");
    const marchP = previewCampTiming(route.preview, "march_early");
    if (!restP.ok || !marchP.ok) throw new Error("Preview failed");

    const baseStats = sweepScenario(route.preview.scenario, 100);
    const restStats = sweepScenario(restP.preview.scenario, 100);
    const marchStats = sweepScenario(marchP.preview.scenario, 100);

    console.log("CARD-32 100-seed wounded comparison (highland_ridge):", JSON.stringify({
      baseline: baseStats,
      rest: restStats,
      march_early: marchStats,
    }));

    expect(baseStats.illegal).toBe(0);
    expect(restStats.illegal).toBe(0);
    expect(marchStats.illegal).toBe(0);
    expect(baseStats.drift).toBe(0);
    expect(restStats.drift).toBe(0);
    expect(marchStats.drift).toBe(0);
    // Both rest and march_early should outperform baseline on a battered roster
    expect(restStats.wins).toBeGreaterThan(baseStats.wins);
    expect(marchStats.wins).toBeGreaterThanOrEqual(baseStats.wins);
  });
});
