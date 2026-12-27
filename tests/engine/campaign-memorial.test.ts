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
  campaignHonours,
  deriveCampaignMemorialAndHonours,
  honouredActiveUnitIds,
  validateHonoursSpec,
} from "../../src/engine/campaignMemorial";
import { replayCommands } from "../../src/engine/replay";

function playStageWithAi(run: CampaignRun): CampaignRun {
  let current = run;
  const stage = run.stage;
  let guard = 0;
  while (current.stage === stage && guard < 200) {
    const battle = stage === "red_gorge" ? current.redGorge : current.twinFords!;
    const policy = battle.state.activeSide === "defender" ? "defender_standard" : "attacker_standard";
    const order = chooseNextCommand(battle.state, policy, battle.scenario)!;
    const next = applyCampaignCommand(current, order);
    if (!next.ok) throw new Error(next.error);
    current = next.run;
    guard++;
  }
  if (current.stage === stage) throw new Error(`Stuck in ${stage}`);
  return current;
}

function playPassiveRedGorgeToMuster(seed: number): CampaignRun {
  const opened = confirmCampaignChoice(createCampaignRun(seed), { step: "opening_cart", option: "keep_cart" });
  if (!opened.ok) throw new Error(opened.error);
  let run = opened.run;
  let guard = 0;
  while (run.stage === "red_gorge" && guard < 200) {
    const cmd =
      run.redGorge.state.activeSide === "attacker"
        ? chooseNextCommand(run.redGorge.state, "attacker_standard", run.redGorge.scenario)!
        : ({ type: "end_turn" } as const);
    const next = applyCampaignCommand(run, cmd);
    if (!next.ok) throw new Error(next.error);
    run = next.run;
    guard++;
  }
  expect(run.stage).toBe("muster");
  return run;
}

describe("CARD-29 fallen companies memorial and cosmetic battle honours", () => {
  it("keeps campaignMemorial pure under src/engine/ with zero React, DOM, UI or AI imports", () => {
    const source = readFileSync("src/engine/campaignMemorial.ts", "utf8");
    expect(source).not.toMatch(/react|localStorage|window|document|\.\.\/ai\/|\.\.\/ui\//);
  });

  it("validates cosmetic-only honours and rejects combat bonuses or replacement inheritance", () => {
    expect(validateHonoursSpec()).toEqual({ ok: true });

    const withCombatBonus = {
      ...campaignHonours,
      distinction: { ...campaignHonours.distinction, combatBonus: true, cosmeticOnly: false },
    };
    const bonusCheck = validateHonoursSpec(withCombatBonus);
    expect(bonusCheck.ok).toBe(false);

    const allowingRepl = {
      ...campaignHonours,
      distinction: { ...campaignHonours.distinction, allowReplacements: true },
    };
    expect(validateHonoursSpec(allowingRepl).ok).toBe(false);
  });

  it("shows fallen companies in the memorial, awards Red Gorge Honours only to qualifying survivors, and never transfers honours to replacements", () => {
    // Seed 19: west-guard (G1) falls in Red Gorge; east-guard (G2) & wand-battery (WB) survive and deal damage/rout FC.
    const opened = confirmCampaignChoice(createCampaignRun(19), { step: "opening_cart", option: "keep_cart" });
    if (!opened.ok) throw new Error(opened.error);
    const atMuster = playStageWithAi(opened.run);
    const memorial = deriveCampaignMemorialAndHonours(atMuster);

    // Fallen West Guard appears on the memorial with Capt. Aldric Vance and replacement noted separately
    expect(memorial.fallen.map((f) => f.regimentId)).toContain("west-guard");
    const fallenWest = memorial.fallen.find((f) => f.regimentId === "west-guard")!;
    expect(fallenWest.battle).toBe("red_gorge");
    expect(fallenWest.officer?.officerId).toBe("aldric-vance");
    expect(fallenWest.replacedByRegimentId).toBe("west-guard-replacement");
    expect(fallenWest.replacedByOfficer?.officerId).toBe("bram-mercer");
    expect(atMuster.redGorge.events[fallenWest.eventIndex]!.type).toBe("strike");

    // Fallen West Guard does NOT receive the survival honour, and its replacement inherits ZERO honours!
    expect(memorial.awardsByRegiment["west-guard"]).toBeUndefined();
    expect(memorial.awardsByRegiment["west-guard-replacement"]).toBeUndefined();

    // At least one surviving Red Gorge regiment (G2 or WB) earned cosmetic Red Gorge Honours
    expect(memorial.awards.length).toBeGreaterThan(0);
    for (const award of memorial.awards) {
      expect(award.cosmeticOnly).toBe(true);
      expect(award.combatBonus).toBe(false);
      expect(award.regimentId).not.toMatch(/-replacement$/);
      expect(atMuster.redGorge.events[award.anchorEventIndex]!.type).toBe("match_ended");
    }

    // Deploy into Twin Fords and verify honoured unit IDs track surviving honoured regiments (even across flank swap!)
    const escorted = confirmCampaignChoice(atMuster, { step: "muster_escort", option: "east-guard" });
    if (!escorted.ok) throw new Error(escorted.error);
    const deployed = confirmCampaignChoice(escorted.run, { step: "crossing_flank", option: "north" });
    if (!deployed.ok) throw new Error(deployed.error);

    const honouredUnits = honouredActiveUnitIds(deployed.run);
    // Replacement west-guard on S1 is NEVER honoured; fresh C1 and FC are NEVER honoured!
    expect(honouredUnits.has("S1")).toBe(false);
    expect(honouredUnits.has("C1")).toBe(false);
    expect(honouredUnits.has("FC")).toBe(false);

    // Complete Twin Fords and verify reload round-trip preserves identical memorial & awards with zero duplicates
    const completed = playStageWithAi(deployed.run);
    const finalMemorial = deriveCampaignMemorialAndHonours(completed);
    const reimported = importCampaignSave(exportCampaignSave(completed));
    expect(reimported.ok).toBe(true);
    if (!reimported.ok) return;
    expect(deriveCampaignMemorialAndHonours(reimported.run)).toEqual(finalMemorial);
  });

  it("withholds honours when a Red Gorge garrison does not meet the visible damage/rout threshold", () => {
    // Passive Red Gorge on seed 1337 routes all defenders (0 survivors -> 0 honours, 3 fallen memorial entries)
    const routed = playPassiveRedGorgeToMuster(1337);
    const mem = deriveCampaignMemorialAndHonours(routed);
    expect(mem.awards).toEqual([]);
    expect(mem.fallen.map((f) => f.regimentId).sort()).toEqual(["east-guard", "wand-battery", "west-guard"]);
  });

  it("proves cosmetic honours leave Twin Fords combat rolls, RNG, and outcomes byte-identical across 30 seeds", () => {
    let honouredRunsObserved = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const r0 = confirmCampaignChoice(createCampaignRun(seed), { step: "opening_cart", option: "keep_cart" });
      if (!r0.ok) throw new Error(r0.error);
      const r1 = playStageWithAi(r0.run);
      const r2 = confirmCampaignChoice(r1, { step: "muster_escort", option: "west-guard" });
      if (!r2.ok) throw new Error(r2.error);
      const r3 = confirmCampaignChoice(r2.run, { step: "crossing_flank", option: "north" });
      if (!r3.ok) throw new Error(r3.error);
      const done = playStageWithAi(r3.run);

      const mem = deriveCampaignMemorialAndHonours(done);
      if (mem.awards.length > 0) honouredRunsObserved++;

      // Direct engine replay of Twin Fords using only deployment.scenario (zero honours input) matches byte-for-byte
      const pureReplay = replayCommands(done.deployment!.scenario, seed, done.twinFords!.commands);
      expect(pureReplay.ok).toBe(true);
      if (!pureReplay.ok) continue;
      expect(pureReplay.state).toEqual(done.twinFords!.state);
      expect(pureReplay.events).toEqual(done.twinFords!.events);
    }
    expect(honouredRunsObserved).toBeGreaterThan(0);
  });
});
