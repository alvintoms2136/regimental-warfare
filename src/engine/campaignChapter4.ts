import campaign from "../../fixtures/campaign.v1.json" with { type: "json" };
import type { CampaignMusterPlan, MusterEntry } from "./campaign";
import type { ExpeditionChapter3Run } from "./campaignRoutes";
import { ashenCauseway } from "./scenario";
import type { Scenario } from "./types";

export type AshenCausewayMusterResult =
  | { readonly ok: false; readonly error: string }
  | {
      readonly ok: true;
      readonly campaignId: string;
      readonly campaignVersion: string;
      readonly scenario: Scenario;
      readonly roster: readonly MusterEntry[];
      readonly supplyBonusApplied: number;
    };

function baseSlotId(regimentId: string): string {
  return regimentId.endsWith("-replacement")
    ? regimentId.slice(0, -"-replacement".length)
    : regimentId;
}

// Pure Battle 3 -> Battle 4 carryover transition (The Stone Gate -> The Ashen Causeway).
// Accepts any finished Chapter 3 expedition (Wave 1 win/loss or Wave 2 stand/withdraw/overrun)
// and produces a validated, legal Ashen Causeway scenario carrying persistent company identities.
export function musterForAshenCauseway(
  expedition: ExpeditionChapter3Run,
  plan: CampaignMusterPlan = campaign,
): AshenCausewayMusterResult {
  if (expedition.stage !== "expedition_complete" || !expedition.stoneGate?.state.outcome) {
    return { ok: false, error: "Chapter 3 (The Stone Gate) must be finished before marching on The Ashen Causeway" };
  }
  if (expedition.waveEncounter?.stage === "stand_or_withdraw") {
    return { ok: false, error: "Choose Stand or Withdraw at The Stone Gate before advancing to Chapter 4" };
  }
  if (!Number.isSafeInteger(plan.recoveryFloor) || plan.recoveryFloor < 1) {
    return { ok: false, error: "Invalid recovery floor" };
  }

  // Determine the final active Blue state & roster from Chapter 3:
  // If Wave 2 was fought (decision === "stand"), use Wave 2 surviving strengths plus any relieved company.
  const wave2Done =
    expedition.waveEncounter?.decision === "stand" &&
    expedition.waveEncounter.wave2State?.outcome != null;
  const wave1State = expedition.stoneGate.state;
  const wave2State = wave2Done ? expedition.waveEncounter!.wave2State! : null;

  const remainingByRegiment = new Map<string, number>();
  const wave1Units = new Map(wave1State.units.map((unit) => [unit.id, unit.strength]));
  const wave1ByRegiment = new Map<string, number>();
  for (const entry of expedition.baseMuster) {
    wave1ByRegiment.set(entry.regimentId, wave1Units.get(entry.unitId) ?? 0);
  }
  const relievedSet = new Set(expedition.waveEncounter?.relievedRegiments ?? []);

  if (wave2State) {
    const wave2Roster = expedition.waveEncounter!.wave2Roster;
    const wave2Units = new Map(wave2State.units.map((unit) => [unit.id, unit.strength]));
    for (const entry of wave2Roster) {
      remainingByRegiment.set(entry.regimentId, wave2Units.get(entry.unitId) ?? 0);
    }
    for (const regId of relievedSet) {
      remainingByRegiment.set(regId, wave1ByRegiment.get(regId) ?? 0);
    }
  } else {
    for (const [regId, str] of wave1ByRegiment) {
      remainingByRegiment.set(regId, str);
    }
  }

  // Holding Wave 2 awards +1 reserve supply which grants +1 recovery Strength (capped at maxStrength) to wounded veterans.
  const supplyBonus = expedition.waveEncounter?.reward.supplyBonus ?? 0;

  const targets = new Map(
    ashenCauseway.startingUnits
      .filter((unit) => unit.side === ashenCauseway.soloSide)
      .map((unit) => [unit.id, unit]),
  );
  const roster = new Map<string, MusterEntry>();

  for (const company of expedition.baseMuster) {
    const slot = targets.get(company.unitId);
    if (!slot) {
      return { ok: false, error: "Invalid or duplicate Ashen Causeway slot: " + company.unitId };
    }
    targets.delete(company.unitId);

    const left = remainingByRegiment.get(company.regimentId) ?? 0;
    const floor = plan.roleRecoveryFloor?.[slot.role] ?? (slot.isCommander ? 9 : plan.recoveryFloor);
    const recoveredBase = Math.min(slot.maxStrength, Math.max(left, floor));
    const strength = left > 0
      ? Math.min(slot.maxStrength, recoveredBase + supplyBonus)
      : recoveredBase;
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
        recovered: left > 0 ? Math.max(0, strength - left) : 0,
        strength,
      }),
    );
  }

  if (targets.size > 0) {
    return { ok: false, error: "Incomplete Ashen Causeway muster roster" };
  }

  const startingUnits = ashenCauseway.startingUnits.map((unit) => {
    const entry = roster.get(unit.id);
    return entry ? Object.freeze({ ...unit, strength: entry.strength }) : unit;
  });

  return {
    ok: true,
    campaignId: plan.campaignId,
    campaignVersion: plan.campaignVersion,
    scenario: Object.freeze({ ...ashenCauseway, startingUnits: Object.freeze(startingUnits) }),
    roster: Object.freeze([...roster.values()]),
    supplyBonusApplied: supplyBonus,
  };
}
