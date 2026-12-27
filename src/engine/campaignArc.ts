import arcFixture from "../../fixtures/campaign-arc.v1.json" with { type: "json" };
import type { FamiliesFate } from "./campaignConvoy";
import type { CampTimingOption, ExpeditionRouteId } from "./campaignRoutes";
import type { WaveDecision } from "./campaignWaves";
import type { VictoryReason } from "./types";

export type CampaignArcEndingId =
  | "gate_bastion_held_convoy_saved"
  | "gate_bastion_held_convoy_lost"
  | "gate_secured_withdrawn_convoy_saved"
  | "gate_secured_withdrawn_convoy_lost"
  | "gate_taken_wave2_overrun"
  | "gate_assault_repulsed"
  | "fords_retreat_convoy_saved"
  | "fords_retreat_convoy_lost"
  | "citadel_taken_convoy_saved"
  | "citadel_taken_convoy_lost"
  | "causeway_repulsed";

export type ArcEndingTone = "triumph" | "victory" | "mixed" | "costly_defeat" | "defeat";
export type LoreStatus = "approved_source" | "provisional_pending_review";

export interface ArcEndingSpec {
  readonly id: CampaignArcEndingId;
  readonly title: string;
  readonly tone: ArcEndingTone;
  readonly chapterEnded: 2 | 3 | 4;
  readonly provisional: boolean;
  readonly summary: string;
}

export interface LoreLedgerEntry {
  readonly term: string;
  readonly category: string;
  readonly status: LoreStatus;
  readonly source: string;
}

export interface CampaignArcManifest {
  readonly schemaVersion: string;
  readonly arcVersion: string;
  readonly arcId: string;
  readonly title: string;
  readonly provisional: boolean;
  readonly narrativeReviewRequired: boolean;
  readonly approvedSources: readonly string[];
  readonly deferredCanonExcluded: readonly string[];
  readonly endings: readonly ArcEndingSpec[];
  readonly chapter4Endings: readonly ArcEndingSpec[];
  readonly loreLedger: readonly LoreLedgerEntry[];
}

export interface CampaignArcStateInput {
  readonly redGorgeWon: boolean;
  readonly twinFordsWon: boolean;
  readonly convoySaved: boolean;
  readonly familiesFate: FamiliesFate;
  readonly reachedChapter3: boolean;
  readonly routeId?: ExpeditionRouteId | null;
  readonly campTiming?: CampTimingOption | null;
  readonly specialistActive?: boolean;
  readonly resonanceEnabled?: boolean;
  readonly stoneGateWave1Won?: boolean | null;
  readonly stoneGateDefeatReason?: VictoryReason | null;
  readonly waveDecision?: WaveDecision | null;
  readonly wave2Held?: boolean | null;
  readonly reserveRelieved?: boolean;
  readonly reachedChapter4?: boolean;
  readonly ashenCausewayWon?: boolean | null;
  readonly ashenCausewayDefeatReason?: VictoryReason | null;
  readonly chapter4SupplyBonus?: number;
}

export interface ResolvedArcEnding {
  readonly ending: ArcEndingSpec;
  readonly chronicleClauses: readonly string[];
  readonly provisionalFlag: boolean;
}

export const campaignArc: CampaignArcManifest = Object.freeze({
  ...arcFixture,
  approvedSources: Object.freeze([...arcFixture.approvedSources]),
  deferredCanonExcluded: Object.freeze([...arcFixture.deferredCanonExcluded]),
  endings: Object.freeze(
    arcFixture.endings.map((e) =>
      Object.freeze({
        ...e,
        id: e.id as CampaignArcEndingId,
        tone: e.tone as ArcEndingTone,
        chapterEnded: e.chapterEnded as 2 | 3 | 4,
      }),
    ),
  ),
  chapter4Endings: Object.freeze(
    (arcFixture.chapter4Endings ?? []).map((e) =>
      Object.freeze({
        ...e,
        id: e.id as CampaignArcEndingId,
        tone: e.tone as ArcEndingTone,
        chapterEnded: e.chapterEnded as 2 | 3 | 4,
      }),
    ),
  ),
  loreLedger: Object.freeze(
    arcFixture.loreLedger.map((entry) =>
      Object.freeze({
        ...entry,
        status: entry.status as LoreStatus,
      }),
    ),
  ),
});

export function validateCampaignArc(
  manifest: CampaignArcManifest = campaignArc,
): { readonly ok: true } | { readonly ok: false; readonly error: string } {
  if (manifest.schemaVersion !== "1.0.0" || manifest.arcVersion !== "1.0.0") {
    return { ok: false, error: "Unsupported campaign arc schema or version" };
  }
  if (!manifest.provisional || !manifest.narrativeReviewRequired) {
    return { ok: false, error: "Campaign arc must stay flagged provisional pending narrative review" };
  }
  const seen = new Set<string>();
  for (const ending of [...manifest.endings, ...manifest.chapter4Endings]) {
    if (seen.has(ending.id)) return { ok: false, error: `Duplicate ending id ${ending.id}` };
    if (!ending.title.trim() || !ending.summary.trim()) {
      return { ok: false, error: `Ending ${ending.id} requires title and summary` };
    }
    seen.add(ending.id);
  }
  const requiredIds: CampaignArcEndingId[] = [
    "gate_bastion_held_convoy_saved",
    "gate_bastion_held_convoy_lost",
    "gate_secured_withdrawn_convoy_saved",
    "gate_secured_withdrawn_convoy_lost",
    "gate_taken_wave2_overrun",
    "gate_assault_repulsed",
    "fords_retreat_convoy_saved",
    "fords_retreat_convoy_lost",
    "citadel_taken_convoy_saved",
    "citadel_taken_convoy_lost",
    "causeway_repulsed",
  ];
  for (const id of requiredIds) {
    if (!seen.has(id)) return { ok: false, error: `Missing required arc ending ${id}` };
  }
  if (manifest.loreLedger.length === 0) {
    return { ok: false, error: "Lore ledger cannot be empty" };
  }
  return { ok: true };
}

function findEnding(manifest: CampaignArcManifest, id: CampaignArcEndingId): ArcEndingSpec {
  const found = manifest.endings.find((e) => e.id === id) ?? manifest.chapter4Endings.find((e) => e.id === id);
  if (!found) throw new Error(`Missing arc ending ${id}`);
  return found;
}

function openingChronicle(input: CampaignArcStateInput): string[] {
  const clauses: string[] = [];

  clauses.push(
    input.redGorgeWon
      ? "Chapter 1 (Red Gorge): Held the Signal Tower and bought time for the valley."
      : "Chapter 1 (Red Gorge): Pulled back from the fallen gorge in a fighting retreat.",
  );

  if (input.familiesFate === "escaped_with_convoy") {
    clauses.push("Convoy & Civilians: The stranded gorge families escaped alongside the main convoy.");
  } else if (input.familiesFate === "lost_with_convoy") {
    clauses.push("Convoy & Civilians: The rescued families were lost when the escort broke at Twin Fords.");
  } else {
    clauses.push("Convoy & Civilians: The supply cart was kept for the wounded; the stranded families were left behind.");
  }

  return clauses;
}

// The player can still choose either outcome while the counter-wave is pending.
export function approachChronicle(input: CampaignArcStateInput): string[] {
  const clauses = openingChronicle(input);
  clauses.push(
    input.twinFordsWon
      ? "Chapter 2 (Twin Fords): Took the East Fort and pushed into the highlands."
      : "Chapter 2 (Twin Fords): Pressed on to the highlands despite a costly repulse at the East Fort.",
  );

  const routeLabel = input.routeId === "highland_ridge" ? "Highland Ridge Pass" : "Timber Hollow Road";
  const timingLabel = input.campTiming === "rest" ? "rested in camp (+1 recovery)" : "force-marched before dawn (+1 round, catapult -1)";
  clauses.push(`Chapter 3 Approach: Marched via ${routeLabel} and ${timingLabel}.`);

  if (input.specialistActive) {
    clauses.push("Civilian Expertise: Gorge Pioneers breached H6 and laid staging fascines at D4/E5.");
  }
  if (input.resonanceEnabled) {
    clauses.push("Optional Resonance Trial: Per-battle Quartz (2/side) and starter workings were active at The Stone Gate.");
  }

  return clauses;
}

export function resolveCampaignArcEnding(
  input: CampaignArcStateInput,
  manifest: CampaignArcManifest = campaignArc,
): { readonly ok: true; readonly result: ResolvedArcEnding } | { readonly ok: false; readonly error: string } {
  const clauses = input.reachedChapter3 ? approachChronicle(input) : openingChronicle(input);
  if (!input.reachedChapter3) {
    if (input.twinFordsWon) {
      return {
        ok: false,
        error: "A Twin Fords victory must advance into Chapter 3 unless resolved via the standalone 2-battle demo",
      };
    }
    const endingId: CampaignArcEndingId = input.convoySaved
      ? "fords_retreat_convoy_saved"
      : "fords_retreat_convoy_lost";
    clauses.push(
      input.convoySaved
        ? "Chapter 2 (Twin Fords): Repulsed at the East Fort, but the escort brought the convoy clear."
        : "Chapter 2 (Twin Fords): Repulsed at the East Fort and the escort fell on the crossings.",
    );
    return {
      ok: true,
      result: Object.freeze({
        ending: findEnding(manifest, endingId),
        chronicleClauses: Object.freeze(clauses),
        provisionalFlag: manifest.provisional,
      }),
    };
  }

  if (!input.routeId) {
    return { ok: false, error: "Chapter 3 resolution requires a confirmed expedition route" };
  }
  if (!input.campTiming) {
    return { ok: false, error: "Chapter 3 resolution requires a confirmed camp timing (rest or march_early)" };
  }
  if (input.stoneGateWave1Won === null || input.stoneGateWave1Won === undefined) {
    return { ok: false, error: "Chapter 3 resolution requires a terminal Stone Gate Wave 1 outcome" };
  }

  if (!input.stoneGateWave1Won) {
    const reasonText = input.stoneGateDefeatReason ? ` (${input.stoneGateDefeatReason})` : "";
    clauses.push(`Chapter 3 Outcome: Assault repulsed at The Stone Gate${reasonText}.`);
    if (input.reachedChapter4) {
      return resolveChapter4Clauses(input, manifest, clauses);
    }
    clauses.push(
      input.convoySaved
        ? "Convoy Status: The Twin Fords convoy had already reached shelter behind the river."
        : "Convoy Status: Neither the valley convoy nor the highland gate was secured.",
    );
    return {
      ok: true,
      result: Object.freeze({
        ending: findEnding(manifest, "gate_assault_repulsed"),
        chronicleClauses: Object.freeze(clauses),
        provisionalFlag: manifest.provisional,
      }),
    };
  }

  if (input.waveDecision !== "withdraw" && input.waveDecision !== "stand") {
    return { ok: false, error: "Chapter 3 Wave 1 victory requires a stand or withdraw decision" };
  }

  if (input.waveDecision === "withdraw") {
    clauses.push("Wave 2 Decision: Withdrew safely after taking the Gate Keep, preserving earned victory.");
    if (input.reachedChapter4) {
      return resolveChapter4Clauses(input, manifest, clauses);
    }
    const endingId: CampaignArcEndingId = input.convoySaved
      ? "gate_secured_withdrawn_convoy_saved"
      : "gate_secured_withdrawn_convoy_lost";
    return {
      ok: true,
      result: Object.freeze({
        ending: findEnding(manifest, endingId),
        chronicleClauses: Object.freeze(clauses),
        provisionalFlag: manifest.provisional,
      }),
    };
  }

  if (input.wave2Held === null || input.wave2Held === undefined) {
    return { ok: false, error: "Standing against Wave 2 requires a terminal Wave 2 outcome (held or overrun)" };
  }

  clauses.push(
    input.reserveRelieved
      ? "Reserve Relief: Committed one named reserve detachment before the 4-round counter-wave."
      : "Reserve Relief: Held the Gate Keep line with surviving Wave 1 regiments alone.",
  );

  if (!input.wave2Held) {
    clauses.push("Wave 2 Outcome: Stood at the Gate Keep and was overrun by the relief counter-wave.");
    if (input.reachedChapter4) {
      return resolveChapter4Clauses(input, manifest, clauses);
    }
    return {
      ok: true,
      result: Object.freeze({
        ending: findEnding(manifest, "gate_taken_wave2_overrun"),
        chronicleClauses: Object.freeze(clauses),
        provisionalFlag: manifest.provisional,
      }),
    };
  }

  clauses.push("Wave 2 Outcome: Held the Gate Keep through the 4-round relief counter-wave (+1 reserve supply).");
  if (input.reachedChapter4) {
    return resolveChapter4Clauses(input, manifest, clauses);
  }
  const endingId: CampaignArcEndingId = input.convoySaved
    ? "gate_bastion_held_convoy_saved"
    : "gate_bastion_held_convoy_lost";
  return {
    ok: true,
    result: Object.freeze({
      ending: findEnding(manifest, endingId),
      chronicleClauses: Object.freeze(clauses),
      provisionalFlag: manifest.provisional,
    }),
  };
}

function resolveChapter4Clauses(
  input: CampaignArcStateInput,
  manifest: CampaignArcManifest,
  clauses: string[],
): { readonly ok: true; readonly result: ResolvedArcEnding } | { readonly ok: false; readonly error: string } {
  if (input.ashenCausewayWon === null || input.ashenCausewayWon === undefined) {
    return { ok: false, error: "Chapter 4 resolution requires a terminal Ashen Causeway outcome" };
  }
  if ((input.chapter4SupplyBonus ?? 0) > 0) {
    clauses.push(`Chapter 4 Muster: Wave 2 reserve supply added +${input.chapter4SupplyBonus} recovery Strength to surviving veterans.`);
  }
  if (!input.ashenCausewayWon) {
    const reasonText = input.ashenCausewayDefeatReason ? ` (${input.ashenCausewayDefeatReason})` : "";
    clauses.push(`Chapter 4 (The Ashen Causeway): Assault repulsed before the Watch Citadel${reasonText}.`);
    return {
      ok: true,
      result: Object.freeze({
        ending: findEnding(manifest, "causeway_repulsed"),
        chronicleClauses: Object.freeze(clauses),
        provisionalFlag: manifest.provisional,
      }),
    };
  }
  clauses.push("Chapter 4 (The Ashen Causeway): Crossed the ash-gorge spans and seized the Watch Citadel.");
  const endingId: CampaignArcEndingId = input.convoySaved
    ? "citadel_taken_convoy_saved"
    : "citadel_taken_convoy_lost";
  return {
    ok: true,
    result: Object.freeze({
      ending: findEnding(manifest, endingId),
      chronicleClauses: Object.freeze(clauses),
      provisionalFlag: manifest.provisional,
    }),
  };
}
