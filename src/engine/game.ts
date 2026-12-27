import { forecastStrike, resolveAttack, validateAttack } from "./combat";
import type { CombatForecast } from "./combat";
import { validatePath } from "./movement";
import { validateBridgeImprint, validateConduct, validateFracture, validateShelter } from "./resonance";
import type {
  AttackCommand,
  BridgeImprint,
  Command,
  CommandResult,
  ConductCommand,
  FractureCommand,
  GameEvent,
  GameState,
  ImprintBridgeCommand,
  ResonanceResource,
  Scenario,
  ShelterCommand,
  Side,
  Unit,
} from "./types";
import { evaluateVictory } from "./victory";

function simulateBridgeEntry(
  scenario: Scenario,
  state: GameState,
  unit: Unit,
  path: readonly string[],
): {
  readonly unit: Unit;
  readonly bridgeImprints: readonly BridgeImprint[] | undefined;
  readonly triggered: readonly Extract<GameEvent, { readonly type: "bridge_imprint_triggered" }>[];
} {
  if (!scenario.resonance?.rules.bridgeMemory?.enabled || path.length <= 1 || !state.bridgeImprints?.length) {
    return { unit, bridgeImprints: state.bridgeImprints, triggered: [] };
  }
  let current = unit;
  let remaining = [...state.bridgeImprints];
  const triggered: Extract<GameEvent, { readonly type: "bridge_imprint_triggered" }>[] = [];
  for (let i = 1; i < path.length; i++) {
    const stepHex = path[i]!;
    const idx = remaining.findIndex((entry) => entry.hex === stepHex);
    if (idx === -1) continue;
    const imprint = remaining[idx]!;
    remaining.splice(idx, 1);
    const wardGranted = !current.ward;
    if (wardGranted) {
      current = Object.freeze({
        ...current,
        ward: Object.freeze({ stars: imprint.stars, expiresOnSide: current.side }),
      });
    }
    triggered.push({
      type: "bridge_imprint_triggered",
      hex: imprint.hex,
      unitId: current.id,
      wardGranted,
      wardStars: imprint.stars,
    });
  }
  return {
    unit: current,
    bridgeImprints: triggered.length ? Object.freeze(remaining) : state.bridgeImprints,
    triggered,
  };
}

function prepareAction(scenario: Scenario, state: GameState, command: Exclude<Command, { type: "end_turn" }>) {
  if (state.outcome) return { ok: false, error: "The match has ended" } as const;
  const unit = state.units.find((entry) => entry.id === command.unitId);
  if (!unit) return { ok: false, error: `Unknown regiment ${command.unitId}` } as const;
  if (unit.side !== state.activeSide) return { ok: false, error: "This regiment's side is inactive" } as const;
  if (unit.acted) return { ok: false, error: "This regiment has already acted" } as const;
  const move = validatePath(scenario, state, unit, command.path);
  if (!move.ok) return move;
  const movedUnit: Unit = { ...unit, hex: move.destination };
  const entry = simulateBridgeEntry(scenario, state, movedUnit, command.path);
  return {
    ok: true,
    unit: entry.unit,
    bridgeImprints: entry.bridgeImprints,
    bridgeEvents: entry.triggered,
  } as const;
}

export function forecastAttack(
  scenario: Scenario,
  state: GameState,
  command: AttackCommand | FractureCommand,
): { readonly ok: true; readonly forecast: CombatForecast } | { readonly ok: false; readonly error: string } {
  const plan = prepareAction(scenario, state, command);
  if (!plan.ok) return plan;
  if (command.action === "fracture") {
    const valid = validateFracture(
      scenario,
      state,
      plan.unit,
      command.targetUnitId,
      command.path.length > 1,
      command.payment,
    );
    if (!valid.ok) return valid;
    return {
      ok: true,
      forecast: forecastStrike(scenario, state.units, plan.unit, valid.target, {
        ignoredStars: valid.ignoredStars,
        isFracture: true,
        resourceSpent: valid.resourceSpent,
        includeOrdinaryComparison: true,
      }),
    };
  }
  const target = validateAttack(scenario, state.units, plan.unit, command.targetUnitId, command.path.length > 1);
  if (!target.ok) return target;
  return { ok: true, forecast: forecastStrike(scenario, state.units, plan.unit, target.target) };
}

export function forecastShelter(
  scenario: Scenario,
  state: GameState,
  command: ShelterCommand,
):
  | { readonly ok: true; readonly resourceSpent: ResonanceResource; readonly wardStars: number; readonly targetUnitId: string }
  | { readonly ok: false; readonly error: string } {
  const plan = prepareAction(scenario, state, command);
  if (!plan.ok) return plan;
  const valid = validateShelter(
    scenario,
    state,
    plan.unit,
    command.targetUnitId,
    command.path.length > 1,
    command.payment,
  );
  if (!valid.ok) return valid;
  return {
    ok: true,
    resourceSpent: valid.resourceSpent,
    wardStars: valid.wardStars,
    targetUnitId: valid.target.id,
  };
}

export function forecastBridgeImprint(
  scenario: Scenario,
  state: GameState,
  command: ImprintBridgeCommand,
):
  | { readonly ok: true; readonly hex: string; readonly wardStars: number; readonly expiresAfterCasterTurns: number }
  | { readonly ok: false; readonly error: string } {
  const plan = prepareAction(scenario, state, command);
  if (!plan.ok) return plan;
  const nextState = plan.bridgeImprints !== state.bridgeImprints
    ? { ...state, bridgeImprints: plan.bridgeImprints }
    : state;
  return validateBridgeImprint(scenario, nextState, plan.unit);
}

export function forecastConduct(
  scenario: Scenario,
  state: GameState,
  command: ConductCommand,
):
  | {
      readonly ok: true;
      readonly healed: number;
      readonly newStrength: number;
      readonly recipientIds: readonly string[];
      readonly auraStars: number;
    }
  | { readonly ok: false; readonly error: string } {
  const plan = prepareAction(scenario, state, command);
  if (!plan.ok) return plan;
  return validateConduct(scenario, state, plan.unit, command.path.length > 1);
}

function spendQuartz(state: GameState, side: Side, resource: ResonanceResource): Readonly<Record<Side, number>> | undefined {
  if (!state.quartz) return undefined;
  if (resource !== "quartz") return state.quartz;
  return Object.freeze({ ...state.quartz, [side]: state.quartz[side] - 1 });
}

function withReadiness(scenario: Scenario, unit: Unit, stationaryWait: boolean): Unit {
  const variant = scenario.resonance;
  if (!variant || unit.readiness === null || unit.readiness === undefined) return unit;
  if (stationaryWait && variant.rules.stationaryWaitSetsTuned) {
    return { ...unit, readiness: "tuned" };
  }
  if (unit.readiness === "scattered") {
    return { ...unit, readiness: "neutral" };
  }
  return unit;
}

function withActivation(units: readonly Unit[], active: Unit): readonly Unit[] {
  return Object.freeze(units.map((unit) =>
    unit.id === active.id ? Object.freeze({ ...active, acted: true }) : unit,
  ));
}

function resetTower(state: GameState, events: GameEvent[]): GameState {
  events.push({ type: "tower_reset", remainingPoints: state.tower.maxPoints });
  return {
    ...state,
    tower: Object.freeze({ ...state.tower, remainingPoints: state.tower.maxPoints, capturerUnitId: null }),
  };
}

function finish(scenario: Scenario, state: GameState, events: GameEvent[], deadline = false): CommandResult {
  if (state.tower.capturerUnitId && !state.units.some((unit) =>
    unit.id === state.tower.capturerUnitId && unit.hex === state.tower.hex && unit.strength > 0,
  )) {
    state = resetTower(state, events);
  }
  const outcome = evaluateVictory(scenario, state, deadline);
  if (outcome) events.push({ type: "match_ended", outcome: Object.freeze(outcome) });
  return {
    ok: true,
    state: Object.freeze({ ...state, outcome, commandCount: state.commandCount + 1 }),
    events,
  };
}

export function applyCommand(scenario: Scenario, state: GameState, command: Command): CommandResult {
  if (state.outcome) return { ok: false, error: "The match has ended" };
  if (command.type === "end_turn") {
    const deadline = state.activeSide === "defender" && state.round >= scenario.rules.maxRounds;
    if (deadline) {
      return finish(scenario, state, [{
        type: "turn_ended", side: state.activeSide, round: state.round, nextSide: null, nextRound: null,
      }], true);
    }
    const nextSide: Side = state.activeSide === "attacker" ? "defender" : "attacker";
    const nextRound = nextSide === scenario.rules.firstSide ? state.round + 1 : state.round;
    const turnEvents: GameEvent[] = [];
    const expireSide = scenario.resonance?.rules.wardExpiresAtStartOfCastingSideTurn ? nextSide : null;
    const units = Object.freeze(state.units.map((unit) => {
      const resetActed = unit.side === nextSide && unit.acted;
      const expireWard = Boolean(expireSide && unit.ward?.expiresOnSide === expireSide);
      const expireAura = Boolean(unit.conductorAura?.expiresOnSide === nextSide);
      if (expireWard) turnEvents.push({ type: "ward_expired", unitId: unit.id });
      if (expireAura) turnEvents.push({ type: "conductor_aura_expired", unitId: unit.id });
      if (!resetActed && !expireWard && !expireAura) return unit;
      return Object.freeze({
        ...unit,
        ...(resetActed ? { acted: false } : {}),
        ...(expireWard ? { ward: null } : {}),
        ...(expireAura ? { conductorAura: null } : {}),
      });
    }));
    let bridgeImprints = state.bridgeImprints;
    if (bridgeImprints && bridgeImprints.length > 0) {
      const kept: BridgeImprint[] = [];
      let changed = false;
      for (const imprint of bridgeImprints) {
        if (imprint.casterSide === nextSide) {
          changed = true;
          const remaining = imprint.turnsRemaining - 1;
          if (remaining <= 0) {
            turnEvents.push({ type: "bridge_imprint_expired", hex: imprint.hex });
          } else {
            kept.push(Object.freeze({ ...imprint, turnsRemaining: remaining }));
          }
        } else {
          kept.push(imprint);
        }
      }
      if (changed) bridgeImprints = Object.freeze(kept);
    }
    turnEvents.push({ type: "turn_ended", side: state.activeSide, round: state.round, nextSide, nextRound });
    return finish(scenario, {
      ...state,
      ...(bridgeImprints !== undefined ? { bridgeImprints } : {}),
      activeSide: nextSide,
      round: nextRound,
      units,
    }, turnEvents);
  }

  if (command.type !== "unit_action" ||
      (command.action !== "wait" && command.action !== "attack" && command.action !== "capture" &&
       command.action !== "shelter" && command.action !== "fracture" &&
       command.action !== "imprint_bridge" && command.action !== "conduct")) {
    return { ok: false, error: "Unsupported command" };
  }
  const plan = prepareAction(scenario, state, command);
  if (!plan.ok) return plan;
  const { unit } = plan;
  const events: GameEvent[] = [...plan.bridgeEvents];
  if (plan.bridgeImprints !== state.bridgeImprints) {
    state = { ...state, bridgeImprints: plan.bridgeImprints };
  }
  const originalTower = state.tower;
  if (originalTower.capturerUnitId === unit.id && command.path.some((hex) => hex !== originalTower.hex)) {
    state = resetTower(state, events);
  }

  if (command.action === "attack") {
    const target = validateAttack(scenario, state.units, unit, command.targetUnitId, command.path.length > 1);
    if (!target.ok) return target;
    const resolved = resolveAttack(scenario, state, unit, target.target);
    events.push(
      { type: "unit_attacked", unitId: unit.id, targetUnitId: command.targetUnitId, path: [...command.path] },
      ...resolved.strikes,
    );
    return finish(scenario, { ...state, units: resolved.units, rngState: resolved.rngState }, events);
  }

  if (command.action === "fracture") {
    const valid = validateFracture(
      scenario,
      state,
      unit,
      command.targetUnitId,
      command.path.length > 1,
      command.payment,
    );
    if (!valid.ok) return valid;
    const resolved = resolveAttack(scenario, state, unit, valid.target, {
      ignoredStars: valid.ignoredStars,
      isFracture: true,
      resourceSpent: valid.resourceSpent,
    });
    const quartz = spendQuartz(state, unit.side, valid.resourceSpent);
    events.push(
      {
        type: "unit_fractured",
        unitId: unit.id,
        targetUnitId: valid.target.id,
        path: [...command.path],
        resourceSpent: valid.resourceSpent,
        ignoredStars: valid.ignoredStars,
      },
      ...resolved.strikes,
    );
    return finish(
      scenario,
      { ...state, ...(quartz ? { quartz } : {}), units: resolved.units, rngState: resolved.rngState },
      events,
    );
  }

  if (command.action === "shelter") {
    const valid = validateShelter(
      scenario,
      state,
      unit,
      command.targetUnitId,
      command.path.length > 1,
      command.payment,
    );
    if (!valid.ok) return valid;
    const ward = Object.freeze({ stars: valid.wardStars, expiresOnSide: unit.side });
    const units = Object.freeze(state.units.map((entry) => {
      if (entry.id === unit.id && entry.id === valid.target.id) {
        return Object.freeze({ ...unit, acted: true, readiness: "neutral" as const, ward });
      }
      if (entry.id === unit.id) {
        return Object.freeze({ ...unit, acted: true, readiness: "neutral" as const });
      }
      if (entry.id === valid.target.id) {
        return Object.freeze({ ...entry, ward });
      }
      return entry;
    }));
    const quartz = spendQuartz(state, unit.side, valid.resourceSpent);
    events.push({
      type: "unit_sheltered",
      unitId: unit.id,
      targetUnitId: valid.target.id,
      path: [...command.path],
      resourceSpent: valid.resourceSpent,
      wardStars: valid.wardStars,
    });
    return finish(scenario, { ...state, ...(quartz ? { quartz } : {}), units }, events);
  }

  if (command.action === "imprint_bridge") {
    const valid = validateBridgeImprint(scenario, state, unit);
    if (!valid.ok) return valid;
    const units = Object.freeze(state.units.map((entry) =>
      entry.id === unit.id
        ? Object.freeze({ ...unit, acted: true, readiness: "neutral" as const })
        : entry,
    ));
    const imprint: BridgeImprint = Object.freeze({
      hex: valid.hex,
      stars: valid.wardStars,
      casterSide: unit.side,
      turnsRemaining: valid.expiresAfterCasterTurns,
    });
    const bridgeImprints = Object.freeze([...(state.bridgeImprints ?? []), imprint]);
    events.push({
      type: "bridge_imprinted",
      unitId: unit.id,
      hex: valid.hex,
      path: [...command.path],
      wardStars: valid.wardStars,
    });
    return finish(scenario, { ...state, units, bridgeImprints }, events);
  }

  if (command.action === "conduct") {
    const valid = validateConduct(scenario, state, unit, command.path.length > 1);
    if (!valid.ok) return valid;
    const recipients = new Set(valid.recipientIds);
    const aura = Object.freeze({ stars: valid.auraStars, expiresOnSide: unit.side });
    const units = Object.freeze(state.units.map((entry) => {
      if (entry.id === unit.id) {
        return Object.freeze({
          ...unit,
          strength: valid.newStrength,
          acted: true,
          conductor: Object.freeze({ pips: 0, maxPips: unit.conductor!.maxPips }),
        });
      }
      if (recipients.has(entry.id)) {
        return Object.freeze({ ...entry, conductorAura: aura });
      }
      return entry;
    }));
    events.push({
      type: "unit_conducted",
      unitId: unit.id,
      path: [...command.path],
      healed: valid.healed,
      newStrength: valid.newStrength,
      recipientIds: valid.recipientIds,
      auraStars: valid.auraStars,
    });
    return finish(scenario, { ...state, units }, events);
  }

  if (command.action === "capture") {
    if (unit.side !== "attacker" || unit.role !== "infantry" ||
        !scenario.roles[unit.role].canCapture || unit.hex !== state.tower.hex) {
      return { ok: false, error: "Only attacking infantry on the Tower can capture it" };
    }
    const units = withActivation(state.units, withReadiness(scenario, unit, false));
    const remainingPoints = Math.max(0, state.tower.remainingPoints - unit.strength);
    events.push({
      type: "tower_captured_progress", unitId: unit.id, path: [...command.path], strength: unit.strength, remainingPoints,
    });
    return finish(scenario, {
      ...state,
      units,
      tower: Object.freeze({ ...state.tower, remainingPoints, capturerUnitId: unit.id }),
    }, events);
  }
  const units = withActivation(state.units, withReadiness(scenario, unit, command.path.length === 1));
  events.push({ type: "unit_waited", unitId: unit.id, path: [...command.path] });
  return finish(scenario, { ...state, units }, events);
}
