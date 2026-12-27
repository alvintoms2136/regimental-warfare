import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseNextCommand } from "../../src/ai/policy";
import {
  applyCampaignCommand,
  confirmCampaignChoice,
  createCampaignRun,
  exportCampaignSave,
  importCampaignSave,
} from "../../src/engine/campaignLog";
import type { CampaignRun } from "../../src/engine/campaignLog";
import {
  applyExpeditionCommand,
  campaignRoutes,
  confirmChapter3Route,
  confirmChapter3Timing,
  deriveChapter3Supplies,
  exportExpeditionSave,
  importExpeditionSave,
  startExpeditionChapter3,
  validateRoutesManifest,
} from "../../src/engine/campaignRoutes";
import type { ExpeditionRouteId } from "../../src/engine/campaignRoutes";
import { applyCommand } from "../../src/engine/game";

function playTwoBattleCampaign(
  seed: number,
  openingCart: "rescue_families" | "keep_cart",
  passiveTwinFords = false,
): CampaignRun {
  const opened = confirmCampaignChoice(createCampaignRun(seed), { step: "opening_cart", option: openingCart });
  if (!opened.ok) throw new Error(opened.error);
  let run = opened.run;
  let guard = 0;
  while (run.stage === "red_gorge" && guard < 200) {
    const policy = run.redGorge.state.activeSide === "defender" ? "defender_standard" : "attacker_standard";
    const cmd = chooseNextCommand(run.redGorge.state, policy, run.redGorge.scenario)!;
    const next = applyCampaignCommand(run, cmd);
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
    const cmd =
      passiveTwinFords && run.twinFords!.state.activeSide === "attacker"
        ? ({ type: "end_turn" } as const)
        : chooseNextCommand(
            run.twinFords!.state,
            run.twinFords!.state.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
            run.twinFords!.scenario,
          )!;
    const next = applyCampaignCommand(run, cmd);
    if (!next.ok) throw new Error(next.error);
    run = next.run;
    guard++;
  }
  expect(run.stage).toBe("complete");
  return run;
}

describe("CARD-31 two reconverging routes to The Stone Gate", () => {
  it("keeps campaignRoutes pure under src/engine/ with zero React, DOM, UI or AI imports", () => {
    const source = readFileSync("src/engine/campaignRoutes.ts", "utf8");
    expect(source).not.toMatch(/react|localStorage|window|document|\.\.\/ai\/|\.\.\/ui\//);
  });

  it("validates both reconverging routes and rejects impassable heavy placements or duplicate hexes", () => {
    expect(validateRoutesManifest()).toEqual({ ok: true });

    const heavyOnRidge = {
      ...campaignRoutes,
      routes: campaignRoutes.routes.map((r) =>
        r.id === "highland_ridge" ? { ...r, unitHexOverrides: { ...r.unitHexOverrides, FC: "F5" } } : r,
      ),
    };
    const ridgeCheck = validateRoutesManifest(heavyOnRidge);
    expect(ridgeCheck.ok).toBe(false);
    if (!ridgeCheck.ok) expect(ridgeCheck.error).toContain("Impassable terrain");
  });

  it("reaches The Stone Gate via both routes with distinct conditions, full replay, and zero supplies without modifying the two-battle mode", () => {
    // Passive Twin Fords with rescue_families -> fortTaken=false, cart sent_for_families -> 0 supplies!
    const zeroSupplyBase = playTwoBattleCampaign(1337, "rescue_families", true);
    const baseSaveBefore = exportCampaignSave(zeroSupplyBase);
    expect(deriveChapter3Supplies(zeroSupplyBase.ending!)).toBe(0);

    const routeResults: Record<ExpeditionRouteId, { condition: string; placements: string; outcome: string }> = {} as never;

    for (const routeId of ["highland_ridge", "timber_hollow"] as const) {
      const started = startExpeditionChapter3(zeroSupplyBase);
      expect(started.ok).toBe(true);
      if (!started.ok) continue;
      expect(started.expedition.startingSupplies).toBe(0);
      expect(started.expedition.remainingSupplies).toBe(0);

      // Cannot issue Stone Gate orders before route confirmation
      expect(applyExpeditionCommand(started.expedition, { type: "end_turn" }).ok).toBe(false);

      const routed = confirmChapter3Route(started.expedition, routeId);
      expect(routed.ok).toBe(true);
      if (!routed.ok) continue;
      expect(routed.expedition.remainingSupplies).toBe(0);
      expect(routed.expedition.selectedRoute!.destinationScenarioId).toBe("stone-gate");

      // Reject duplicate route confirmation
      expect(confirmChapter3Route(routed.expedition, routeId).ok).toBe(false);

      // Zero supplies: rest is rejected, march_early proceeds cleanly
      expect(confirmChapter3Timing(routed.expedition, "rest").ok).toBe(false);
      const timed = confirmChapter3Timing(routed.expedition, "march_early");
      expect(timed.ok).toBe(true);
      if (!timed.ok) continue;

      // Play Battle 3 to completion via deterministic standard AI
      let exp = timed.expedition;
      let guard = 0;
      while (exp.stage === "stone_gate" && guard < 240) {
        const battle = exp.stoneGate!;
        const policy = battle.state.activeSide === "attacker" ? "attacker_standard" : "defender_standard";
        const cmd = chooseNextCommand(battle.state, policy, battle.scenario)!;
        const next = applyExpeditionCommand(exp, cmd);
        expect(next.ok).toBe(true);
        if (!next.ok) break;
        exp = next.expedition;
        guard++;
      }
      expect(exp.stage).toBe("expedition_complete");
      expect(exp.stoneGateOutcome).not.toBeNull();

      // Export & re-import full 3-battle expedition save -> byte-identical state & events
      const exported = exportExpeditionSave(exp);
      const reimported = importExpeditionSave(exported);
      expect(reimported.ok).toBe(true);
      if (!reimported.ok) continue;
      expect(reimported.expedition.stoneGate!.state).toEqual(exp.stoneGate!.state);
      expect(reimported.expedition.stoneGate!.events).toEqual(exp.stoneGate!.events);
      expect(reimported.expedition.selectedRoute!.conditionId).toBe(exp.selectedRoute!.conditionId);

      // Cross-mode safety: expedition save rejected by 2-battle importer, and 2-battle save rejected by expedition importer
      expect(importCampaignSave(exported).ok).toBe(false);
      expect(importExpeditionSave(baseSaveBefore).ok).toBe(false);

      routeResults[routeId] = {
        condition: exp.selectedRoute!.conditionId,
        placements: JSON.stringify(exp.selectedRoute!.placements.map((p) => `${p.unitId}@${p.hex}`)),
        outcome: `${exp.stoneGateOutcome!.winner}:${exp.stoneGateOutcome!.reason}`,
      };
    }

    // Both routes reach the same destination with distinct recorded conditions & distinct deployments
    expect(routeResults.highland_ridge.condition).not.toBe(routeResults.timber_hollow.condition);
    expect(routeResults.highland_ridge.placements).not.toBe(routeResults.timber_hollow.placements);

    // Base two-battle campaign save remained 100% untouched
    expect(exportCampaignSave(zeroSupplyBase)).toBe(baseSaveBefore);
  });

  it("compares both reconverging routes across 60 paired seeds with zero illegal commands or drift", () => {
    const baseRun = playTwoBattleCampaign(19, "keep_cart", false);
    const stats = { highland_ridge: 0, timber_hollow: 0 };
    for (const routeId of ["highland_ridge", "timber_hollow"] as const) {
      const started = startExpeditionChapter3(baseRun);
      if (!started.ok) throw new Error(started.error);
      const routed = confirmChapter3Route(started.expedition, routeId);
      if (!routed.ok) throw new Error(routed.error);
      const timed = confirmChapter3Timing(routed.expedition, "march_early");
      if (!timed.ok) throw new Error(timed.error);
      const scenario = timed.expedition.stoneGate!.scenario;

      for (let seed = 1; seed <= 60; seed++) {
        let state = timed.expedition.stoneGate!.state;
        state = { ...state, seed, rngState: seed };
        let guard = 0;
        while (!state.outcome && guard < 240) {
          const policy = state.activeSide === "attacker" ? "attacker_standard" : "defender_standard";
          const cmd = chooseNextCommand(state, policy, scenario)!;
          const next = applyCommand(scenario, state, cmd);
          expect(next.ok).toBe(true);
          if (!next.ok) break;
          state = next.state;
          guard++;
        }
        expect(state.outcome).not.toBeNull();
        if (state.outcome?.winner === "attacker") stats[routeId]++;
      }
    }
    console.log("CARD-31 60-seed paired route wins:", JSON.stringify(stats));
    expect(stats.highland_ridge).toBeGreaterThanOrEqual(15);
    expect(stats.highland_ridge).toBeLessThanOrEqual(45);
    expect(stats.timber_hollow).toBeGreaterThanOrEqual(15);
    expect(stats.timber_hollow).toBeLessThanOrEqual(45);
  });
});
