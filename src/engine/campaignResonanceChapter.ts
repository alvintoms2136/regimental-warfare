import stoneGateResonanceFixture from "../../fixtures/stone-gate-resonance.v1.json" with { type: "json" };
import { loadResonanceVariant, withResonanceVariant } from "./resonance";
import { createGameState, stoneGate } from "./scenario";
import type { GameState, ResonanceVariant, Scenario } from "./types";

export interface ResonanceChapterLoreAudit {
  readonly provisional: boolean;
  readonly quartzCarryover: boolean;
  readonly approvedSources: readonly string[];
  readonly deferredLoreExcluded: readonly string[];
  readonly provisionalStoryNote: string;
}

export const RESONANCE_CHAPTER_LORE_AUDIT: ResonanceChapterLoreAudit = Object.freeze({
  provisional: stoneGateResonanceFixture.provisional,
  quartzCarryover: stoneGateResonanceFixture.quartzCarryover,
  approvedSources: Object.freeze([...stoneGateResonanceFixture.loreSources]),
  deferredLoreExcluded: Object.freeze([...stoneGateResonanceFixture.deferredLoreExcluded]),
  provisionalStoryNote: stoneGateResonanceFixture.provisionalStoryNote,
});

export const stoneGateResonanceVariant: ResonanceVariant = loadResonanceVariant(stoneGateResonanceFixture);
export const stoneGateResonance: Scenario = withResonanceVariant(stoneGate, stoneGateResonanceVariant);

// Applies the existing starter Resonance overlay cleanly onto any base or carryover-derived
// Stone Gate scenario, separate from Wave 2 tuning, resetting Quartz strictly per battle.
export function applyResonanceToStoneGate(
  scenario: Scenario,
  variant: ResonanceVariant = stoneGateResonanceVariant,
): { readonly ok: true; readonly scenario: Scenario } | { readonly ok: false; readonly error: string } {
  if (scenario.resonance) {
    return { ok: false, error: "Scenario already carries a Resonance variant overlay" };
  }
  try {
    return { ok: true, scenario: withResonanceVariant(scenario, variant) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Failed to apply Resonance overlay" };
  }
}

// Always starts a fresh per-battle Resonance state (2 Quartz per side, neutral casting Readiness,
// null Wards) regardless of how a prior Resonance battle ended.
export function startResonanceChapterBattle(
  scenario: Scenario,
  seed: number,
  _priorBattleState?: GameState | null,
): { readonly ok: true; readonly state: GameState } | { readonly ok: false; readonly error: string } {
  if (!scenario.resonance) {
    return { ok: false, error: "Scenario does not have a Resonance variant attached" };
  }
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffff_ffff) {
    return { ok: false, error: "Battle seed must be an unsigned 32-bit integer" };
  }
  return { ok: true, state: createGameState(scenario, seed) };
}
