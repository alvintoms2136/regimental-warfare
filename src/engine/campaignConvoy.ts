import convoyFixture from "../../fixtures/campaign-convoy.v1.json" with { type: "json" };
import type { MusterEntry } from "./campaign";
import { twinFords } from "./scenario";
import type { GameState, Outcome, Scenario, Side, VictoryReason } from "./types";

export type OpeningCartOption = "rescue_families" | "keep_cart";
export type EscortSlotOption = "west-guard" | "east-guard";
export type CrossingFlankOption = "north" | "south";

export type CartFate = "sent_for_families" | "spent_on_escort" | "provisions_preserved";
export type FamiliesFate = "escaped_with_convoy" | "lost_with_convoy" | "left_behind";
export type CampaignEndingId =
  | "fort_taken_convoy_saved"
  | "fort_taken_convoy_lost"
  | "fort_lost_convoy_saved"
  | "fort_lost_convoy_lost";

export type ConvoyEncounter = typeof convoyFixture;
export const convoyEncounter: ConvoyEncounter = Object.freeze(convoyFixture);

export const OPENING_CART_OPTIONS: readonly OpeningCartOption[] = Object.freeze(["rescue_families", "keep_cart"]);
export const ESCORT_SLOT_OPTIONS: readonly EscortSlotOption[] = Object.freeze(["west-guard", "east-guard"]);
export const CROSSING_FLANK_OPTIONS: readonly CrossingFlankOption[] = Object.freeze(["north", "south"]);

export interface EscortPreview {
  readonly escortSlot: EscortSlotOption;
  readonly escortRegimentId: string;
  readonly isReplacement: boolean;
  readonly lostRegimentId: string | null;
  readonly baseStrength: number;
  readonly maxStrength: number;
  readonly cartBonus: number;
  readonly finalStrength: number;
  readonly cartFate: CartFate;
}

export interface DeployedCompany extends MusterEntry {
  readonly slotId: string;
  readonly isEscort: boolean;
  readonly cartBonus: number;
  readonly assignedFlank: CrossingFlankOption | null;
  readonly deployHex: string;
  readonly crossingHex: string | null;
}

export interface FlankDeployment {
  readonly openingCart: OpeningCartOption;
  readonly escortSlot: EscortSlotOption;
  readonly escortRegimentId: string;
  readonly escortWasReplacement: boolean;
  readonly escortUnitId: "N1" | "S1";
  readonly escortFlank: CrossingFlankOption;
  readonly escortDeployHex: "C3" | "C7";
  readonly escortCrossingHex: "F3" | "F7";
  readonly escortStartStrength: number;
  readonly otherGuardSlot: EscortSlotOption;
  readonly otherGuardRegimentId: string;
  readonly otherGuardUnitId: "N1" | "S1";
  readonly otherGuardFlank: CrossingFlankOption;
  readonly otherGuardDeployHex: "C3" | "C7";
  readonly otherGuardCrossingHex: "F3" | "F7";
  readonly otherGuardStartStrength: number;
  readonly cartBonus: number;
  readonly cartFate: CartFate;
  readonly scenario: Scenario;
  readonly companies: readonly DeployedCompany[];
}

export interface CampaignEnding {
  readonly endingId: CampaignEndingId;
  readonly redGorgeWinner: Side;
  readonly redGorgeReason: VictoryReason;
  readonly fortTaken: boolean;
  readonly twinFordsWinner: Side;
  readonly twinFordsReason: VictoryReason;
  readonly openingCart: OpeningCartOption;
  readonly escortSlot: EscortSlotOption;
  readonly escortRegimentId: string;
  readonly escortWasReplacement: boolean;
  readonly escortUnitId: "N1" | "S1";
  readonly escortFlank: CrossingFlankOption;
  readonly escortDeployHex: "C3" | "C7";
  readonly escortCrossingHex: "F3" | "F7";
  readonly escortStartStrength: number;
  readonly escortRemainingStrength: number;
  readonly escortSurvived: boolean;
  readonly convoyEscaped: boolean;
  readonly familiesFate: FamiliesFate;
  readonly cartFate: CartFate;
  readonly cartBonusApplied: number;
}

function canonicalSlotId(entry: MusterEntry): string {
  return entry.lostRegimentId ?? entry.regimentId;
}

function findGuardBySlot(roster: readonly MusterEntry[], slot: EscortSlotOption): MusterEntry | undefined {
  return roster.find((entry) => canonicalSlotId(entry) === slot);
}

export function validateConvoyEncounter(encounter: ConvoyEncounter = convoyEncounter): { readonly ok: true } | { readonly ok: false; readonly error: string } {
  if (encounter.encounterId !== convoyFixture.encounterId || encounter.encounterVersion !== convoyFixture.encounterVersion) {
    return { ok: false, error: "Unsupported convoy encounter version" };
  }
  if (!Number.isSafeInteger(encounter.supplyCartHeal) || encounter.supplyCartHeal < 0) {
    return { ok: false, error: "Invalid supply cart heal value" };
  }
  const north = twinFords.startingUnits.find((u) => u.id === encounter.flanks.north.unitId);
  const south = twinFords.startingUnits.find((u) => u.id === encounter.flanks.south.unitId);
  if (!north || !south || north.hex !== encounter.flanks.north.deployHex || south.hex !== encounter.flanks.south.deployHex) {
    return { ok: false, error: "Convoy flank slots do not match Twin Fords" };
  }
  return { ok: true };
}

export function previewEscortChoice(
  roster: readonly MusterEntry[],
  openingCart: OpeningCartOption,
  escortSlot: EscortSlotOption,
  encounter: ConvoyEncounter = convoyEncounter,
): { readonly ok: true; readonly preview: EscortPreview } | { readonly ok: false; readonly error: string } {
  const valid = validateConvoyEncounter(encounter);
  if (!valid.ok) return valid;
  if (!encounter.eligibleEscortSlots.includes(escortSlot)) {
    return { ok: false, error: `Ineligible escort slot: ${escortSlot}` };
  }
  const guard = findGuardBySlot(roster, escortSlot);
  if (!guard) {
    return { ok: false, error: `Missing muster entry for ${escortSlot}` };
  }
  const slotTemplate = twinFords.startingUnits.find((unit) => unit.id === guard.unitId);
  if (!slotTemplate || slotTemplate.role !== "infantry") {
    return { ok: false, error: `Invalid escort unit slot for ${escortSlot}` };
  }
  const maxStrength = slotTemplate.maxStrength;
  const baseStrength = guard.strength;
  if (openingCart === "rescue_families") {
    return {
      ok: true,
      preview: Object.freeze({
        escortSlot,
        escortRegimentId: guard.regimentId,
        isReplacement: guard.status === "replacement",
        lostRegimentId: guard.lostRegimentId,
        baseStrength,
        maxStrength,
        cartBonus: 0,
        finalStrength: baseStrength,
        cartFate: "sent_for_families",
      }),
    };
  }
  const missing = Math.max(0, maxStrength - baseStrength);
  const cartBonus = Math.min(missing, encounter.supplyCartHeal);
  const finalStrength = baseStrength + cartBonus;
  const cartFate: CartFate = cartBonus > 0 ? "spent_on_escort" : "provisions_preserved";
  return {
    ok: true,
    preview: Object.freeze({
      escortSlot,
      escortRegimentId: guard.regimentId,
      isReplacement: guard.status === "replacement",
      lostRegimentId: guard.lostRegimentId,
      baseStrength,
      maxStrength,
      cartBonus,
      finalStrength,
      cartFate,
    }),
  };
}

export function previewFlankDeployment(
  roster: readonly MusterEntry[],
  openingCart: OpeningCartOption,
  escortSlot: EscortSlotOption,
  flank: CrossingFlankOption,
  encounter: ConvoyEncounter = convoyEncounter,
): { readonly ok: true; readonly deployment: FlankDeployment } | { readonly ok: false; readonly error: string } {
  const escortCheck = previewEscortChoice(roster, openingCart, escortSlot, encounter);
  if (!escortCheck.ok) return escortCheck;
  const escortPreview = escortCheck.preview;

  const otherGuardSlot: EscortSlotOption = escortSlot === "west-guard" ? "east-guard" : "west-guard";
  const escortEntry = findGuardBySlot(roster, escortSlot);
  const otherEntry = findGuardBySlot(roster, otherGuardSlot);
  if (!escortEntry || !otherEntry) {
    return { ok: false, error: "Both flank guards must be present in the muster roster" };
  }

  const escortFlankSpec = encounter.flanks[flank];
  const otherFlank: CrossingFlankOption = flank === "north" ? "south" : "north";
  const otherFlankSpec = encounter.flanks[otherFlank];

  const escortUnitId = escortFlankSpec.unitId as "N1" | "S1";
  const otherGuardUnitId = otherFlankSpec.unitId as "N1" | "S1";

  const strengthByUnitId = new Map<string, number>();
  const companies: DeployedCompany[] = [];

  for (const entry of roster) {
    const slotId = canonicalSlotId(entry);
    if (slotId === escortSlot) {
      strengthByUnitId.set(escortUnitId, escortPreview.finalStrength);
      companies.push(Object.freeze({
        ...entry,
        slotId,
        unitId: escortUnitId,
        strength: escortPreview.finalStrength,
        isEscort: true,
        cartBonus: escortPreview.cartBonus,
        assignedFlank: flank,
        deployHex: escortFlankSpec.deployHex,
        crossingHex: escortFlankSpec.crossingHex,
      }));
    } else if (slotId === otherGuardSlot) {
      strengthByUnitId.set(otherGuardUnitId, entry.strength);
      companies.push(Object.freeze({
        ...entry,
        slotId,
        unitId: otherGuardUnitId,
        strength: entry.strength,
        isEscort: false,
        cartBonus: 0,
        assignedFlank: otherFlank,
        deployHex: otherFlankSpec.deployHex,
        crossingHex: otherFlankSpec.crossingHex,
      }));
    } else {
      const template = twinFords.startingUnits.find((unit) => unit.id === entry.unitId);
      if (!template) return { ok: false, error: `Unknown destination unit slot ${entry.unitId}` };
      strengthByUnitId.set(entry.unitId, entry.strength);
      companies.push(Object.freeze({
        ...entry,
        slotId,
        isEscort: false,
        cartBonus: 0,
        assignedFlank: null,
        deployHex: template.hex,
        crossingHex: null,
      }));
    }
  }

  // Sort companies deterministically in Twin Fords attacker unit order (N1, C1, S1, FC, WB)
  const unitOrder = new Map(twinFords.startingUnits.map((unit, index) => [unit.id, index]));
  companies.sort((a, b) => (unitOrder.get(a.unitId) ?? 99) - (unitOrder.get(b.unitId) ?? 99));

  const startingUnits = twinFords.startingUnits.map((unit) => {
    const derivedStrength = strengthByUnitId.get(unit.id);
    if (derivedStrength === undefined) return unit;
    return Object.freeze({ ...unit, strength: derivedStrength });
  });

  const scenario: Scenario = Object.freeze({
    ...twinFords,
    startingUnits: Object.freeze(startingUnits),
  });

  return {
    ok: true,
    deployment: Object.freeze({
      openingCart,
      escortSlot,
      escortRegimentId: escortPreview.escortRegimentId,
      escortWasReplacement: escortPreview.isReplacement,
      escortUnitId,
      escortFlank: flank,
      escortDeployHex: escortFlankSpec.deployHex as "C3" | "C7",
      escortCrossingHex: escortFlankSpec.crossingHex as "F3" | "F7",
      escortStartStrength: escortPreview.finalStrength,
      otherGuardSlot,
      otherGuardRegimentId: otherEntry.regimentId,
      otherGuardUnitId,
      otherGuardFlank: otherFlank,
      otherGuardDeployHex: otherFlankSpec.deployHex as "C3" | "C7",
      otherGuardCrossingHex: otherFlankSpec.crossingHex as "F3" | "F7",
      otherGuardStartStrength: otherEntry.strength,
      cartBonus: escortPreview.cartBonus,
      cartFate: escortPreview.cartFate,
      scenario,
      companies: Object.freeze(companies),
    }),
  };
}

export function resolveCampaignEnding(
  redGorgeOutcome: Outcome,
  twinFordsState: GameState,
  deployment: FlankDeployment,
): { readonly ok: true; readonly ending: CampaignEnding } | { readonly ok: false; readonly error: string } {
  if (!twinFordsState.outcome) {
    return { ok: false, error: "Twin Fords is unfinished" };
  }
  const fortTaken = twinFordsState.outcome.winner === "attacker";
  const escortUnit = twinFordsState.units.find((unit) => unit.id === deployment.escortUnitId);
  const escortRemainingStrength = escortUnit?.strength ?? 0;
  const escortSurvived = escortRemainingStrength > 0;
  const convoyEscaped = escortSurvived;
  const familiesFate: FamiliesFate =
    deployment.openingCart === "keep_cart"
      ? "left_behind"
      : convoyEscaped
        ? "escaped_with_convoy"
        : "lost_with_convoy";
  const endingId: CampaignEndingId = fortTaken
    ? convoyEscaped ? "fort_taken_convoy_saved" : "fort_taken_convoy_lost"
    : convoyEscaped ? "fort_lost_convoy_saved" : "fort_lost_convoy_lost";

  return {
    ok: true,
    ending: Object.freeze({
      endingId,
      redGorgeWinner: redGorgeOutcome.winner,
      redGorgeReason: redGorgeOutcome.reason,
      fortTaken,
      twinFordsWinner: twinFordsState.outcome.winner,
      twinFordsReason: twinFordsState.outcome.reason,
      openingCart: deployment.openingCart,
      escortSlot: deployment.escortSlot,
      escortRegimentId: deployment.escortRegimentId,
      escortWasReplacement: deployment.escortWasReplacement,
      escortUnitId: deployment.escortUnitId,
      escortFlank: deployment.escortFlank,
      escortDeployHex: deployment.escortDeployHex,
      escortCrossingHex: deployment.escortCrossingHex,
      escortStartStrength: deployment.escortStartStrength,
      escortRemainingStrength,
      escortSurvived,
      convoyEscaped,
      familiesFate,
      cartFate: deployment.cartFate,
      cartBonusApplied: deployment.cartBonus,
    }),
  };
}
