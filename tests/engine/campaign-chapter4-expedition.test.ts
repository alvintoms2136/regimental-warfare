import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseNextCommand } from "../../src/ai/policy";
import {
  campaignArc,
  resolveCampaignArcEnding,
  validateCampaignArc,
  type CampaignArcEndingId,
} from "../../src/engine/campaignArc";
import { deriveCampaignServiceHistory } from "../../src/engine/campaignHistory";
import {
  campaignHonours,
  deriveCampaignMemorialAndHonours,
  honouredActiveUnitIds,
  validateHonoursSpec,
} from "../../src/engine/campaignMemorial";
import { applyCampaignCommand, confirmCampaignChoice, createCampaignRun, exportCampaignSave, importCampaignSave } from "../../src/engine/campaignLog";
import {
  applyChapter4Command,
  applyExpeditionCommand,
  confirmChapter3Route,
  confirmChapter3Timing,
  confirmChapter3WaveDecision,
  exportExpeditionSave,
  importExpeditionSave,
  startChapter4Expedition,
  startExpeditionChapter3,
  type ExpeditionChapter3Run,
} from "../../src/engine/campaignRoutes";

function finishChapter3(seed: number, openingCart: "rescue_families" | "keep_cart" = "rescue_families"): ExpeditionChapter3Run {
  let run = createCampaignRun(seed);
  run = (confirmCampaignChoice(run, { step: "opening_cart", option: openingCart }) as { ok: true; run: typeof run }).run;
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
  let exp = (startExpeditionChapter3(run) as { ok: true; expedition: ExpeditionChapter3Run }).expedition;
  exp = (confirmChapter3Route(exp, "timber_hollow") as { ok: true; expedition: ExpeditionChapter3Run }).expedition;
  exp = (confirmChapter3Timing(exp, "march_early") as { ok: true; expedition: ExpeditionChapter3Run }).expedition;
  while (exp.stage === "stone_gate" && exp.stoneGate) {
    const cmd = chooseNextCommand(
      exp.stoneGate.state,
      exp.stoneGate.state.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
      exp.stoneGate.scenario,
    )!;
    exp = (applyExpeditionCommand(exp, cmd) as { ok: true; expedition: ExpeditionChapter3Run }).expedition;
  }
  if (exp.waveEncounter?.stage === "stand_or_withdraw") {
    exp = (confirmChapter3WaveDecision(exp, "withdraw") as { ok: true; expedition: ExpeditionChapter3Run }).expedition;
  }
  return exp;
}

function playChapter4(exp: ExpeditionChapter3Run, maxOrders = 240): ExpeditionChapter3Run {
  let cur = (startChapter4Expedition(exp) as { ok: true; expedition: ExpeditionChapter3Run }).expedition;
  let steps = 0;
  while (cur.stage === "ashen_causeway" && cur.ashenCauseway && steps < maxOrders) {
    const cmd = chooseNextCommand(
      cur.ashenCauseway.state,
      cur.ashenCauseway.state.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
      cur.ashenCauseway.scenario,
    )!;
    const res = applyChapter4Command(cur, cmd);
    expect(res.ok).toBe(true);
    if (!res.ok) break;
    cur = res.expedition;
    steps++;
  }
  return cur;
}

describe("CARD-50 full 4-chapter expedition save, Watch Citadel honours, memorial & epilogue", () => {
  it("preserves pure src/engine/ isolation and validates Watch Citadel honours & Chapter 4 epilogues", () => {
    for (const file of [
      "src/engine/campaignChapter4.ts",
      "src/engine/campaignRoutes.ts",
      "src/engine/campaignHistory.ts",
      "src/engine/campaignMemorial.ts",
      "src/engine/campaignArc.ts",
    ]) {
      const src = readFileSync(file, "utf8");
      expect(src).not.toMatch(/react|localStorage|window|document|\.\.\/ai\/|\.\.\/ui\//);
    }

    expect(validateHonoursSpec()).toEqual({ ok: true });
    expect(campaignHonours.chapter4Distinction).toMatchObject({
      id: "watch-citadel-victor",
      title: "Watch Citadel Honours",
      cosmeticOnly: true,
      combatBonus: false,
      allowReplacements: false,
      requireBattle: "ashen_causeway",
      requireSurvived: true,
    });
    expect(validateCampaignArc()).toEqual({ ok: true });
    const ch4Text = campaignArc.chapter4Endings.map((e) => `${e.title} ${e.summary}`).join(" ").toLowerCase();
    expect(ch4Text).not.toMatch(/bridge memory|paladin conductor|eden's daughter/);
  });

  it("round-trips mid-battle and completed 4-chapter saves while keeping legacy 2-battle and 3-battle saves intact", () => {
    const ch3Done = finishChapter3(1);

    // 1. Legacy 2-battle save remains unchanged
    const base2Json = exportCampaignSave(ch3Done.baseCampaign);
    const restored2 = importCampaignSave(base2Json);
    expect(restored2.ok).toBe(true);
    if (restored2.ok) expect(exportCampaignSave(restored2.run)).toBe(base2Json);

    // 2. Legacy 3-battle save omits chapter4 and round-trips byte-identically
    const ch3Json = exportExpeditionSave(ch3Done);
    expect(ch3Json).not.toContain('"chapter4"');
    const restored3 = importExpeditionSave(ch3Json);
    expect(restored3.ok).toBe(true);
    if (restored3.ok) {
      expect(restored3.expedition.ashenCauseway).toBeNull();
      expect(restored3.expedition.chapter4Muster).toBeNull();
      expect(exportExpeditionSave(restored3.expedition)).toBe(ch3Json);
    }

    // 3. Mid-battle Chapter 4 checkpoint round-trips exact state, rngState & muster
    const midCh4 = playChapter4(ch3Done, 6);
    expect(midCh4.stage).toBe("ashen_causeway");
    expect(midCh4.ashenCauseway).not.toBeNull();
    expect(midCh4.chapter4Muster?.length).toBe(5);
    const midJson = exportExpeditionSave(midCh4);
    expect(midJson).toContain('"chapter4"');
    const restoredMid = importExpeditionSave(midJson);
    expect(restoredMid.ok).toBe(true);
    if (restoredMid.ok) {
      expect(restoredMid.expedition.stage).toBe("ashen_causeway");
      expect(restoredMid.expedition.ashenCauseway?.state).toEqual(midCh4.ashenCauseway?.state);
      expect(restoredMid.expedition.chapter4Muster).toEqual(midCh4.chapter4Muster);
      expect(exportExpeditionSave(restoredMid.expedition)).toBe(midJson);
    }

    // 4. Rejects premature/tampered chapter4 payloads safely
    const parsed = JSON.parse(midJson);
    expect(importExpeditionSave(JSON.stringify({ ...parsed, chapter4: { ...parsed.chapter4, seed: 999 } })).ok).toBe(false);
    expect(importExpeditionSave(JSON.stringify({ ...parsed, chapter4: { ...parsed.chapter4, scenarioId: "twin-fords" } })).ok).toBe(false);
    expect(importExpeditionSave(JSON.stringify({
      ...parsed,
      chapter3: { ...parsed.chapter3, routeId: null, campTiming: null, commands: [] },
    })).ok).toBe(false);
    expect(startChapter4Expedition(midCh4).ok).toBe(false);
  });

  it("derives 4-chapter service history, cosmetic Watch Citadel Honours (zero replacement inheritance, zero combat bonus), and Memorial", () => {
    // Find a seed with an Ashen Causeway victory and one with a defeat
    let victoryExp: ExpeditionChapter3Run | null = null;
    let defeatExp: ExpeditionChapter3Run | null = null;
    for (let seed = 1; seed <= 30 && (!victoryExp || !defeatExp); seed++) {
      const done = playChapter4(finishChapter3(seed));
      if (done.ashenCausewayOutcome?.winner === "attacker" && !victoryExp) victoryExp = done;
      if (done.ashenCausewayOutcome?.winner === "defender" && !defeatExp) defeatExp = done;
    }
    expect(victoryExp).not.toBeNull();
    expect(defeatExp).not.toBeNull();

    // Victory expedition: Watch Citadel Honours awarded strictly to surviving non-replacements
    const vicHistory = deriveCampaignServiceHistory(victoryExp!.baseCampaign, undefined, victoryExp);
    const vicMemorial = deriveCampaignMemorialAndHonours(victoryExp!.baseCampaign, vicHistory, undefined, undefined, victoryExp);
    const citadelAwards = vicMemorial.awards.filter((a) => a.honourId === "watch-citadel-victor");
    expect(citadelAwards.length).toBeGreaterThan(0);
    for (const award of citadelAwards) {
      expect(award.cosmeticOnly).toBe(true);
      expect(award.combatBonus).toBe(false);
      expect(award.regimentId.endsWith("-replacement")).toBe(false);
      const rec = vicHistory.recordsByRegiment[award.regimentId]!;
      const acBattle = rec.battles.find((b) => b.battle === "ashen_causeway");
      expect(acBattle?.completed).toBe(true);
      expect(acBattle?.survived).toBe(true);
    }

    // Any Chapter 4 replacement starts with zero inherited history from earlier chapters and zero honours
    const ch4Replacements = (victoryExp!.chapter4Muster ?? []).filter((e) => e.status === "replacement");
    for (const rep of ch4Replacements) {
      const rec = vicHistory.recordsByRegiment[rep.regimentId];
      expect(rec).toBeDefined();
      expect(rec?.isReplacement).toBe(true);
      const repCitadel = citadelAwards.find((a) => a.regimentId === rep.regimentId);
      expect(repCitadel).toBeUndefined();
    }

    // Completed 4-chapter export/import produces identical service history & memorial (zero duplicate deeds)
    const reimported = importExpeditionSave(exportExpeditionSave(victoryExp!));
    expect(reimported.ok).toBe(true);
    if (reimported.ok) {
      const reHistory = deriveCampaignServiceHistory(reimported.expedition.baseCampaign, undefined, reimported.expedition);
      expect(reHistory).toEqual(vicHistory);
      const reMemorial = deriveCampaignMemorialAndHonours(reimported.expedition.baseCampaign, reHistory, undefined, undefined, reimported.expedition);
      expect(reMemorial).toEqual(vicMemorial);
    }

    // Defeat expedition: zero Watch Citadel Honours awarded
    const defMemorial = deriveCampaignMemorialAndHonours(defeatExp!.baseCampaign, undefined, undefined, undefined, defeatExp);
    expect(defMemorial.awards.filter((a) => a.honourId === "watch-citadel-victor")).toHaveLength(0);
    // Memorial records companies fallen in Chapter 4
    expect(defMemorial.fallen.some((f) => f.battle === "ashen_causeway")).toBe(true);

    // Honoured active unit helper remains purely cosmetic (read-only set)
    const honouredUnits = honouredActiveUnitIds(victoryExp!.baseCampaign, vicMemorial, victoryExp!.chapter4Muster ?? undefined, victoryExp);
    expect(honouredUnits.size).toBeGreaterThan(0);
  });

  it("reaches all 3 Chapter 4 epilogue endings cleanly and rejects missing Chapter 4 outcomes", () => {
    const seen = new Set<CampaignArcEndingId>();
    for (const convoySaved of [true, false]) {
      const winRes = resolveCampaignArcEnding({
        redGorgeWon: true,
        twinFordsWon: true,
        convoySaved,
        familiesFate: convoySaved ? "escaped_with_convoy" : "lost_with_convoy",
        reachedChapter3: true,
        routeId: "highland_ridge",
        campTiming: "rest",
        stoneGateWave1Won: true,
        waveDecision: "stand",
        wave2Held: true,
        reachedChapter4: true,
        ashenCausewayWon: true,
        chapter4SupplyBonus: 1,
      });
      expect(winRes.ok).toBe(true);
      if (winRes.ok) {
        seen.add(winRes.result.ending.id);
        expect(winRes.result.ending.chapterEnded).toBe(4);
        expect(winRes.result.chronicleClauses.join(" ")).toContain("Watch Citadel");
        expect(winRes.result.chronicleClauses.join(" ")).toContain("+1 recovery Strength");
      }
    }

    const lossRes = resolveCampaignArcEnding({
      redGorgeWon: true,
      twinFordsWon: true,
      convoySaved: true,
      familiesFate: "escaped_with_convoy",
      reachedChapter3: true,
      routeId: "timber_hollow",
      campTiming: "march_early",
      stoneGateWave1Won: true,
      waveDecision: "withdraw",
      reachedChapter4: true,
      ashenCausewayWon: false,
      ashenCausewayDefeatReason: "commander_broken",
    });
    expect(lossRes.ok).toBe(true);
    if (lossRes.ok) {
      seen.add(lossRes.result.ending.id);
      expect(lossRes.result.ending.id).toBe("causeway_repulsed");
      expect(lossRes.result.chronicleClauses.join(" ")).toContain("commander_broken");
    }

    expect(seen.size).toBe(campaignArc.chapter4Endings.length);

    // Rejects missing ashenCausewayWon when reachedChapter4 is true
    const invalid = resolveCampaignArcEnding({
      redGorgeWon: true,
      twinFordsWon: true,
      convoySaved: true,
      familiesFate: "escaped_with_convoy",
      reachedChapter3: true,
      routeId: "highland_ridge",
      campTiming: "march_early",
      stoneGateWave1Won: true,
      waveDecision: "withdraw",
      reachedChapter4: true,
      ashenCausewayWon: null,
    });
    expect(invalid.ok).toBe(false);
  });
});
