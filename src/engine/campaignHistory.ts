import type { CampaignBattleRuntime, CampaignRun } from "./campaignLog";
import { campaignOfficers, resolveCompanyOfficer } from "./campaignOfficers";
import type { CampaignOfficerManifest, CompanyOfficer } from "./campaignOfficers";
import type { GameEvent, GameState, Outcome, RoleId, Scenario } from "./types";

export type CampaignBattleKey =
  | "red_gorge"
  | "twin_fords"
  | "stone_gate"
  | "stone_gate_wave2"
  | "ashen_causeway";

export interface ExpeditionHistoryInput {
  readonly baseMuster: readonly {
    readonly unitId: string;
    readonly regimentId: string;
    readonly lostRegimentId?: string | null;
  }[];
  readonly stoneGate: CampaignBattleRuntime | null;
  readonly waveEncounter: {
    readonly wave2Scenario: Scenario | null;
    readonly wave2State: GameState | null;
    readonly wave2Events: readonly GameEvent[];
    readonly wave2Roster: readonly { readonly unitId: string; readonly regimentId: string }[];
    readonly reservePool: readonly {
      readonly regimentId: string;
      readonly name: string;
      readonly officerName: string;
      readonly role: RoleId;
    }[];
  } | null;
  readonly chapter4Muster?: readonly {
    readonly unitId: string;
    readonly regimentId: string;
    readonly lostRegimentId?: string | null;
  }[] | null;
  readonly ashenCauseway?: CampaignBattleRuntime | null;
}

export type ServiceEventKind =
  | "strike_dealt"
  | "retaliation_dealt"
  | "enemy_routed"
  | "damage_taken"
  | "fell_in_battle"
  | "objective_capture"
  | "battle_result";

export interface ServiceDeed {
  readonly id: string;
  readonly battle: CampaignBattleKey;
  readonly round: number;
  readonly eventIndex: number;
  readonly eventType: GameEvent["type"];
  readonly kind: ServiceEventKind;
  readonly regimentId: string;
  readonly unitId: string;
  readonly summary: string;
  readonly targetUnitId?: string;
  readonly targetName?: string;
  readonly attackerUnitId?: string;
  readonly attackerName?: string;
  readonly amount?: number;
  readonly remainingPoints?: number;
}

export interface CompanyBattleSummary {
  readonly battle: CampaignBattleKey;
  readonly unitId: string;
  readonly completed: boolean;
  readonly survived: boolean;
  readonly endStrength: number;
  readonly outcome: Outcome | null;
  readonly matchEndedEventIndex: number | null;
  readonly strikesMade: number;
  readonly damageDealt: number;
  readonly damageTaken: number;
  readonly enemiesRouted: number;
  readonly capturePointsApplied: number;
  readonly capturedObjective: boolean;
  readonly fellRound: number | null;
  readonly fellEventIndex: number | null;
  readonly felledByUnitId: string | null;
  readonly felledByName: string | null;
}

export interface CompanyServiceRecord {
  readonly regimentId: string;
  readonly officer: CompanyOfficer | null;
  readonly isReplacement: boolean;
  readonly replacesRegimentId: string | null;
  readonly battles: readonly CompanyBattleSummary[];
  readonly deeds: readonly ServiceDeed[];
  readonly totals: {
    readonly strikesMade: number;
    readonly damageDealt: number;
    readonly damageTaken: number;
    readonly enemiesRouted: number;
    readonly capturePointsApplied: number;
    readonly battlesFought: number;
    readonly battlesSurvived: number;
    readonly fellInBattle: boolean;
  };
}

export interface CampaignServiceHistory {
  readonly recordsByRegiment: Readonly<Record<string, CompanyServiceRecord>>;
  readonly orderedRecords: readonly CompanyServiceRecord[];
}

const RED_GORGE_REGIMENT_BY_UNIT: Readonly<Record<string, string>> = Object.freeze({
  G1: "west-guard",
  G2: "east-guard",
  WB: "wand-battery",
});

const RED_GORGE_ORDER: readonly string[] = Object.freeze(["west-guard", "east-guard", "wand-battery"]);

function battleLabel(battle: CampaignBattleKey): string {
  switch (battle) {
    case "red_gorge":
      return "Red Gorge";
    case "twin_fords":
      return "Twin Fords";
    case "stone_gate":
      return "The Stone Gate";
    case "stone_gate_wave2":
      return "Gate Keep Counter-Wave";
    case "ashen_causeway":
      return "The Ashen Causeway";
  }
}

function unitDisplayName(scenario: Scenario, unitId: string): string {
  const found = scenario.startingUnits.find((unit) => unit.id === unitId);
  if (!found) return unitId;
  return found.name.split(" (")[0] ?? found.name;
}

interface MutableBattleAcc {
  readonly battle: CampaignBattleKey;
  readonly unitId: string;
  completed: boolean;
  survived: boolean;
  endStrength: number;
  outcome: Outcome | null;
  matchEndedEventIndex: number | null;
  strikesMade: number;
  damageDealt: number;
  damageTaken: number;
  enemiesRouted: number;
  capturePointsApplied: number;
  capturedObjective: boolean;
  fellRound: number | null;
  fellEventIndex: number | null;
  felledByUnitId: string | null;
  felledByName: string | null;
}

interface MutableRecordAcc {
  readonly regimentId: string;
  readonly battles: MutableBattleAcc[];
  readonly deeds: ServiceDeed[];
}

function ensureRecord(map: Map<string, MutableRecordAcc>, regimentId: string): MutableRecordAcc {
  let rec = map.get(regimentId);
  if (!rec) {
    rec = { regimentId, battles: [], deeds: [] };
    map.set(regimentId, rec);
  }
  return rec;
}

function accumulateBattle(
  records: Map<string, MutableRecordAcc>,
  battle: CampaignBattleKey,
  runtime: CampaignBattleRuntime,
  unitToRegiment: ReadonlyMap<string, string>,
) {
  const label = battleLabel(battle);
  const objectiveLabel = runtime.scenario.terrainTypes.tower.label;
  const battleAccByRegiment = new Map<string, MutableBattleAcc>();

  for (const [unitId, regimentId] of unitToRegiment.entries()) {
    const rec = ensureRecord(records, regimentId);
    const liveUnit = runtime.state.units.find((u) => u.id === unitId);
    const endStrength = liveUnit?.strength ?? 0;
    const acc: MutableBattleAcc = {
      battle,
      unitId,
      completed: false,
      survived: endStrength > 0,
      endStrength,
      outcome: null,
      matchEndedEventIndex: null,
      strikesMade: 0,
      damageDealt: 0,
      damageTaken: 0,
      enemiesRouted: 0,
      capturePointsApplied: 0,
      capturedObjective: false,
      fellRound: null,
      fellEventIndex: null,
      felledByUnitId: null,
      felledByName: null,
    };
    rec.battles.push(acc);
    battleAccByRegiment.set(regimentId, acc);
  }

  let round = 1;
  for (const [eventIndex, event] of runtime.events.entries()) {
    if (event.type === "turn_ended") {
      if (event.nextRound !== null) round = event.nextRound;
      continue;
    }

    if (event.type === "strike") {
      const attackerReg = unitToRegiment.get(event.attackerId);
      if (attackerReg) {
        const rec = records.get(attackerReg)!;
        const acc = battleAccByRegiment.get(attackerReg)!;
        acc.strikesMade += 1;
        acc.damageDealt += event.loss;
        if (event.loss > 0) {
          const targetName = unitDisplayName(runtime.scenario, event.targetUnitId);
          if (event.targetRemaining === 0) {
            acc.enemiesRouted += 1;
            const kind: ServiceEventKind = "enemy_routed";
            const via = event.retaliation ? " on counterattack" : "";
            rec.deeds.push(
              Object.freeze({
                id: `${battle}:${eventIndex}:${attackerReg}:${kind}`,
                battle,
                round,
                eventIndex,
                eventType: event.type,
                kind,
                regimentId: attackerReg,
                unitId: event.attackerId,
                targetUnitId: event.targetUnitId,
                targetName,
                amount: event.loss,
                summary: `${label} R${round}: Routed ${targetName} (${event.targetUnitId}) for ${event.loss} Strength${via}.`,
              }),
            );
          } else {
            const kind: ServiceEventKind = event.retaliation ? "retaliation_dealt" : "strike_dealt";
            const verb = event.retaliation ? "Counterattacked" : "Struck";
            rec.deeds.push(
              Object.freeze({
                id: `${battle}:${eventIndex}:${attackerReg}:${kind}`,
                battle,
                round,
                eventIndex,
                eventType: event.type,
                kind,
                regimentId: attackerReg,
                unitId: event.attackerId,
                targetUnitId: event.targetUnitId,
                targetName,
                amount: event.loss,
                summary: `${label} R${round}: ${verb} ${targetName} (${event.targetUnitId}) for ${event.loss} Strength.`,
              }),
            );
          }
        }
      }

      const targetReg = unitToRegiment.get(event.targetUnitId);
      if (targetReg) {
        const rec = records.get(targetReg)!;
        const acc = battleAccByRegiment.get(targetReg)!;
        acc.damageTaken += event.loss;
        const attackerName = unitDisplayName(runtime.scenario, event.attackerId);
        if (event.targetRemaining === 0) {
          acc.survived = false;
          acc.endStrength = 0;
          acc.fellRound = round;
          acc.fellEventIndex = eventIndex;
          acc.felledByUnitId = event.attackerId;
          acc.felledByName = attackerName;
          const kind: ServiceEventKind = "fell_in_battle";
          rec.deeds.push(
            Object.freeze({
              id: `${battle}:${eventIndex}:${targetReg}:${kind}`,
              battle,
              round,
              eventIndex,
              eventType: event.type,
              kind,
              regimentId: targetReg,
              unitId: event.targetUnitId,
              attackerUnitId: event.attackerId,
              attackerName,
              amount: event.loss,
              summary: `${label} R${round}: Fell to ${attackerName} (${event.attackerId}, −${event.loss} Strength).`,
            }),
          );
        } else if (event.loss > 0) {
          const kind: ServiceEventKind = "damage_taken";
          rec.deeds.push(
            Object.freeze({
              id: `${battle}:${eventIndex}:${targetReg}:${kind}`,
              battle,
              round,
              eventIndex,
              eventType: event.type,
              kind,
              regimentId: targetReg,
              unitId: event.targetUnitId,
              attackerUnitId: event.attackerId,
              attackerName,
              amount: event.loss,
              summary: `${label} R${round}: Took ${event.loss} Strength loss from ${attackerName} (${event.attackerId}).`,
            }),
          );
        }
      }
      continue;
    }

    if (event.type === "tower_captured_progress") {
      const capReg = unitToRegiment.get(event.unitId);
      if (capReg) {
        const rec = records.get(capReg)!;
        const acc = battleAccByRegiment.get(capReg)!;
        acc.capturePointsApplied += event.strength;
        if (event.remainingPoints === 0) acc.capturedObjective = true;
        const kind: ServiceEventKind = "objective_capture";
        const detail =
          event.remainingPoints === 0
            ? `${label} R${round}: Captured ${objectiveLabel} (${event.strength} CP).`
            : `${label} R${round}: Pressed ${objectiveLabel} (−${event.strength} CP, ${event.remainingPoints} left).`;
        rec.deeds.push(
          Object.freeze({
            id: `${battle}:${eventIndex}:${capReg}:${kind}`,
            battle,
            round,
            eventIndex,
            eventType: event.type,
            kind,
            regimentId: capReg,
            unitId: event.unitId,
            amount: event.strength,
            remainingPoints: event.remainingPoints,
            summary: detail,
          }),
        );
      }
      continue;
    }

    if (event.type === "match_ended") {
      const playerWon = event.outcome.winner === runtime.scenario.soloSide;
      for (const [unitId, regimentId] of unitToRegiment.entries()) {
        const rec = records.get(regimentId)!;
        const acc = battleAccByRegiment.get(regimentId)!;
        acc.completed = true;
        acc.outcome = event.outcome;
        acc.matchEndedEventIndex = eventIndex;
        const kind: ServiceEventKind = "battle_result";
        const resultText = acc.survived
          ? `${label} R${round}: Survived ${playerWon ? "victory" : "defeat"} at ${acc.endStrength} Strength.`
          : `${label} R${round}: Lost during ${label} (${playerWon ? "army prevailed" : "army driven back"}).`;
        rec.deeds.push(
          Object.freeze({
            id: `${battle}:${eventIndex}:${regimentId}:${kind}`,
            battle,
            round,
            eventIndex,
            eventType: event.type,
            kind,
            regimentId,
            unitId,
            amount: acc.endStrength,
            summary: resultText,
          }),
        );
      }
    }
  }
}

// Pure event-sourced derivation: every entry traces 1-to-1 to accepted run events.
// Replacements, fresh arrivals, and reserves start with clean battle ledgers and never inherit fallen history.
export function deriveCampaignServiceHistory(
  run: CampaignRun,
  manifest: CampaignOfficerManifest = campaignOfficers,
  expedition?: ExpeditionHistoryInput | null,
): CampaignServiceHistory {
  const records = new Map<string, MutableRecordAcc>();
  const order: string[] = [];
  const reserveOfficers = new Map<string, CompanyOfficer>();
  const trackOrder = (regimentId: string) => {
    if (!order.includes(regimentId)) order.push(regimentId);
    ensureRecord(records, regimentId);
  };

  // Battle 1: Red Gorge (blue garrison: G1, G2, WB)
  const rgMap = new Map<string, string>();
  for (const [unitId, regimentId] of Object.entries(RED_GORGE_REGIMENT_BY_UNIT)) {
    rgMap.set(unitId, regimentId);
  }
  for (const regId of RED_GORGE_ORDER) trackOrder(regId);
  accumulateBattle(records, "red_gorge", run.redGorge, rgMap);

  // Register muster arrivals / replacements (zero Red Gorge events attached to them)
  if (run.muster) {
    for (const entry of run.muster.roster) {
      trackOrder(entry.regimentId);
    }
  }

  // Battle 2: Twin Fords (only deployed companies participate; fallen Red Gorge companies do not)
  if (run.deployment && run.twinFords) {
    const tfMap = new Map<string, string>();
    for (const company of run.deployment.companies) {
      trackOrder(company.regimentId);
      tfMap.set(company.unitId, company.regimentId);
    }
    accumulateBattle(records, "twin_fords", run.twinFords, tfMap);
  }

  // Chapter 3: The Stone Gate (Wave 1 assault) & optional Gate Keep Counter-Wave (Wave 2 + Reserve Relief)
  if (expedition) {
    for (const entry of expedition.baseMuster) {
      trackOrder(entry.regimentId);
    }
    if (expedition.stoneGate) {
      const sgMap = new Map<string, string>();
      for (const entry of expedition.baseMuster) {
        sgMap.set(entry.unitId, entry.regimentId);
      }
      accumulateBattle(records, "stone_gate", expedition.stoneGate, sgMap);
    }
    const wave = expedition.waveEncounter;
    if (wave && wave.wave2Scenario && wave.wave2State) {
      for (const reserve of wave.reservePool) {
        const parts = reserve.officerName.trim().split(/\s+/);
        const shortName = parts.at(-1) ?? reserve.officerName;
        const rank = parts.length > 1 ? parts[0]! : "Cmdr.";
        const fullName = parts.length > 1 ? parts.slice(1).join(" ") : reserve.officerName;
        reserveOfficers.set(
          reserve.regimentId,
          Object.freeze<CompanyOfficer>({
            regimentId: reserve.regimentId,
            officerId: `officer-${reserve.regimentId}`,
            name: fullName,
            rank,
            displayName: reserve.officerName,
            shortName,
            portraitId: reserve.role === "battery" ? "replacement-battery" : "replacement-guard",
            isReplacement: false,
            replacesRegimentId: null,
            roleNote: `${reserve.name} (Reserve Relief detachment).`,
          }),
        );
      }
      const w2Map = new Map<string, string>();
      for (const entry of wave.wave2Roster) {
        trackOrder(entry.regimentId);
        w2Map.set(entry.unitId, entry.regimentId);
      }
      const w2Runtime: CampaignBattleRuntime = Object.freeze({
        scenario: wave.wave2Scenario,
        seed: wave.wave2State.seed,
        state: wave.wave2State,
        commands: Object.freeze([]),
        events: wave.wave2Events,
      });
      accumulateBattle(records, "stone_gate_wave2", w2Runtime, w2Map);
    }

    // Chapter 4: The Ashen Causeway (persistent survivors + clean replacements)
    if (expedition.chapter4Muster) {
      for (const entry of expedition.chapter4Muster) {
        trackOrder(entry.regimentId);
      }
      if (expedition.ashenCauseway) {
        const acMap = new Map<string, string>();
        for (const entry of expedition.chapter4Muster) {
          acMap.set(entry.unitId, entry.regimentId);
        }
        accumulateBattle(records, "ashen_causeway", expedition.ashenCauseway, acMap);
      }
    }
  }

  const recordsByRegiment: Record<string, CompanyServiceRecord> = {};
  const orderedRecords: CompanyServiceRecord[] = [];

  for (const regimentId of order) {
    const acc = records.get(regimentId)!;
    const officer = resolveCompanyOfficer(regimentId, manifest) ?? reserveOfficers.get(regimentId) ?? null;
    const frozenBattles = Object.freeze(acc.battles.map((b) => Object.freeze({ ...b })));
    const frozenDeeds = Object.freeze([...acc.deeds]);

    let strikesMade = 0;
    let damageDealt = 0;
    let damageTaken = 0;
    let enemiesRouted = 0;
    let capturePointsApplied = 0;
    let battlesSurvived = 0;
    let fellInBattle = false;

    for (const b of frozenBattles) {
      strikesMade += b.strikesMade;
      damageDealt += b.damageDealt;
      damageTaken += b.damageTaken;
      enemiesRouted += b.enemiesRouted;
      capturePointsApplied += b.capturePointsApplied;
      if (b.completed && b.survived) battlesSurvived += 1;
      if (b.fellEventIndex !== null) fellInBattle = true;
    }

    const record: CompanyServiceRecord = Object.freeze({
      regimentId,
      officer,
      isReplacement: officer?.isReplacement ?? regimentId.endsWith("-replacement"),
      replacesRegimentId: officer?.replacesRegimentId ?? null,
      battles: frozenBattles,
      deeds: frozenDeeds,
      totals: Object.freeze({
        strikesMade,
        damageDealt,
        damageTaken,
        enemiesRouted,
        capturePointsApplied,
        battlesFought: frozenBattles.length,
        battlesSurvived,
        fellInBattle,
      }),
    });
    recordsByRegiment[regimentId] = record;
    orderedRecords.push(record);
  }

  return Object.freeze({
    recordsByRegiment: Object.freeze(recordsByRegiment),
    orderedRecords: Object.freeze(orderedRecords),
  });
}

export function selectHighlightDeeds(record: CompanyServiceRecord | null | undefined, maxCount = 4): readonly ServiceDeed[] {
  if (!record || record.deeds.length === 0) return Object.freeze([]);
  const priority = record.deeds.filter(
    (d) =>
      d.kind === "enemy_routed" ||
      d.kind === "objective_capture" ||
      d.kind === "fell_in_battle" ||
      d.kind === "battle_result",
  );
  const chosen = priority.length > 0 ? priority : record.deeds;
  return Object.freeze(chosen.slice(-maxCount));
}
