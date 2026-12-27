export type Side = "attacker" | "defender";
export const roleIds = ["infantry", "heavy", "battery"] as const;
export type RoleId = (typeof roleIds)[number];
export type Readiness = "neutral" | "tuned" | "scattered";
export type ResonanceResource = "tuning" | "quartz";

export interface WardState {
  readonly stars: number;
  readonly expiresOnSide: Side;
}

export interface BridgeImprint {
  readonly hex: string;
  readonly stars: number;
  readonly casterSide: Side;
  readonly turnsRemaining: number;
}

export interface ConductorMeter {
  readonly pips: number;
  readonly maxPips: number;
}

export interface ConductorAura {
  readonly stars: number;
  readonly expiresOnSide: Side;
}

export interface BridgeMemoryRules {
  readonly enabled: boolean;
  readonly wardStars: number;
  readonly expiresAfterCasterTurns: number;
  readonly maxImprintsPerBridge: number;
  readonly requiresTuned: boolean;
}

export interface PaladinConductorRules {
  readonly enabled: boolean;
  readonly hostUnitIds: readonly string[];
  readonly passiveDefenseStars: number;
  readonly meterMax: number;
  readonly healAmount: number;
  readonly auraRadius: number;
  readonly auraDefenseStars: number;
  readonly allowAfterMove: boolean;
}

export type ResonanceRoleWorking =
  | {
      readonly working: "shelter_chord";
      readonly canTune: boolean;
      readonly allowAfterMove: boolean;
      readonly minRange: number;
      readonly maxRange: number;
      readonly targetSide: "friendly";
      readonly wardStars: { readonly tuned: number; readonly quartz: number };
    }
  | {
      readonly working: "fracture_note";
      readonly canTune: boolean;
      readonly allowAfterMove: boolean;
      readonly minRange: number;
      readonly maxRange: number;
      readonly targetSide: "enemy";
      readonly ignoredStars: { readonly tuned: number; readonly quartz: number };
    }
  | {
      readonly working: null;
      readonly canTune: boolean;
    };

export interface ResonanceVariant {
  readonly schemaVersion: string;
  readonly variantId: string;
  readonly variantVersion: string;
  readonly baseScenarioId: string;
  readonly baseScenarioVersion: string;
  readonly baseRulesVersion: string;
  readonly name: string;
  readonly rules: {
    readonly startingQuartz: Readonly<Record<Side, number>>;
    readonly scatterLossThreshold: number;
    readonly recoveryBlockedLossThreshold: number;
    readonly stationaryWaitSetsTuned: boolean;
    readonly moveThenWaitIsOrdinaryOrder: boolean;
    readonly endTurnPreservesReadiness: boolean;
    readonly tunedMustSpendTuning: boolean;
    readonly allowWardOverwrite: boolean;
    readonly wardConsumedOnZeroLoss: boolean;
    readonly wardConsumedOnRetaliation: boolean;
    readonly wardExpiresAtStartOfCastingSideTurn: boolean;
    readonly fractureRequiresStrictMitigationReduction: boolean;
    readonly commanderAuraAppliesToFracture: boolean;
    readonly roleWorkings: Readonly<Record<RoleId, ResonanceRoleWorking>>;
    readonly bridgeMemory?: BridgeMemoryRules;
    readonly paladinConductor?: PaladinConductorRules;
    readonly unitStrengthOverrides?: Readonly<Record<string, number>>;
  };
}

export interface HexPoint {
  readonly row: number;
  readonly col: number;
}

export interface HexCell extends HexPoint {
  readonly id: string;
  readonly terrain: string;
}

export interface Terrain {
  readonly label: string;
  readonly defenseStars: number;
  readonly moveCost: Readonly<Record<RoleId, number | null>>;
}

export interface Role {
  readonly label: string;
  readonly move: number;
  readonly minRange: number;
  readonly maxRange: number;
  readonly armor: number;
  readonly canCapture: boolean;
  readonly canRetaliate: boolean;
  readonly isIndirect: boolean;
}

export interface Unit {
  readonly id: string;
  readonly name: string;
  readonly side: Side;
  readonly role: RoleId;
  readonly hex: string;
  readonly strength: number;
  readonly maxStrength: number;
  readonly isCommander: boolean;
  readonly acted: boolean;
  readonly readiness?: Readiness | null;
  readonly ward?: WardState | null;
  readonly conductor?: ConductorMeter | null;
  readonly conductorAura?: ConductorAura | null;
}

export interface Scenario {
  readonly soloSide: Side;
  readonly riverLine: { readonly axis: "row" | "col"; readonly index: number } | null;
  readonly schemaVersion: string;
  readonly scenarioId: string;
  readonly scenarioVersion: string;
  readonly rulesVersion: string;
  readonly name: string;
  readonly rows: number;
  readonly cols: number;
  readonly cells: readonly HexCell[];
  readonly cellsById: Readonly<Record<string, HexCell | undefined>>;
  readonly terrainTypes: Readonly<Record<string, Terrain>>;
  readonly roles: Readonly<Record<RoleId, Role>>;
  readonly startingUnits: readonly Unit[];
  readonly rules: {
    readonly maxRounds: number;
    readonly firstSide: Side;
    readonly towerHex: string;
    readonly towerMaxCapturePoints: number;
    readonly commanderAura: {
      readonly enabled: boolean;
      readonly bonusHits: number;
    };
    readonly combat: {
      readonly dieSides: number;
      readonly hitThreshold: number;
      readonly terrainStarMitigationPct: number;
      readonly armorMitigationPct: number;
      readonly maxMitigationPct: number;
      readonly matchupTwice: Readonly<Record<string, number | undefined>>;
    };
    readonly movement: {
      readonly friendlyPassThrough: boolean;
      readonly enemyBlocksPassage: boolean;
      readonly occupiedBlocksStopping: boolean;
      readonly zoneOfControlStopsOnEnter: boolean;
      readonly batteryMovePreventsAttack: boolean;
    };
  };
  readonly resonance?: ResonanceVariant;
}

export interface TowerState {
  readonly hex: string;
  readonly remainingPoints: number;
  readonly maxPoints: number;
  readonly capturerUnitId: string | null;
}

export type VictoryReason =
  | "tower_captured"
  | "commander_broken"
  | "defenders_routed"
  | "attackers_routed"
  | "hold_signal";

export interface Outcome {
  readonly winner: Side;
  readonly reason: VictoryReason;
}

export interface GameState {
  readonly schemaVersion: string;
  readonly scenarioId: string;
  readonly scenarioVersion: string;
  readonly rulesVersion: string;
  readonly variantId?: string;
  readonly variantVersion?: string;
  readonly seed: number;
  readonly rngState: number;
  readonly round: number;
  readonly activeSide: Side;
  readonly quartz?: Readonly<Record<Side, number>>;
  readonly bridgeImprints?: readonly BridgeImprint[];
  readonly tower: TowerState;
  readonly units: readonly Unit[];
  readonly outcome: Outcome | null;
  readonly commandCount: number;
}

type UnitAction = {
  readonly type: "unit_action";
  readonly unitId: string;
  readonly path: readonly string[];
};

export type AttackCommand = UnitAction & {
  readonly action: "attack";
  readonly targetUnitId: string;
};

export type CaptureCommand = UnitAction & { readonly action: "capture" };

export type ShelterCommand = UnitAction & {
  readonly action: "shelter";
  readonly targetUnitId: string;
  readonly payment?: ResonanceResource;
};

export type FractureCommand = UnitAction & {
  readonly action: "fracture";
  readonly targetUnitId: string;
  readonly payment?: ResonanceResource;
};

export type ImprintBridgeCommand = UnitAction & {
  readonly action: "imprint_bridge";
};

export type ConductCommand = UnitAction & {
  readonly action: "conduct";
};

export type Command =
  | (UnitAction & { readonly action: "wait" })
  | AttackCommand
  | CaptureCommand
  | ShelterCommand
  | FractureCommand
  | ImprintBridgeCommand
  | ConductCommand
  | { readonly type: "end_turn" };

export type StrikeEvent = {
  readonly type: "strike";
  readonly attackerId: string;
  readonly targetUnitId: string;
  readonly retaliation: boolean;
  readonly dice: readonly number[];
  readonly bonusHits: number;
  readonly rolledHits: number;
  readonly loss: number;
  readonly targetRemaining: number;
};

export type GameEvent =
  | StrikeEvent
  | {
      readonly type: "tower_captured_progress";
      readonly unitId: string;
      readonly path: readonly string[];
      readonly strength: number;
      readonly remainingPoints: number;
    }
  | { readonly type: "tower_reset"; readonly remainingPoints: number }
  | { readonly type: "match_ended"; readonly outcome: Outcome }
  | {
      readonly type: "unit_attacked";
      readonly unitId: string;
      readonly targetUnitId: string;
      readonly path: readonly string[];
    }
  | {
      readonly type: "unit_waited";
      readonly unitId: string;
      readonly path: readonly string[];
    }
  | {
      readonly type: "unit_sheltered";
      readonly unitId: string;
      readonly targetUnitId: string;
      readonly path: readonly string[];
      readonly resourceSpent: ResonanceResource;
      readonly wardStars: number;
    }
  | {
      readonly type: "unit_fractured";
      readonly unitId: string;
      readonly targetUnitId: string;
      readonly path: readonly string[];
      readonly resourceSpent: ResonanceResource;
      readonly ignoredStars: number;
    }
  | { readonly type: "ward_expired"; readonly unitId: string }
  | {
      readonly type: "bridge_imprinted";
      readonly unitId: string;
      readonly hex: string;
      readonly path: readonly string[];
      readonly wardStars: number;
    }
  | {
      readonly type: "bridge_imprint_triggered";
      readonly hex: string;
      readonly unitId: string;
      readonly wardGranted: boolean;
      readonly wardStars: number;
    }
  | { readonly type: "bridge_imprint_expired"; readonly hex: string }
  | {
      readonly type: "unit_conducted";
      readonly unitId: string;
      readonly path: readonly string[];
      readonly healed: number;
      readonly newStrength: number;
      readonly recipientIds: readonly string[];
      readonly auraStars: number;
    }
  | { readonly type: "conductor_aura_expired"; readonly unitId: string }
  | {
      readonly type: "turn_ended";
      readonly side: Side;
      readonly round: number;
      readonly nextSide: Side | null;
      readonly nextRound: number | null;
    };

export type CommandResult =
  | { readonly ok: true; readonly state: GameState; readonly events: readonly GameEvent[] }
  | { readonly ok: false; readonly error: string };
