import { describe, expect, it } from "vitest";
import { chooseNextCommand } from "../../src/ai/policy";
import { deriveCampaignServiceHistory } from "../../src/engine/campaignHistory";
import {
  applyCampaignCommand,
  confirmCampaignChoice,
  createCampaignRun,
  exportCampaignSave,
  importCampaignSave,
} from "../../src/engine/campaignLog";
import {
  campaignHonours,
  deriveCampaignMemorialAndHonours,
  honouredActiveUnitIds,
  validateHonoursSpec,
} from "../../src/engine/campaignMemorial";
import {
  applyChapter3WaveCommand,
  applyExpeditionCommand,
  campaignRoutes,
  confirmChapter3Route,
  confirmChapter3Timing,
  confirmChapter3WaveDecision,
  exportExpeditionSave,
  importExpeditionSave,
  startExpeditionChapter3,
} from "../../src/engine/campaignRoutes";
import type { ExpeditionChapter3Run } from "../../src/engine/campaignRoutes";
import { completeBaseCampaign } from "./completeCampaign";

function unwrap(res: { ok: true; expedition: ExpeditionChapter3Run } | { ok: false; error: string }) {
  if (!res.ok) throw new Error(res.error);
  return res.expedition;
}

function playChapter3ThroughWave2(seed: number, reserveSlot?: string) {
  const base = completeBaseCampaign(seed);
  let exp = unwrap(startExpeditionChapter3(base, campaignRoutes));
  exp = unwrap(confirmChapter3Route(exp, "timber_hollow", campaignRoutes));
  exp = unwrap(confirmChapter3Timing(exp, "march_early", campaignRoutes, "none", false));
  while (exp.stage === "stone_gate") {
    const { state, scenario } = exp.stoneGate!;
    const cmd = chooseNextCommand(state, `${state.activeSide}_standard`, scenario)!;
    exp = unwrap(applyExpeditionCommand(exp, cmd));
  }
  if (!exp.waveEncounter) throw new Error(`Expected Wave 1 victory on seed ${seed}`);
  exp = unwrap(
    confirmChapter3WaveDecision(
      exp,
      "stand",
      reserveSlot ? { reserveRegimentId: "highland-reserve-guard", targetSlotId: reserveSlot } : null,
    ),
  );
  while (exp.stage === "wave2_active") {
    const wave = exp.waveEncounter!;
    const state = wave.wave2State!;
    const cmd = chooseNextCommand(state, `${state.activeSide}_standard`, wave.wave2Scenario!)!;
    exp = unwrap(applyChapter3WaveCommand(exp, cmd));
  }
  return exp;
}

describe("CARD-42 three-chapter event-sourced service history, Gate Keep memorial, and opt-in Campaign Veteran mode", () => {
  it("validates cosmetic-only Chapter 3 Gate Keep Honours spec with zero combat bonuses", () => {
    expect(validateHonoursSpec(campaignHonours)).toEqual({ ok: true });
    expect(campaignHonours.chapter3Distinction?.cosmeticOnly).toBe(true);
    expect(campaignHonours.chapter3Distinction?.combatBonus).toBe(false);
  });

  it("traces Chapter 3 Wave 1, Wave 2, and Reserve Relief deeds 1-to-1 to accepted events without duplicates or inheritance", () => {
    const exp = playChapter3ThroughWave2(1, "N1");
    expect(exp.waveEncounter?.reward.wave2Held).toBe(true);

    const history = deriveCampaignServiceHistory(exp.baseCampaign, undefined, exp);
    const memorial = deriveCampaignMemorialAndHonours(exp.baseCampaign, history, undefined, undefined, exp);

    // Every stone_gate & stone_gate_wave2 deed MUST anchor 1-to-1 to a real event in that battle's accepted event list
    const sgEvents = exp.stoneGate!.events;
    const w2Events = exp.waveEncounter!.wave2Events;
    let sawStoneGateDeed = false;
    let sawWave2Deed = false;

    for (const record of history.orderedRecords) {
      const seenIds = new Set<string>();
      for (const deed of record.deeds) {
        expect(seenIds.has(deed.id), `Duplicate deed id ${deed.id}`).toBe(false);
        seenIds.add(deed.id);
        if (deed.battle === "stone_gate") {
          sawStoneGateDeed = true;
          expect(sgEvents[deed.eventIndex]?.type).toBe(deed.eventType);
        } else if (deed.battle === "stone_gate_wave2") {
          sawWave2Deed = true;
          expect(w2Events[deed.eventIndex]?.type).toBe(deed.eventType);
        }
      }
    }
    expect(sawStoneGateDeed).toBe(true);
    expect(sawWave2Deed).toBe(true);

    // Deployed reserve relief detachment gets its own officer & Wave 2 deeds without inheriting N1's Red Gorge / Twin Fords history
    const reserveRec = history.recordsByRegiment["highland-reserve-guard"];
    expect(reserveRec).toBeDefined();
    expect(reserveRec!.officer?.displayName).toBe("Sgt. Callum Vane");
    expect(reserveRec!.battles.map((b) => b.battle)).toEqual(["stone_gate_wave2"]);
    expect(reserveRec!.deeds.every((d) => d.battle === "stone_gate_wave2")).toBe(true);

    // Gate Keep Honours awarded strictly to surviving Wave 2 defenders (cosmetic-only), never to relieved N1
    const relievedRegimentId = exp.waveEncounter!.relievedRegiments[0]!;
    const gateAwards = memorial.awards.filter((a) => a.honourId === "gate-keep-defender");
    expect(gateAwards.length).toBeGreaterThan(0);
    expect(gateAwards.every((a) => a.cosmeticOnly && !a.combatBonus)).toBe(true);
    expect(gateAwards.some((a) => a.regimentId === "highland-reserve-guard")).toBe(true);
    expect(gateAwards.some((a) => a.regimentId === relievedRegimentId)).toBe(false);

    // Honoured active unit IDs include Wave 2 survivors holding Gate Keep Honours
    const honouredUnits = honouredActiveUnitIds(exp.baseCampaign, memorial, exp.waveEncounter!.wave2Roster, exp);
    expect(honouredUnits.has("N1")).toBe(true);

    // Replay round-trip produces byte-identical service history & memorial with zero duplicates
    const roundTripped = importExpeditionSave(exportExpeditionSave(exp));
    expect(roundTripped.ok).toBe(true);
    if (!roundTripped.ok) return;
    const historyAfter = deriveCampaignServiceHistory(roundTripped.expedition.baseCampaign, undefined, roundTripped.expedition);
    const memorialAfter = deriveCampaignMemorialAndHonours(
      roundTripped.expedition.baseCampaign,
      historyAfter,
      undefined,
      undefined,
      roundTripped.expedition,
    );
    expect(historyAfter).toEqual(history);
    expect(memorialAfter).toEqual(memorial);
  });

  it("persists opt-in Veteran campaign difficulty across saves and Chapter 3 while keeping Standard saves byte-identical", () => {
    const standardRun = createCampaignRun(1337);
    const standardJson = exportCampaignSave(standardRun);
    expect(standardJson).not.toContain("veteran");
    expect(importCampaignSave(standardJson)).toMatchObject({ ok: true, run: { seed: 1337 } });

    let vetRun = createCampaignRun(1337, undefined, undefined, true);
    expect(vetRun.veteran).toBe(true);
    const open = confirmCampaignChoice(vetRun, { step: "opening_cart", option: "rescue_families" });
    if (!open.ok) throw new Error(open.error);
    vetRun = open.run;

    // Veteran AI plays a legal opening command on Red Gorge Attacker turn and preserves veteran: true through export/import
    const aiCmd = chooseNextCommand(vetRun.redGorge.state, "attacker_veteran", vetRun.redGorge.scenario)!;
    const afterAi = applyCampaignCommand(vetRun, aiCmd);
    if (!afterAi.ok) throw new Error(afterAi.error);
    vetRun = afterAi.run;

    const vetJson = exportCampaignSave(vetRun);
    expect(vetJson).toContain('"veteran":true');
    const restored = importCampaignSave(vetJson);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.run.veteran).toBe(true);
    expect(restored.run.redGorge.state).toEqual(vetRun.redGorge.state);

    // Invalid veteran values must be rejected cleanly
    expect(importCampaignSave(vetJson.replace('"veteran":true', '"veteran":false')).ok).toBe(false);
    expect(importCampaignSave(vetJson.replace('"veteran":true', '"veteran":"hard"')).ok).toBe(false);
  });
});
