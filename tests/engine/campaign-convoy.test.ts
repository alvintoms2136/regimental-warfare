import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { chooseNextCommand } from "../../src/ai/policy";
import { musterForTwinFords } from "../../src/engine/campaign";
import {
  CROSSING_FLANK_OPTIONS,
  ESCORT_SLOT_OPTIONS,
  OPENING_CART_OPTIONS,
  previewEscortChoice,
  previewFlankDeployment,
  resolveCampaignEnding,
} from "../../src/engine/campaignConvoy";
import type {
  CrossingFlankOption,
  EscortSlotOption,
  OpeningCartOption,
} from "../../src/engine/campaignConvoy";
import {
  applyCampaignCommand,
  confirmCampaignChoice,
  createCampaignRun,
  exportCampaignSave,
  importCampaignSave,
} from "../../src/engine/campaignLog";
import type { CampaignRun } from "../../src/engine/campaignLog";
import { createGameState, redGorge, twinFords } from "../../src/engine/scenario";
import type { GameState } from "../../src/engine/types";

function terminalRedGorge(g1: number, g2: number, wb: number): GameState {
  const opening = createGameState(redGorge, 1337);
  const strengths: Record<string, number> = { G1: g1, G2: g2, WB: wb };
  const units = opening.units
    .map((unit) => ({ ...unit, acted: true, strength: strengths[unit.id] ?? unit.strength }))
    .filter((unit) => unit.strength > 0);
  return {
    ...opening,
    units,
    round: redGorge.rules.maxRounds,
    activeSide: "defender",
    outcome: g1 || g2 || wb
      ? { winner: "defender", reason: "hold_signal" }
      : { winner: "attacker", reason: "defenders_routed" },
  };
}

function playBattleWithAi(run: CampaignRun): CampaignRun {
  let current = run;
  const startStage = run.stage;
  for (let i = 0; i < 160 && current.stage === startStage; i++) {
    const battle = startStage === "red_gorge" ? current.redGorge : current.twinFords!;
    const policy = battle.state.activeSide === "defender" ? "defender_standard" : "attacker_standard";
    const order = chooseNextCommand(battle.state, policy, battle.scenario)!;
    const next = applyCampaignCommand(current, order);
    if (!next.ok) throw new Error(next.error);
    current = next.run;
  }
  if (current.stage === startStage) throw new Error(`Battle stuck in ${startStage}`);
  return current;
}

describe("CARD-24 convoy decisions, supplies, deployment and independent endings", () => {
  test("campaignConvoy stays pure under src/engine/ with zero browser, React or AI imports", () => {
    const source = readFileSync("src/engine/campaignConvoy.ts", "utf8");
    expect(source).not.toMatch(/react|localStorage|window|document|\.\.\/ai\/|\.\.\/ui\//);
  });

  test("enumerates all eight choice combinations on worked example (survivor West 9, replacement East 8)", () => {
    const mustered = musterForTwinFords(terminalRedGorge(9, 0, 4));
    if (!mustered.ok) throw new Error(mustered.error);
    const before = structuredClone(mustered.roster);

    const combinations: Array<{
      cart: OpeningCartOption;
      escort: EscortSlotOption;
      flank: CrossingFlankOption;
    }> = [];

    for (const cart of OPENING_CART_OPTIONS) {
      for (const escort of ESCORT_SLOT_OPTIONS) {
        const escortPrev = previewEscortChoice(mustered.roster, cart, escort);
        if (!escortPrev.ok) throw new Error(escortPrev.error);
        const p = escortPrev.preview;

        if (escort === "west-guard") {
          expect(p.escortRegimentId).toBe("west-guard");
          expect(p.isReplacement).toBe(false);
          expect(p.baseStrength).toBe(9);
          // Retained cart caps at maxStrength 10 (+1 on 9)
          expect(p.cartBonus).toBe(cart === "keep_cart" ? 1 : 0);
          expect(p.finalStrength).toBe(cart === "keep_cart" ? 10 : 9);
        } else {
          expect(p.escortRegimentId).toBe("east-guard-replacement");
          expect(p.isReplacement).toBe(true);
          expect(p.lostRegimentId).toBe("east-guard");
          expect(p.baseStrength).toBe(8);
          // Retained cart restores full +2 (8 -> 10) on replacement escort
          expect(p.cartBonus).toBe(cart === "keep_cart" ? 2 : 0);
          expect(p.finalStrength).toBe(cart === "keep_cart" ? 10 : 8);
        }
        expect(p.cartFate).toBe(cart === "keep_cart" ? "spent_on_escort" : "sent_for_families");

        for (const flank of CROSSING_FLANK_OPTIONS) {
          combinations.push({ cart, escort, flank });
          const deployed = previewFlankDeployment(mustered.roster, cart, escort, flank);
          if (!deployed.ok) throw new Error(deployed.error);
          const d = deployed.deployment;

          const expectedEscortUnit = flank === "north" ? "N1" : "S1";
          const expectedEscortHex = flank === "north" ? "C3" : "C7";
          const expectedCrossing = flank === "north" ? "F3" : "F7";
          const expectedOtherUnit = flank === "north" ? "S1" : "N1";
          const expectedOtherHex = flank === "north" ? "C7" : "C3";

          expect(d.escortUnitId).toBe(expectedEscortUnit);
          expect(d.escortDeployHex).toBe(expectedEscortHex);
          expect(d.escortCrossingHex).toBe(expectedCrossing);
          expect(d.otherGuardUnitId).toBe(expectedOtherUnit);
          expect(d.otherGuardDeployHex).toBe(expectedOtherHex);
          expect(d.escortStartStrength).toBe(p.finalStrength);
          expect(d.otherGuardStartStrength).toBe(escort === "west-guard" ? 8 : 9);

          // Derived Twin Fords scenario places exact strengths into N1 and S1 without mutating twinFords
          const n1 = d.scenario.startingUnits.find((u) => u.id === "N1")!;
          const s1 = d.scenario.startingUnits.find((u) => u.id === "S1")!;
          const wb = d.scenario.startingUnits.find((u) => u.id === "WB")!;
          expect(n1.strength).toBe(flank === "north" ? d.escortStartStrength : d.otherGuardStartStrength);
          expect(s1.strength).toBe(flank === "south" ? d.escortStartStrength : d.otherGuardStartStrength);
          expect(wb.strength).toBe(9);
          expect(d.companies.filter((c) => c.isEscort)).toHaveLength(1);
        }
      }
    }

    expect(combinations).toHaveLength(8);
    expect(mustered.roster).toEqual(before);
  });

  test("preserves provisions when a kept supply cart targets an already full-strength escort", () => {
    const fullMuster = musterForTwinFords(terminalRedGorge(10, 10, 10));
    if (!fullMuster.ok) throw new Error(fullMuster.error);

    for (const escort of ESCORT_SLOT_OPTIONS) {
      const preview = previewEscortChoice(fullMuster.roster, "keep_cart", escort);
      if (!preview.ok) throw new Error(preview.error);
      expect(preview.preview.baseStrength).toBe(10);
      expect(preview.preview.cartBonus).toBe(0);
      expect(preview.preview.finalStrength).toBe(10);
      expect(preview.preview.cartFate).toBe("provisions_preserved");
    }

    // Routed run: both guards are replacements at 8 -> cart heals full +2 to 10
    const routedMuster = musterForTwinFords(terminalRedGorge(0, 0, 0));
    if (!routedMuster.ok) throw new Error(routedMuster.error);
    for (const escort of ESCORT_SLOT_OPTIONS) {
      const preview = previewEscortChoice(routedMuster.roster, "keep_cart", escort);
      if (!preview.ok) throw new Error(preview.error);
      expect(preview.preview.isReplacement).toBe(true);
      expect(preview.preview.baseStrength).toBe(8);
      expect(preview.preview.cartBonus).toBe(2);
      expect(preview.preview.finalStrength).toBe(10);
      expect(preview.preview.cartFate).toBe("spent_on_escort");
    }
  });

  test("resolves fort control and convoy escape independently across all four ending quadrants and family fates", () => {
    const mustered = musterForTwinFords(terminalRedGorge(9, 0, 4));
    if (!mustered.ok) throw new Error(mustered.error);
    const rgOutcome = { winner: "defender", reason: "hold_signal" } as const;

    const deployedRescue = previewFlankDeployment(mustered.roster, "rescue_families", "west-guard", "north");
    if (!deployedRescue.ok) throw new Error(deployedRescue.error);
    const baseTf = createGameState(deployedRescue.deployment.scenario, 1337);

    // 1. Fort taken + Escort survived -> fort_taken_convoy_saved + escaped_with_convoy
    const fortWonEscortAlive = resolveCampaignEnding(
      rgOutcome,
      { ...baseTf, outcome: { winner: "attacker", reason: "tower_captured" } },
      deployedRescue.deployment,
    );
    if (!fortWonEscortAlive.ok) throw new Error(fortWonEscortAlive.error);
    expect(fortWonEscortAlive.ending).toMatchObject({
      endingId: "fort_taken_convoy_saved",
      fortTaken: true,
      escortSurvived: true,
      convoyEscaped: true,
      familiesFate: "escaped_with_convoy",
      cartFate: "sent_for_families",
    });

    // 2. Fort taken + Escort destroyed -> fort_taken_convoy_lost + lost_with_convoy
    const fortWonEscortDead = resolveCampaignEnding(
      rgOutcome,
      {
        ...baseTf,
        units: baseTf.units.filter((u) => u.id !== "N1"),
        outcome: { winner: "attacker", reason: "tower_captured" },
      },
      deployedRescue.deployment,
    );
    if (!fortWonEscortDead.ok) throw new Error(fortWonEscortDead.error);
    expect(fortWonEscortDead.ending).toMatchObject({
      endingId: "fort_taken_convoy_lost",
      fortTaken: true,
      escortRemainingStrength: 0,
      escortSurvived: false,
      convoyEscaped: false,
      familiesFate: "lost_with_convoy",
    });

    // 3. Fort lost + Escort survived -> fort_lost_convoy_saved + escaped_with_convoy
    const fortLostEscortAlive = resolveCampaignEnding(
      rgOutcome,
      { ...baseTf, outcome: { winner: "defender", reason: "hold_signal" } },
      deployedRescue.deployment,
    );
    if (!fortLostEscortAlive.ok) throw new Error(fortLostEscortAlive.error);
    expect(fortLostEscortAlive.ending).toMatchObject({
      endingId: "fort_lost_convoy_saved",
      fortTaken: false,
      escortSurvived: true,
      convoyEscaped: true,
      familiesFate: "escaped_with_convoy",
    });

    // 4. Fort lost + Escort destroyed (with keep_cart) -> fort_lost_convoy_lost + left_behind
    const deployedCart = previewFlankDeployment(mustered.roster, "keep_cart", "east-guard", "south");
    if (!deployedCart.ok) throw new Error(deployedCart.error);
    const cartTf = createGameState(deployedCart.deployment.scenario, 1337);
    const fortLostEscortDead = resolveCampaignEnding(
      rgOutcome,
      {
        ...cartTf,
        units: cartTf.units.filter((u) => u.id !== "S1"),
        outcome: { winner: "defender", reason: "commander_broken" },
      },
      deployedCart.deployment,
    );
    if (!fortLostEscortDead.ok) throw new Error(fortLostEscortDead.error);
    expect(fortLostEscortDead.ending).toMatchObject({
      endingId: "fort_lost_convoy_lost",
      fortTaken: false,
      escortUnitId: "S1",
      escortRegimentId: "east-guard-replacement",
      escortWasReplacement: true,
      escortSurvived: false,
      convoyEscaped: false,
      familiesFate: "left_behind",
      cartFate: "spent_on_escort",
      cartBonusApplied: 2,
    });
  });

  test("prevents double spending, duplicate confirmations and out-of-order decisions, and replays all 8 paths", () => {
    for (const cart of OPENING_CART_OPTIONS) {
      for (const escort of ESCORT_SLOT_OPTIONS) {
        for (const flank of CROSSING_FLANK_OPTIONS) {
          const initial = createCampaignRun(1337);
          expect(initial.stage).toBe("opening");
          // Cannot issue battle orders or later choices before Decision 1
          expect(applyCampaignCommand(initial, { type: "end_turn" }).ok).toBe(false);
          expect(confirmCampaignChoice(initial, { step: "muster_escort", option: escort }).ok).toBe(false);
          expect(confirmCampaignChoice(initial, { step: "crossing_flank", option: flank }).ok).toBe(false);

          const step1 = confirmCampaignChoice(initial, { step: "opening_cart", option: cart });
          if (!step1.ok) throw new Error(step1.error);
          expect(step1.run.stage).toBe("red_gorge");
          expect(step1.run.redGorge.state.rngState).toBe(1337);
          // Duplicate opening_cart rejected without mutation
          expect(confirmCampaignChoice(step1.run, { step: "opening_cart", option: "keep_cart" }).ok).toBe(false);

          const afterRg = playBattleWithAi(step1.run);
          expect(afterRg.stage).toBe("muster");
          // Cannot jump straight to crossing_flank or issue Twin Fords orders before muster_escort
          expect(confirmCampaignChoice(afterRg, { step: "crossing_flank", option: flank }).ok).toBe(false);
          expect(applyCampaignCommand(afterRg, { type: "end_turn" }).ok).toBe(false);

          const step2 = confirmCampaignChoice(afterRg, { step: "muster_escort", option: escort });
          if (!step2.ok) throw new Error(step2.error);
          expect(step2.run.stage).toBe("deployment");
          // Prevent double spending: confirming muster_escort a second time is rejected
          expect(confirmCampaignChoice(step2.run, { step: "muster_escort", option: escort }).ok).toBe(false);
          expect(confirmCampaignChoice(step2.run, { step: "muster_escort", option: escort === "west-guard" ? "east-guard" : "west-guard" }).ok).toBe(false);
          // Round-trip at deployment boundary
          const depReload = importCampaignSave(exportCampaignSave(step2.run));
          if (!depReload.ok) throw new Error(depReload.error);
          expect(depReload.run).toEqual(step2.run);

          const step3 = confirmCampaignChoice(step2.run, { step: "crossing_flank", option: flank });
          if (!step3.ok) throw new Error(step3.error);
          expect(step3.run.stage).toBe("twin_fords");
          expect(step3.run.twinFords!.state.rngState).toBe(1337);
          expect(confirmCampaignChoice(step3.run, { step: "crossing_flank", option: flank }).ok).toBe(false);

          const finished = playBattleWithAi(step3.run);
          expect(finished.stage).toBe("complete");
          expect(finished.ending).not.toBeNull();
          expect(finished.ending!.openingCart).toBe(cart);
          expect(finished.ending!.escortSlot).toBe(escort);
          expect(finished.ending!.escortFlank).toBe(flank);
          expect(finished.ending!.convoyEscaped).toBe(finished.ending!.escortSurvived);

          // Complete replay round-trip reproduces identical state, deployment, and ending
          const exported = exportCampaignSave(finished);
          const restored = importCampaignSave(exported);
          if (!restored.ok) throw new Error(restored.error);
          expect(restored.run).toEqual(finished);
        }
      }
    }

    // Confirm shared twinFords fixture was never mutated
    expect(twinFords.startingUnits.filter((u) => u.side === "attacker").every((u) => u.strength === 10)).toBe(true);
  });
});
