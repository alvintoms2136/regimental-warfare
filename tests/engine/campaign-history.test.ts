import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseNextCommand } from "../../src/ai/policy";
import { deriveCampaignServiceHistory, selectHighlightDeeds } from "../../src/engine/campaignHistory";
import type { CampaignServiceHistory } from "../../src/engine/campaignHistory";
import {
  applyCampaignCommand,
  confirmCampaignChoice,
  createCampaignRun,
  exportCampaignSave,
  importCampaignSave,
} from "../../src/engine/campaignLog";
import type { CampaignRun } from "../../src/engine/campaignLog";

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

function assertEveryDeedTracesToRealEvent(run: CampaignRun, history: CampaignServiceHistory) {
  const seenIds = new Set<string>();
  for (const record of history.orderedRecords) {
    for (const deed of record.deeds) {
      expect(seenIds.has(deed.id)).toBe(false);
      seenIds.add(deed.id);
      const events = deed.battle === "red_gorge" ? run.redGorge.events : run.twinFords!.events;
      expect(deed.eventIndex).toBeGreaterThanOrEqual(0);
      expect(deed.eventIndex).toBeLessThan(events.length);
      expect(events[deed.eventIndex]!.type).toBe(deed.eventType);
    }
  }
}

describe("CARD-28 pure event-sourced campaign service history", () => {
  it("keeps campaignHistory pure under src/engine/ with zero React, DOM, UI or AI imports", () => {
    const source = readFileSync("src/engine/campaignHistory.ts", "utf8");
    expect(source).not.toMatch(/react|localStorage|window|document|\.\.\/ai\/|\.\.\/ui\//);
  });

  it("emits zero invented deeds before orders are issued and resets cleanly on restart", () => {
    const fresh = createCampaignRun(1337);
    const history = deriveCampaignServiceHistory(fresh);
    expect(history.orderedRecords.map((r) => r.regimentId)).toEqual(["west-guard", "east-guard", "wand-battery"]);
    for (const record of history.orderedRecords) {
      expect(record.deeds).toEqual([]);
      expect(record.totals.strikesMade).toBe(0);
      expect(record.totals.damageDealt).toBe(0);
      expect(record.totals.damageTaken).toBe(0);
      expect(record.totals.enemiesRouted).toBe(0);
    }
  });

  it("traces every deed to a real event, carries survivor history across flank swaps, and never leaks history to replacements", () => {
    // Seed 19: west-guard (G1) falls in Red Gorge; east-guard (G2) & wand-battery (WB) survive.
    const opened = confirmCampaignChoice(createCampaignRun(19), { step: "opening_cart", option: "keep_cart" });
    if (!opened.ok) throw new Error(opened.error);
    const atMuster = playStageWithAi(opened.run);
    const musterHistory = deriveCampaignServiceHistory(atMuster);
    assertEveryDeedTracesToRealEvent(atMuster, musterHistory);

    const fallenWestAtMuster = musterHistory.recordsByRegiment["west-guard"]!;
    const replWestAtMuster = musterHistory.recordsByRegiment["west-guard-replacement"]!;
    expect(fallenWestAtMuster.totals.fellInBattle).toBe(true);
    expect(fallenWestAtMuster.battles[0]!.fellEventIndex).not.toBeNull();
    expect(fallenWestAtMuster.deeds.some((d) => d.kind === "fell_in_battle")).toBe(true);

    // Replacement starts completely blank at muster — zero inherited deeds, damage, or routs!
    expect(replWestAtMuster.isReplacement).toBe(true);
    expect(replWestAtMuster.battles).toEqual([]);
    expect(replWestAtMuster.deeds).toEqual([]);
    expect(replWestAtMuster.totals.damageDealt).toBe(0);
    expect(replWestAtMuster.totals.damageTaken).toBe(0);
    expect(replWestAtMuster.totals.enemiesRouted).toBe(0);

    // Swap flanks: surviving east-guard goes NORTH (N1 at C3), replacement west-guard goes SOUTH (S1 at C7).
    const escorted = confirmCampaignChoice(atMuster, { step: "muster_escort", option: "east-guard" });
    if (!escorted.ok) throw new Error(escorted.error);
    const deployed = confirmCampaignChoice(escorted.run, { step: "crossing_flank", option: "north" });
    if (!deployed.ok) throw new Error(deployed.error);
    const completed = playStageWithAi(deployed.run);
    expect(completed.stage).toBe("complete");

    const finalHistory = deriveCampaignServiceHistory(completed);
    assertEveryDeedTracesToRealEvent(completed, finalHistory);

    // Surviving east-guard spans BOTH battles (G2 in Red Gorge + N1 in Twin Fords)
    const eastFinal = finalHistory.recordsByRegiment["east-guard"]!;
    expect(eastFinal.battles.map((b) => [b.battle, b.unitId])).toEqual([
      ["red_gorge", "G2"],
      ["twin_fords", "N1"],
    ]);

    // Replacement west-guard only fought Twin Fords (S1) and has zero Red Gorge deeds
    const replFinal = finalHistory.recordsByRegiment["west-guard-replacement"]!;
    expect(replFinal.battles.map((b) => [b.battle, b.unitId])).toEqual([["twin_fords", "S1"]]);
    expect(replFinal.deeds.every((d) => d.battle === "twin_fords")).toBe(true);

    // Fallen west-guard stayed frozen in Red Gorge with zero Twin Fords deeds
    const fallenWestFinal = finalHistory.recordsByRegiment["west-guard"]!;
    expect(fallenWestFinal.battles.map((b) => b.battle)).toEqual(["red_gorge"]);
    expect(fallenWestFinal.deeds).toEqual(fallenWestAtMuster.deeds);

    // Replay / save round-trip produces byte-identical service history with zero duplicates
    const roundTripped = importCampaignSave(exportCampaignSave(completed));
    expect(roundTripped.ok).toBe(true);
    if (!roundTripped.ok) return;
    expect(deriveCampaignServiceHistory(roundTripped.run)).toEqual(finalHistory);
    expect(selectHighlightDeeds(eastFinal).length).toBeGreaterThan(0);
  });

  it("traces objective capture progress events accurately in Twin Fords", () => {
    // Build a Twin Fords run where N1 marches straight to J5 and presses/captures East Fort
    const opened = confirmCampaignChoice(createCampaignRun(1), { step: "opening_cart", option: "keep_cart" });
    if (!opened.ok) throw new Error(opened.error);
    const atMuster = playStageWithAi(opened.run);
    const escorted = confirmCampaignChoice(atMuster, { step: "muster_escort", option: "west-guard" });
    if (!escorted.ok) throw new Error(escorted.error);
    const deployed = confirmCampaignChoice(escorted.run, { step: "crossing_flank", option: "north" });
    if (!deployed.ok) throw new Error(deployed.error);

    // Search a few seeds for an organic capture or verify capture events across seeds 1..60
    let foundCapture = false;
    for (let seed = 1; seed <= 80 && !foundCapture; seed++) {
      const r0 = confirmCampaignChoice(createCampaignRun(seed), { step: "opening_cart", option: "keep_cart" });
      if (!r0.ok) continue;
      const r1 = playStageWithAi(r0.run);
      const r2 = confirmCampaignChoice(r1, { step: "muster_escort", option: "west-guard" });
      if (!r2.ok) continue;
      const r3 = confirmCampaignChoice(r2.run, { step: "crossing_flank", option: "north" });
      if (!r3.ok) continue;
      const done = playStageWithAi(r3.run);
      const hasCapEvent = done.twinFords!.events.some((e) => e.type === "tower_captured_progress");
      if (!hasCapEvent) continue;
      const hist = deriveCampaignServiceHistory(done);
      assertEveryDeedTracesToRealEvent(done, hist);
      const capDeeds = hist.orderedRecords.flatMap((rec) => rec.deeds.filter((d) => d.kind === "objective_capture"));
      expect(capDeeds.length).toBeGreaterThan(0);
      expect(capDeeds.every((d) => d.battle === "twin_fords" && d.eventType === "tower_captured_progress")).toBe(true);
      foundCapture = true;
    }
    expect(foundCapture).toBe(true);
  });
});
