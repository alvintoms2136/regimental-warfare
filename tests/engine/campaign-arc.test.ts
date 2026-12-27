import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  campaignArc,
  resolveCampaignArcEnding,
  validateCampaignArc,
  type CampaignArcEndingId,
  type CampaignArcStateInput,
} from "../../src/engine/campaignArc";
import type { FamiliesFate } from "../../src/engine/campaignConvoy";
import type { CampTimingOption, ExpeditionRouteId } from "../../src/engine/campaignRoutes";

describe("CARD-37 chapter arc, endings, route/defeat tracing, and lore audit", () => {
  it("stays pure under src/engine/ and keeps all provisional lore explicitly flagged against approved sources", () => {
    const source = readFileSync("src/engine/campaignArc.ts", "utf8");
    expect(source).not.toMatch(/react|localStorage|window|document|\.\.\/ai\/|\.\.\/ui\//);

    expect(validateCampaignArc()).toEqual({ ok: true });
    expect(campaignArc.provisional).toBe(true);
    expect(campaignArc.narrativeReviewRequired).toBe(true);
    expect(campaignArc.approvedSources).toContain("DESIGN.md");
    expect(campaignArc.approvedSources).toContain("DESIGN-RESONANCE.md");
    expect(campaignArc.deferredCanonExcluded).toEqual([
      "bridge_memory",
      "paladin_conductor",
      "edens_daughter_encounter",
    ]);

    const approvedTerms = campaignArc.loreLedger.filter((e) => e.status === "approved_source");
    const provisionalTerms = campaignArc.loreLedger.filter((e) => e.status === "provisional_pending_review");
    expect(approvedTerms.length).toBeGreaterThanOrEqual(5);
    expect(provisionalTerms.length).toBeGreaterThanOrEqual(5);

    // Ensure no deferred Resonance expansion leaked into ending titles/summaries
    const allText = campaignArc.endings.map((e) => `${e.title} ${e.summary}`).join(" ").toLowerCase();
    expect(allText).not.toMatch(/bridge memory|paladin conductor|eden's daughter/);
  });

  it("exhaustively maps every supported route, timing, specialist, wave, resonance and defeat path to a reachable ending", () => {
    const hitEndings = new Set<CampaignArcEndingId>();
    const routes: ExpeditionRouteId[] = ["highland_ridge", "timber_hollow"];
    const timings: CampTimingOption[] = ["rest", "march_early"];
    const familiesOptions: FamiliesFate[] = ["escaped_with_convoy", "left_behind", "lost_with_convoy"];
    let totalValidPaths = 0;

    // 1. Chapter 2 early retreat paths (Twin Fords defeat -> ending)
    for (const redGorgeWon of [true, false]) {
      for (const convoySaved of [true, false]) {
        const familiesFate: FamiliesFate = convoySaved ? "escaped_with_convoy" : "lost_with_convoy";
        const resolved = resolveCampaignArcEnding({
          redGorgeWon,
          twinFordsWon: false,
          convoySaved,
          familiesFate,
          reachedChapter3: false,
        });
        expect(resolved.ok).toBe(true);
        if (resolved.ok) {
          totalValidPaths++;
          hitEndings.add(resolved.result.ending.id);
          expect(resolved.result.ending.chapterEnded).toBe(2);
          expect(resolved.result.provisionalFlag).toBe(true);
        }
      }
    }

    // 2. All Chapter 3 paths (both routes x both timings x specialist x resonance x defeat/withdraw/stand-held/stand-overrun)
    for (const redGorgeWon of [true, false]) {
      for (const twinFordsWon of [true, false]) {
        for (const familiesFate of familiesOptions) {
          const convoySaved = familiesFate !== "lost_with_convoy";
          const specialistOptions = familiesFate === "escaped_with_convoy" ? [false, true] : [false];
          for (const routeId of routes) {
            for (const campTiming of timings) {
              for (const specialistActive of specialistOptions) {
                for (const resonanceEnabled of [false, true]) {
                  // 2a. Chapter 3 Wave 1 defeat (each supported defeat reason)
                  for (const reason of ["hold_signal", "commander_broken", "attackers_routed"] as const) {
                    const res = resolveCampaignArcEnding({
                      redGorgeWon,
                      twinFordsWon,
                      convoySaved,
                      familiesFate,
                      reachedChapter3: true,
                      routeId,
                      campTiming,
                      specialistActive,
                      resonanceEnabled,
                      stoneGateWave1Won: false,
                      stoneGateDefeatReason: reason,
                    });
                    expect(res.ok).toBe(true);
                    if (res.ok) {
                      totalValidPaths++;
                      hitEndings.add(res.result.ending.id);
                      expect(res.result.ending.id).toBe("gate_assault_repulsed");
                      expect(res.result.chronicleClauses.join(" ")).toContain(reason);
                    }
                  }

                  // 2b. Chapter 3 Wave 1 victory -> safe withdraw
                  const withdrawRes = resolveCampaignArcEnding({
                    redGorgeWon,
                    twinFordsWon,
                    convoySaved,
                    familiesFate,
                    reachedChapter3: true,
                    routeId,
                    campTiming,
                    specialistActive,
                    resonanceEnabled,
                    stoneGateWave1Won: true,
                    waveDecision: "withdraw",
                  });
                  expect(withdrawRes.ok).toBe(true);
                  if (withdrawRes.ok) {
                    totalValidPaths++;
                    hitEndings.add(withdrawRes.result.ending.id);
                    expect(withdrawRes.result.ending.id).toBe(
                      convoySaved ? "gate_secured_withdrawn_convoy_saved" : "gate_secured_withdrawn_convoy_lost",
                    );
                  }

                  // 2c. Chapter 3 Wave 1 victory -> stand (held vs overrun, with/without reserve relief)
                  for (const wave2Held of [true, false]) {
                    for (const reserveRelieved of [false, true]) {
                      const standRes = resolveCampaignArcEnding({
                        redGorgeWon,
                        twinFordsWon,
                        convoySaved,
                        familiesFate,
                        reachedChapter3: true,
                        routeId,
                        campTiming,
                        specialistActive,
                        resonanceEnabled,
                        stoneGateWave1Won: true,
                        waveDecision: "stand",
                        wave2Held,
                        reserveRelieved,
                      });
                      expect(standRes.ok).toBe(true);
                      if (standRes.ok) {
                        totalValidPaths++;
                        hitEndings.add(standRes.result.ending.id);
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }

    // Every single one of the 8 defined endings MUST be reachable (zero dead endings!)
    expect(hitEndings.size).toBe(campaignArc.endings.length);
    expect(totalValidPaths).toBeGreaterThan(500);
  });

  it("rejects incomplete or contradictory campaign states cleanly without guessing", () => {
    const incompleteChapter3: CampaignArcStateInput = {
      redGorgeWon: true,
      twinFordsWon: true,
      convoySaved: true,
      familiesFate: "escaped_with_convoy",
      reachedChapter3: true,
      routeId: null,
      campTiming: "rest",
      stoneGateWave1Won: true,
      waveDecision: "withdraw",
    };
    expect(resolveCampaignArcEnding(incompleteChapter3).ok).toBe(false);

    const missingWaveDecision: CampaignArcStateInput = {
      redGorgeWon: true,
      twinFordsWon: true,
      convoySaved: true,
      familiesFate: "escaped_with_convoy",
      reachedChapter3: true,
      routeId: "highland_ridge",
      campTiming: "march_early",
      stoneGateWave1Won: true,
      waveDecision: null,
    };
    expect(resolveCampaignArcEnding(missingWaveDecision).ok).toBe(false);

    const missingWave2Result: CampaignArcStateInput = {
      redGorgeWon: true,
      twinFordsWon: true,
      convoySaved: true,
      familiesFate: "escaped_with_convoy",
      reachedChapter3: true,
      routeId: "timber_hollow",
      campTiming: "rest",
      stoneGateWave1Won: true,
      waveDecision: "stand",
      wave2Held: null,
    };
    expect(resolveCampaignArcEnding(missingWave2Result).ok).toBe(false);
  });
});
