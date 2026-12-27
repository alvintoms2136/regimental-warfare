import campaign from "../../fixtures/campaign.v1.json" with { type: "json" };
import type { CampaignMusterPlan, MusterEntry } from "./campaign";
import type { FlankDeployment } from "./campaignConvoy";
import { stoneGate, twinFords } from "./scenario";
import type { GameState, Scenario } from "./types";
import { evaluateVictory } from "./victory";

export type StoneGateMusterResult =
  | { readonly ok: false; readonly error: string }
  | {
      readonly ok: true;
      readonly campaignId: string;
      readonly campaignVersion: string;
      readonly scenario: Scenario;
      readonly roster: readonly MusterEntry[];
    };

function baseSlotId(regimentId: string): string {
  return regimentId.endsWith("-replacement")
    ? regimentId.slice(0, -"-replacement".length)
    : regimentId;
}

// Pure Battle 2 -> Battle 3 carryover transition.
// Accepts any terminal Twin Fords state (win or loss, including commander_broken or total rout)
// and produces a validated, legal Stone Gate scenario carrying persistent company identities.
export function musterForStoneGate(
  twinFordsState: GameState,
  deployment: FlankDeployment,
  plan: CampaignMusterPlan = campaign,
): StoneGateMusterResult {
  if (!twinFordsState.outcome) {
    return { ok: false, error: "Twin Fords is unfinished" };
  }
  if (
    twinFordsState.scenarioId !== twinFords.scenarioId ||
    twinFordsState.scenarioVersion !== twinFords.scenarioVersion ||
    twinFordsState.schemaVersion !== twinFords.schemaVersion ||
    twinFordsState.rulesVersion !== twinFords.rulesVersion ||
    twinFordsState.variantId !== undefined ||
    twinFordsState.variantVersion !== undefined
  ) {
    return { ok: false, error: "Stone Gate muster requires a supported base Twin Fords battle" };
  }
  const deadline =
    twinFordsState.round === twinFords.rules.maxRounds &&
    twinFordsState.activeSide === "defender";
  const verifiedOutcome = evaluateVictory(deployment.scenario, twinFordsState, deadline);
  if (
    verifiedOutcome?.winner !== twinFordsState.outcome.winner ||
    verifiedOutcome.reason !== twinFordsState.outcome.reason
  ) {
    return { ok: false, error: "Twin Fords result does not match the battlefield" };
  }
  if (!Number.isSafeInteger(plan.recoveryFloor) || plan.recoveryFloor < 1) {
    return { ok: false, error: "Invalid recovery floor" };
  }

  const remaining = new Map<string, number>();
  for (const unit of twinFordsState.units) {
    const start = deployment.scenario.startingUnits.find((u) => u.id === unit.id);
    if (
      !start ||
      remaining.has(unit.id) ||
      start.side !== unit.side ||
      start.role !== unit.role ||
      !Number.isInteger(unit.strength) ||
      unit.strength < 0 ||
      unit.strength > start.maxStrength
    ) {
      return { ok: false, error: "Invalid Twin Fords regiment: " + unit.id };
    }
    remaining.set(unit.id, unit.strength);
  }

  const targets = new Map(
    stoneGate.startingUnits
      .filter((unit) => unit.side === stoneGate.soloSide)
      .map((unit) => [unit.id, unit]),
  );
  const roster = new Map<string, MusterEntry>();

  for (const company of deployment.companies) {
    const slot = targets.get(company.unitId);
    if (!slot) {
      return { ok: false, error: "Invalid or duplicate Stone Gate slot: " + company.unitId };
    }
    targets.delete(company.unitId);
    const sourceTemplate = deployment.scenario.startingUnits.find((u) => u.id === company.unitId);
    if (!sourceTemplate || sourceTemplate.role !== slot.role || sourceTemplate.isCommander !== slot.isCommander) {
      return { ok: false, error: "Role mismatch carrying " + company.unitId + " to Stone Gate" };
    }

    const left = remaining.get(company.unitId) ?? 0;
    const floor = plan.roleRecoveryFloor?.[slot.role] ?? (slot.isCommander ? 9 : plan.recoveryFloor);
    const strength = Math.min(slot.maxStrength, Math.max(left, floor));
    const slotBase = baseSlotId(company.regimentId);
    const nextRegimentId = left > 0 ? company.regimentId : `${slotBase}-replacement`;

    roster.set(
      company.unitId,
      Object.freeze({
        regimentId: nextRegimentId,
        sourceUnitId: company.unitId,
        unitId: company.unitId,
        status: left > 0 ? "survivor" : "replacement",
        lostRegimentId: left > 0 ? null : company.regimentId,
        remainingStrength: left,
        recovered: left > 0 ? strength - left : 0,
        strength,
      }),
    );
  }

  if (targets.size > 0) {
    return { ok: false, error: "Incomplete Stone Gate muster roster" };
  }

  const startingUnits = stoneGate.startingUnits.map((unit) => {
    const entry = roster.get(unit.id);
    return entry ? Object.freeze({ ...unit, strength: entry.strength }) : unit;
  });

  return {
    ok: true,
    campaignId: plan.campaignId,
    campaignVersion: plan.campaignVersion,
    scenario: Object.freeze({ ...stoneGate, startingUnits: Object.freeze(startingUnits) }),
    roster: Object.freeze([...roster.values()]),
  };
}
