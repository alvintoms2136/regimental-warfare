import campaign from "../../fixtures/campaign.v1.json" with { type: "json" };
import { redGorge, twinFords } from "./scenario";
import type { GameState, RoleId, Scenario } from "./types";
import { evaluateVictory } from "./victory";

export interface CampaignMusterPlan {
  readonly campaignId: string;
  readonly campaignVersion: string;
  readonly contentVersion?: string;
  readonly source: { readonly id: string; readonly version: string };
  readonly destination: { readonly id: string; readonly version: string };
  readonly recoveryFloor: number;
  readonly roleRecoveryFloor?: Readonly<Partial<Record<RoleId, number>>>;
  readonly regiments: readonly {
    readonly id: string;
    readonly from: string | null;
    readonly to: string;
  }[];
}

export interface MusterEntry {
  readonly regimentId: string;
  readonly sourceUnitId: string | null;
  readonly unitId: string;
  readonly status: "survivor" | "replacement" | "fresh";
  readonly lostRegimentId: string | null;
  readonly remainingStrength: number | null;
  readonly recovered: number;
  readonly strength: number;
}

export type MusterResult =
  | { readonly ok: false; readonly error: string }
  | {
      readonly ok: true;
      readonly campaignId: string;
      readonly campaignVersion: string;
      readonly scenario: Scenario;
      readonly roster: readonly MusterEntry[];
    };

// The caller supplies a completed engine state. Save import must replay orders first.
export function musterForTwinFords(state: GameState, plan: CampaignMusterPlan = campaign): MusterResult {
  if (!state.outcome) return { ok: false, error: "Red Gorge is unfinished" };
  if (plan.campaignId !== campaign.campaignId || plan.campaignVersion !== campaign.campaignVersion ||
      plan.source.id !== redGorge.scenarioId || plan.source.version !== redGorge.scenarioVersion ||
      plan.destination.id !== twinFords.scenarioId || plan.destination.version !== twinFords.scenarioVersion ||
      state.scenarioId !== plan.source.id || state.scenarioVersion !== plan.source.version ||
      state.schemaVersion !== redGorge.schemaVersion || state.rulesVersion !== redGorge.rulesVersion ||
      state.variantId !== undefined || state.variantVersion !== undefined) {
    return { ok: false, error: "Campaign requires the supported base Red Gorge and Twin Fords versions" };
  }
  const deadline = state.round === redGorge.rules.maxRounds && state.activeSide === "defender";
  const outcome = evaluateVictory(redGorge, state, deadline);
  if (outcome?.winner !== state.outcome.winner || outcome.reason !== state.outcome.reason) {
    return { ok: false, error: "Red Gorge result does not match the battlefield" };
  }
  if (!Number.isSafeInteger(plan.recoveryFloor) || plan.recoveryFloor < 1) {
    return { ok: false, error: "Invalid recovery floor" };
  }
  if (plan.roleRecoveryFloor) {
    for (const [role, floor] of Object.entries(plan.roleRecoveryFloor)) {
      if (role !== "infantry" && role !== "heavy" && role !== "battery") {
        return { ok: false, error: "Invalid role recovery floor: " + role };
      }
      if (floor !== undefined && (!Number.isSafeInteger(floor) || floor < 1)) {
        return { ok: false, error: "Invalid recovery floor for " + role };
      }
    }
  }

  const remaining = new Map<string, number>();
  for (const unit of state.units) {
    const start = redGorge.startingUnits.find(u => u.id === unit.id);
    if (!start || remaining.has(unit.id) || start.side !== unit.side || start.role !== unit.role ||
        !Number.isInteger(unit.strength) || unit.strength < 0 || unit.strength > start.maxStrength) {
      return { ok: false, error: "Invalid Red Gorge regiment: " + unit.id };
    }
    remaining.set(unit.id, unit.strength);
  }

  // Consume each friendly slot exactly once. S1 and FC belonged to the enemy at Red Gorge.
  const sources = new Map(redGorge.startingUnits.filter(u => u.side === redGorge.soloSide).map(u => [u.id, u]));
  const targets = new Map(twinFords.startingUnits.filter(u => u.side === twinFords.soloSide).map(u => [u.id, u]));
  const identities = new Set<string>();
  const roster = new Map<string, MusterEntry>();
  for (const { id, from, to } of plan.regiments) {
    const slot = targets.get(to);
    if (!slot) return { ok: false, error: "Invalid or duplicate destination: " + to };
    targets.delete(to);
    const replacementId = id + "-replacement";
    if (!id.trim() || identities.has(id) || identities.has(replacementId)) {
      return { ok: false, error: "Invalid or duplicate campaign identity: " + id };
    }
    identities.add(id);
    identities.add(replacementId);

    if (from === null) {
      roster.set(to, { regimentId: id, sourceUnitId: null, unitId: to, status: "fresh",
        lostRegimentId: null, remainingStrength: null, recovered: 0, strength: slot.strength });
      continue;
    }
    const source = sources.get(from);
    if (!source || source.role !== slot.role || source.isCommander !== slot.isCommander) {
      return { ok: false, error: "Invalid source or role for " + to };
    }
    sources.delete(from);
    // Combat removes destroyed units, so an absent starting regiment means a loss.
    const left = remaining.get(from) ?? 0;
    const floor = plan.roleRecoveryFloor?.[slot.role] ?? plan.recoveryFloor;
    const strength = Math.min(slot.maxStrength, Math.max(left, floor));
    roster.set(to, {
      regimentId: left ? id : replacementId,
      sourceUnitId: from,
      unitId: to,
      status: left ? "survivor" : "replacement",
      lostRegimentId: left ? null : id,
      remainingStrength: left,
      recovered: left ? strength - left : 0,
      strength,
    });
  }
  if (sources.size || targets.size) return { ok: false, error: "Incomplete campaign mapping" };

  // Start from the destination to reset positions, actions and combat effects.
  const startingUnits = twinFords.startingUnits.map(unit => {
    const entry = roster.get(unit.id);
    return entry ? Object.freeze({ ...unit, strength: entry.strength }) : unit;
  });
  return {
    ok: true,
    campaignId: plan.campaignId,
    campaignVersion: plan.campaignVersion,
    scenario: Object.freeze({ ...twinFords, startingUnits: Object.freeze(startingUnits) }),
    roster: Object.freeze([...roster.values()].map(entry => Object.freeze(entry))),
  };
}
