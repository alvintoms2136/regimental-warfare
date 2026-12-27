import { describe, expect, it } from "vitest";
import { chooseNextCommand } from "../../src/ai/policy";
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
  previewCivilianSpecialist,
  startExpeditionChapter3,
} from "../../src/engine/campaignRoutes";
import { applyCommand } from "../../src/engine/game";
import { reachableHexes } from "../../src/engine/movement";
import { replayCommands } from "../../src/engine/replay";
import { createGameState } from "../../src/engine/scenario";
import type { Command, Scenario } from "../../src/engine/types";

function completeTwoBattles(
  seed: number,
  cart: "rescue_families" | "keep_cart",
  passiveTwinFords = false,
): CampaignRun {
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
    const cmd =
      passiveTwinFords && battle.state.activeSide === "attacker"
        ? ({ type: "end_turn" } as const)
        : chooseNextCommand(
            battle.state,
            battle.state.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
            battle.scenario,
          )!;
    const next = applyCampaignCommand(run, cmd);
    if (!next.ok) throw new Error(next.error);
    run = next.run;
    guard++;
  }
  return run;
}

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

describe("CARD-33 civilian expertise (Gorge Bridgewrights) traceable to earlier rescue", () => {
  it("unlocks timber_causeway strictly when rescued families escaped with the convoy and keeps the unaided approach open", () => {
    // 1. Kept supply cart -> families left behind -> specialist unavailable, unaided still open
    const leftBehindRun = completeTwoBattles(19, "keep_cart", false);
    expect(leftBehindRun.ending!.familiesFate).toBe("left_behind");
    const sLeft = startExpeditionChapter3(leftBehindRun);
    if (!sLeft.ok) throw new Error(sLeft.error);
    const rLeft = confirmChapter3Route(sLeft.expedition, "highland_ridge");
    if (!rLeft.ok) throw new Error(rLeft.error);
    const tLeft = previewCampTiming(rLeft.expedition.selectedRoute!, "march_early");
    if (!tLeft.ok) throw new Error(tLeft.error);

    const deniedAid = previewCivilianSpecialist(tLeft.preview, leftBehindRun.ending!, "timber_causeway");
    expect(deniedAid.ok).toBe(true);
    if (deniedAid.ok) {
      expect(deniedAid.preview.available).toBe(false);
      expect(deniedAid.preview.applied).toBe(false);
      expect(deniedAid.preview.disabledReason).toContain("rescuing the stranded families");
    }
    expect(confirmChapter3Timing(rLeft.expedition, "march_early", campaignRoutes, "timber_causeway").ok).toBe(false);
    // Unaided approach remains open
    expect(confirmChapter3Timing(rLeft.expedition, "march_early", campaignRoutes, "none").ok).toBe(true);

    // 2. Rescued families & escort survived -> timber_causeway unlocked!
    const rescuedRun = completeTwoBattles(1337, "rescue_families", true);
    expect(rescuedRun.ending!.familiesFate).toBe("escaped_with_convoy");
    const sRescued = startExpeditionChapter3(rescuedRun);
    if (!sRescued.ok) throw new Error(sRescued.error);
    const rRescued = confirmChapter3Route(sRescued.expedition, "timber_hollow");
    if (!rRescued.ok) throw new Error(rRescued.error);

    const unaided = confirmChapter3Timing(rRescued.expedition, "march_early", campaignRoutes, "none");
    const aided = confirmChapter3Timing(rRescued.expedition, "march_early", campaignRoutes, "timber_causeway");
    expect(unaided.ok && aided.ok).toBe(true);
    if (!unaided.ok || !aided.ok) return;

    // Verify concrete terrain & heavy-armor approach change on H6 / D4 / E5 (while H4 & F5 stay ridge)
    expect(unaided.expedition.stoneGate!.scenario.cellsById["H6"]!.terrain).toBe("ridge");
    expect(unaided.expedition.stoneGate!.scenario.cellsById["D4"]!.terrain).toBe("plain");
    expect(unaided.expedition.stoneGate!.scenario.cellsById["E5"]!.terrain).toBe("plain");
    expect(aided.expedition.stoneGate!.scenario.cellsById["H6"]!.terrain).toBe("plain");
    expect(aided.expedition.stoneGate!.scenario.cellsById["D4"]!.terrain).toBe("woods");
    expect(aided.expedition.stoneGate!.scenario.cellsById["E5"]!.terrain).toBe("woods");
    expect(aided.expedition.stoneGate!.scenario.cellsById["F5"]!.terrain).toBe("ridge");

    // Place FC at G6 and prove FC can flank directly onto breached H6 only with the pioneers' sap!
    const fcOnG6Unaided = {
      ...unaided.expedition.stoneGate!.state,
      units: unaided.expedition.stoneGate!.state.units.map((u) => (u.id === "FC" ? { ...u, hex: "G6" } : u)),
    };
    const fcOnG6Aided = {
      ...aided.expedition.stoneGate!.state,
      units: aided.expedition.stoneGate!.state.units.map((u) => (u.id === "FC" ? { ...u, hex: "G6" } : u)),
    };
    const reachWithout = new Set(reachableHexes(unaided.expedition.stoneGate!.scenario, fcOnG6Unaided, "FC").map((r) => r.hex));
    const reachWith = new Set(reachableHexes(aided.expedition.stoneGate!.scenario, fcOnG6Aided, "FC").map((r) => r.hex));
    expect(reachWithout.has("H6")).toBe(false);
    expect(reachWith.has("H6")).toBe(true);

    // Full 3-battle save/import round-trip preserves civilianAid & transformed Stone Gate terrain
    const cmd = chooseNextCommand(
      aided.expedition.stoneGate!.state,
      "attacker_standard",
      aided.expedition.stoneGate!.scenario,
    )!;
    const stepped = applyExpeditionCommand(aided.expedition, cmd);
    expect(stepped.ok).toBe(true);
    if (!stepped.ok) return;
    const reimported = importExpeditionSave(exportExpeditionSave(stepped.expedition));
    expect(reimported.ok).toBe(true);
    if (!reimported.ok) return;
    expect(reimported.expedition.selectedAid!.aid).toBe("timber_causeway");
    expect(reimported.expedition.stoneGate!.scenario.cellsById["H6"]!.terrain).toBe("plain");
    expect(reimported.expedition.stoneGate!.state).toEqual(stepped.expedition.stoneGate!.state);
  });

  it("compares the same Stone Gate scenario with and without bridgewrights across 100 paired seeds on both routes", () => {
    const rescuedRun = completeTwoBattles(19, "rescue_families", false);
    expect(rescuedRun.ending!.familiesFate).toBe("escaped_with_convoy");

    const results: Record<string, unknown> = {};
    for (const routeId of ["highland_ridge", "timber_hollow"] as const) {
      const started = startExpeditionChapter3(rescuedRun);
      if (!started.ok) throw new Error(started.error);
      const routed = confirmChapter3Route(started.expedition, routeId);
      if (!routed.ok) throw new Error(routed.error);

      const withoutAid = confirmChapter3Timing(routed.expedition, "march_early", campaignRoutes, "none");
      const withAid = confirmChapter3Timing(routed.expedition, "march_early", campaignRoutes, "timber_causeway");
      if (!withoutAid.ok || !withAid.ok) throw new Error("Setup failed");

      const sWithout = sweepScenario(withoutAid.expedition.stoneGate!.scenario, 100);
      const sWith = sweepScenario(withAid.expedition.stoneGate!.scenario, 100);
      expect(sWithout.illegal).toBe(0);
      expect(sWith.illegal).toBe(0);
      expect(sWithout.drift).toBe(0);
      expect(sWith.drift).toBe(0);
      results[routeId] = { without: sWithout, withBridgewrights: sWith, diffPp: Number(((sWith.winRate - sWithout.winRate) * 100).toFixed(1)) };
    }
    console.log("CARD-33 100-seed paired specialist comparison:", JSON.stringify(results));
  });
});
