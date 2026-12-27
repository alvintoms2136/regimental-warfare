import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import rawRedGorge from "../../fixtures/red-gorge.v1.json" with { type: "json" };
import rawResonanceV2 from "../../fixtures/resonance-v2.v1.json" with { type: "json" };
import {
  buildMatchupMatrix,
  buildResonanceCodexSummary,
  buildRoleTable,
  buildTerrainTable,
  computeCodexPreview,
} from "../../src/engine/codex";
import { createGameState, redGorge, twinFords } from "../../src/engine/scenario";
import { resonanceCodexV2, resonanceStarter, twinFordsResonanceV2 } from "../../src/engine/resonance";

describe("CARD-53 pure data-driven Tactical Codex & mitigation calculator", () => {
  it("keeps src/engine/codex.ts 100% pure TypeScript with zero React, DOM, storage, UI, or AI imports", () => {
    const src = readFileSync(path.resolve("src/engine/codex.ts"), "utf8");
    expect(src).not.toMatch(/\bfrom\s+["']react["']|\blocalStorage\b|\bwindow\b|\bdocument\b|\.\.\/ui\/|\.\.\/ai\//);
  });

  it("matches every role, matchup, terrain, and Resonance fixture value verbatim", () => {
    const roles = buildRoleTable(redGorge);
    expect(roles).toHaveLength(3);
    for (const row of roles) {
      const fixtureRole = rawRedGorge.roles[row.id];
      expect(row.label).toBe(fixtureRole.label);
      expect(row.move).toBe(fixtureRole.move);
      expect(row.minRange).toBe(fixtureRole.minRange);
      expect(row.maxRange).toBe(fixtureRole.maxRange);
      expect(row.armor).toBe(fixtureRole.armor);
      expect(row.armorMitigationPct).toBe(fixtureRole.armor * rawRedGorge.rules.combat.armorMitigationPct);
      expect(row.canCapture).toBe(fixtureRole.canCapture);
      expect(row.canRetaliate).toBe(fixtureRole.canRetaliate);
      expect(row.isIndirect).toBe(fixtureRole.isIndirect);
    }

    const matrix = buildMatchupMatrix(redGorge);
    expect(matrix).toHaveLength(3);
    const flat = matrix.flat();
    expect(flat.find((c) => c.attacker === "heavy" && c.defender === "infantry")?.multiplier).toBe(1.5);
    expect(flat.find((c) => c.attacker === "battery" && c.defender === "heavy")?.multiplier).toBe(1.5);
    expect(flat.find((c) => c.attacker === "infantry" && c.defender === "heavy")?.multiplier).toBe(0.5);
    expect(flat.find((c) => c.attacker === "infantry" && c.defender === "infantry")?.multiplier).toBe(1);

    const terrains = buildTerrainTable(twinFords);
    expect(terrains.find((t) => t.id === "tower")?.label).toBe("East Fort");
    expect(terrains.find((t) => t.id === "woods")).toMatchObject({
      defenseStars: 2,
      defenseMitigationPct: 30,
      moveCost: { infantry: 2, heavy: 3, battery: 2 },
    });
    expect(terrains.find((t) => t.id === "ridge")?.moveCost.heavy).toBeNull();
    expect(terrains.find((t) => t.id === "river")?.moveCost).toEqual({
      infantry: null,
      heavy: null,
      battery: null,
    });

    const summary = buildResonanceCodexSummary();
    expect(summary.starterStartingQuartz).toBe(resonanceStarter.rules.startingQuartz.attacker);
    expect(summary.scatterLossThreshold).toBe(resonanceStarter.rules.scatterLossThreshold);
    expect(summary.bridgeMemory.wardStars).toBe(resonanceCodexV2.rules.bridgeMemory!.wardStars);
    expect(summary.paladinConductor.meterMax).toBe(resonanceCodexV2.rules.paladinConductor!.meterMax);
    expect(summary.paladinConductor.healAmount).toBe(resonanceCodexV2.rules.paladinConductor!.healAmount);
  });

  it("matches Red Gorge exact forecast oracles and all 4 Codex v2 Paladin stacking precedence oracles verbatim", () => {
    // Red Gorge exactForecasts oracle: half_strength_infantry_vs_tower
    const towerOracle = rawRedGorge.referenceOracles.exactForecasts[0]!;
    const towerResult = computeCodexPreview(redGorge, {
      attackerRole: "infantry",
      attackerStrength: towerOracle.attackerStrength,
      bannerAura: towerOracle.bonusHits > 0,
      defenderRole: "infantry",
      defenderStrength: towerOracle.defenderStrength,
      defenderTerrain: towerOracle.defenderTerrain,
      wardStars: 0,
      conductorAuraStars: 0,
      defenderIsPaladinHost: false,
      ignoredStars: 0,
      resonanceMode: false,
    });
    expect(towerResult.forecast.expectedLoss).toBeCloseTo(towerOracle.expectedEv, 10);
    expect(towerResult.forecast.minLoss).toBe(towerOracle.expectedMin);
    expect(towerResult.forecast.maxLoss).toBe(towerOracle.expectedMax);
    expect(towerResult.forecast.chanceToDamage).toBeCloseTo(towerOracle.expectedChanceToDamage, 10);
    expect(towerResult.forecast.killChance).toBeCloseTo(towerOracle.expectedKillChance, 10);

    // Banner Aura adds +1 hit cleanly without mutating any game state
    const liveState = createGameState(redGorge, 1337);
    const rngBefore = liveState.rngState;
    const withoutAura = computeCodexPreview(redGorge, {
      attackerRole: "heavy",
      attackerStrength: 10,
      bannerAura: false,
      defenderRole: "infantry",
      defenderStrength: 8,
      defenderTerrain: "woods",
      wardStars: 0,
      conductorAuraStars: 0,
      defenderIsPaladinHost: false,
      ignoredStars: 0,
      resonanceMode: false,
    });
    const withAura = computeCodexPreview(redGorge, {
      attackerRole: "heavy",
      attackerStrength: 10,
      bannerAura: true,
      defenderRole: "infantry",
      defenderStrength: 8,
      defenderTerrain: "woods",
      wardStars: 0,
      conductorAuraStars: 0,
      defenderIsPaladinHost: false,
      ignoredStars: 0,
      resonanceMode: false,
    });
    expect(withAura.forecast.bonusHits).toBe(1);
    expect(withAura.forecast.expectedLoss).toBeGreaterThan(withoutAura.forecast.expectedLoss);
    expect(liveState.rngState).toBe(rngBefore);

    // All 4 Codex v2 Paladin stacking precedence oracles
    for (const oracle of rawResonanceV2.referenceOracles.paladinStackingPrecedence) {
      const calc = computeCodexPreview(twinFordsResonanceV2, {
        attackerRole: "battery",
        attackerStrength: 10,
        bannerAura: false,
        defenderRole: oracle.isConductorHost ? "heavy" : "infantry",
        defenderStrength: 10,
        defenderTerrain: oracle.terrain,
        wardStars: oracle.shelterStars,
        conductorAuraStars: oracle.conductorAuraStars,
        defenderIsPaladinHost: oracle.isConductorHost,
        ignoredStars: oracle.ignoredStars,
        resonanceMode: true,
      });
      expect(calc.effectiveStars, oracle.name).toBe(oracle.expectedEffectiveStars);
      expect(calc.mitigationPct, oracle.name).toBe(oracle.expectedMitigationPct);
    }
  });
});
