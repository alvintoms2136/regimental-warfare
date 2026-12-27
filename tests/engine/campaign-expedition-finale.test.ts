import { describe, expect, it } from "vitest";
import { chooseNextCommand } from "../../src/ai/policy";
import { completeBaseCampaign } from "./completeCampaign";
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

describe("CARD-39A Chapter 3 finale: opt-in Resonance, Stand/Withdraw Wave 2, Reserve Relief & save compatibility", () => {
  it("rejects out-of-order wave settings before a route or camp choice", () => {
    const started = startExpeditionChapter3(completeBaseCampaign(1), campaignRoutes);
    if (!started.ok) throw new Error(started.error);
    const routed = confirmChapter3Route(started.expedition, "timber_hollow", campaignRoutes);
    if (!routed.ok) throw new Error(routed.error);
    for (const checkpoint of [started.expedition, routed.expedition]) {
      const raw = JSON.parse(exportExpeditionSave(checkpoint));
      expect(importExpeditionSave(JSON.stringify(raw)).ok).toBe(true);
      raw.chapter3.waveDecision = "stand";
      expect(importExpeditionSave(JSON.stringify(raw)).ok).toBe(false);
    }
  });

  it("supports opt-in Stone Gate Resonance with per-battle 2 Quartz/side and round-trips through expedition saves", () => {
    const base = completeBaseCampaign(1);
    const started = startExpeditionChapter3(base, campaignRoutes);
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const routed = confirmChapter3Route(started.expedition, "highland_ridge", campaignRoutes);
    expect(routed.ok).toBe(true);
    if (!routed.ok) return;

    const timed = confirmChapter3Timing(routed.expedition, "march_early", campaignRoutes, "none", true);
    expect(timed.ok).toBe(true);
    if (!timed.ok) return;

    expect(timed.expedition.resonanceEnabled).toBe(true);
    expect(timed.expedition.stoneGate?.scenario.resonance?.variantId).toBe("stone-gate-resonance-starter");
    expect(timed.expedition.stoneGate?.state.quartz).toEqual({ attacker: 2, defender: 2 });

    const saved = exportExpeditionSave(timed.expedition);
    const restored = importExpeditionSave(saved);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.expedition.resonanceEnabled).toBe(true);
    expect(restored.expedition.stoneGate?.state.quartz).toEqual({ attacker: 2, defender: 2 });
  });

  it("starts a standard counter-wave without carrying Stone Gate caster status or Quartz", () => {
    const started = startExpeditionChapter3(completeBaseCampaign(20), campaignRoutes);
    if (!started.ok) throw new Error(started.error);
    const route = confirmChapter3Route(started.expedition, "timber_hollow", campaignRoutes);
    if (!route.ok) throw new Error(route.error);
    const timed = confirmChapter3Timing(route.expedition, "march_early", campaignRoutes, "none", true);
    if (!timed.ok) throw new Error(timed.error);
    let expedition = timed.expedition;
    while (expedition.stage === "stone_gate") {
      const { state, scenario } = expedition.stoneGate!;
      const command = chooseNextCommand(state, `${state.activeSide}_standard`, scenario)!;
      const next = applyExpeditionCommand(expedition, command);
      if (!next.ok) throw new Error(next.error);
      expedition = next.expedition;
    }
    const caster = expedition.stoneGate!.state.units.find(unit => unit.id === "C1")!;
    expect(caster.readiness).toBe("tuned");
    const stood = confirmChapter3WaveDecision(expedition, "stand", null);
    if (!stood.ok) throw new Error(stood.error);
    const counter = stood.expedition.waveEncounter!.wave2State!;
    expect(counter.quartz).toBeUndefined();
    expect(counter.variantId).toBeUndefined();
    expect(counter.units.some(unit => "ward" in unit || "readiness" in unit)).toBe(false);
    expect(counter.units.find(unit => unit.id === "C1")?.strength).toBe(caster.strength);
    const resume = importExpeditionSave(exportExpeditionSave(stood.expedition));
    if (!resume.ok) throw new Error(resume.error);
    expect(resume.expedition.waveEncounter?.wave2State).toEqual(counter);
  });

  it("supports Withdraw and Stand + Reserve Relief after Wave 1 victory, replays without duplicate rewards, and keeps legacy saves valid", () => {
    // Find a seed with a Stone Gate Wave 1 victory
    let winningExp = null;
    for (let seed = 1; seed <= 40; seed++) {
      const base = completeBaseCampaign(seed);
      const started = startExpeditionChapter3(base, campaignRoutes);
      if (!started.ok) continue;
      const routed = confirmChapter3Route(started.expedition, "timber_hollow", campaignRoutes);
      if (!routed.ok) continue;
      const timed = confirmChapter3Timing(routed.expedition, "march_early", campaignRoutes, "none", false);
      if (!timed.ok) continue;
      let exp = timed.expedition;
      while (exp.stage === "stone_gate") {
        const b = exp.stoneGate!;
        const cmd = chooseNextCommand(
          b.state,
          b.state.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
          b.scenario,
        )!;
        const next = applyExpeditionCommand(exp, cmd);
        if (!next.ok) throw new Error(next.error);
        exp = next.expedition;
      }
      if (exp.stoneGateOutcome?.winner === "attacker") {
        winningExp = exp;
        break;
      }
    }
    expect(winningExp).not.toBeNull();
    if (!winningExp) return;
    expect(winningExp.waveEncounter?.stage).toBe("stand_or_withdraw");

    // 1. Legacy CARD-38 save without waveDecision/resonanceEnabled still imports cleanly!
    const legacyRaw = JSON.parse(exportExpeditionSave(winningExp));
    delete legacyRaw.chapter3.waveDecision;
    delete legacyRaw.chapter3.reserveSubstitution;
    delete legacyRaw.chapter3.wave2Commands;
    delete legacyRaw.chapter3.resonanceEnabled;
    const importedLegacy = importExpeditionSave(JSON.stringify(legacyRaw));
    expect(importedLegacy.ok).toBe(true);
    if (importedLegacy.ok) {
      expect(importedLegacy.expedition.stage).toBe("expedition_complete");
      expect(importedLegacy.expedition.waveEncounter?.stage).toBe("stand_or_withdraw");
    }

    // 2. Withdraw path preserves earned victory with 0 bonus and rejects Wave 2 orders
    const withdrawn = confirmChapter3WaveDecision(winningExp, "withdraw", null);
    expect(withdrawn.ok).toBe(true);
    if (!withdrawn.ok) return;
    expect(withdrawn.expedition.stage).toBe("expedition_complete");
    expect(withdrawn.expedition.waveEncounter?.reward.withdrewSafely).toBe(true);
    expect(withdrawn.expedition.remainingSupplies).toBe(winningExp.remainingSupplies);
    expect(applyChapter3WaveCommand(withdrawn.expedition, { type: "end_turn" }).ok).toBe(false);

    const withdrawnReplay = importExpeditionSave(exportExpeditionSave(withdrawn.expedition));
    expect(withdrawnReplay.ok).toBe(true);
    if (withdrawnReplay.ok) {
      expect(withdrawnReplay.expedition.waveEncounter?.reward).toEqual(withdrawn.expedition.waveEncounter?.reward);
    }

    // 3. Stand + Reserve Relief path runs Wave 2 legally, replays identically, and awards at most +1 supply
    const stood = confirmChapter3WaveDecision(winningExp, "stand", {
      reserveRegimentId: "highland-reserve-guard",
      targetSlotId: "N1",
    });
    expect(stood.ok).toBe(true);
    if (!stood.ok) return;
    expect(stood.expedition.stage).toBe("wave2_active");
    expect(stood.expedition.waveEncounter?.wave2Scenario?.soloSide).toBe("defender");
    // No duplicate regiments deployed!
    const regIds = stood.expedition.waveEncounter!.wave2Roster.map((r) => r.regimentId);
    expect(new Set(regIds).size).toBe(regIds.length);
    expect(regIds).toContain("highland-reserve-guard");

    let cur = stood.expedition;
    while (cur.stage === "wave2_active") {
      const bState = cur.waveEncounter!.wave2State!;
      const bScenario = cur.waveEncounter!.wave2Scenario!;
      const cmd = chooseNextCommand(
        bState,
        bState.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
        bScenario,
      )!;
      const next = applyChapter3WaveCommand(cur, cmd);
      expect(next.ok).toBe(true);
      if (!next.ok) break;
      cur = next.expedition;
    }
    expect(cur.stage).toBe("expedition_complete");
    const expectedBonus = cur.waveEncounter!.reward.wave2Held ? 1 : 0;
    expect(cur.remainingSupplies).toBe(winningExp.remainingSupplies + expectedBonus);

    const standReplay = importExpeditionSave(exportExpeditionSave(cur));
    expect(standReplay.ok).toBe(true);
    if (!standReplay.ok) return;
    expect(standReplay.expedition.remainingSupplies).toBe(cur.remainingSupplies);
    expect(standReplay.expedition.waveEncounter?.reward).toEqual(cur.waveEncounter?.reward);
    expect(standReplay.expedition.waveEncounter?.wave2State).toEqual(cur.waveEncounter?.wave2State);
  });
});
