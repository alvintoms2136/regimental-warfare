import { useState } from "react";
import type { CombatForecast } from "../engine/combat";
import { forecastAttack, forecastBridgeImprint, forecastConduct, forecastShelter } from "../engine/game";
import type {
  ConductCommand,
  FractureCommand,
  GameState,
  ImprintBridgeCommand,
  Scenario,
  ShelterCommand,
  Unit,
} from "../engine/types";

interface PreviewProps {
  scenario: Scenario;
  state: GameState;
  caster: Unit;
  path: readonly string[];
  commit: (order: ShelterCommand | FractureCommand | ImprintBridgeCommand | ConductCommand) => void;
}

function payment(resource: "quartz" | "tuning" | null) {
  return resource === "tuning" ? "Spend Tuning" : "Spend 1 Quartz";
}

function ShelterOrder({ scenario, state, caster, path, commit }: PreviewProps) {
  const [targetId, setTargetId] = useState(caster.id);
  const command: ShelterCommand = {
    type: "unit_action", action: "shelter", unitId: caster.id, targetUnitId: targetId, path,
  };
  const preview = forecastShelter(scenario, state, command);
  return <div className="working" data-testid="shelter-preview">
    <label>Shelter Chord
      <select value={targetId} aria-label="Shelter target" onChange={event => setTargetId(event.target.value)}>
        {state.units.filter(unit => unit.side === caster.side).map(unit =>
          <option value={unit.id} key={unit.id}>{unit.id} · {unit.id === caster.id ? `Self at ${path.at(-1)}` : unit.name}
            {unit.id !== caster.id && ` · ${unit.hex}`}{unit.ward && " · Warded"}
          </option>)}
      </select>
    </label>
    <p aria-live="polite" className={preview.ok ? "field-help" : "warning"} id="shelter-cost">
      {preview.ok
        ? <>{payment(preview.resourceSpent)} for a <b>+{preview.wardStars}★ Ward</b>. It expires on the next incoming roll, even at zero loss, or when your turn starts.</>
        : preview.error}
    </p>
    <button className="action-button cast" aria-describedby="shelter-cost" disabled={!preview.ok}
      onClick={() => commit(command)}>Cast Shelter Chord · {targetId}</button>
  </div>;
}

function BridgeMemoryOrder({ scenario, state, caster, path, commit }: PreviewProps) {
  const destination = path.at(-1)!;
  const command: ImprintBridgeCommand = {
    type: "unit_action", action: "imprint_bridge", unitId: caster.id, path,
  };
  const preview = forecastBridgeImprint(scenario, state, command);
  return <div className="working" data-testid="bridge-memory-preview">
    <div className="eyebrow">Bridge Memory · {destination}</div>
    <p aria-live="polite" className={preview.ok ? "field-help" : "warning"} id="bridge-memory-cost">
      {preview.ok
        ? <>Spend Tuning to imprint a public <b>+{preview.wardStars}★ Ward</b> into {destination}. The first regiment of either side to enter claims it (expires after {preview.expiresAfterCasterTurns} of your turns).</>
        : preview.error}
    </p>
    <button type="button" className="action-button cast" data-testid="imprint-bridge-btn"
      aria-describedby="bridge-memory-cost" disabled={!preview.ok}
      onClick={() => commit(command)}>Imprint Bridge Memory · {destination}</button>
  </div>;
}

function PaladinConductorOrder({ scenario, state, caster, path, commit }: PreviewProps) {
  const rules = scenario.resonance!.rules.paladinConductor!;
  const meter = caster.conductor!;
  const command: ConductCommand = {
    type: "unit_action", action: "conduct", unitId: caster.id, path,
  };
  const preview = forecastConduct(scenario, state, command);
  return <div className="working" data-testid="conductor-preview">
    <div className="eyebrow">
      Paladin Conductor · {meter.pips}/{meter.maxPips} pips · +{rules.passiveDefenseStars}★ passive
    </div>
    <div className="conductor-meter-bar" aria-label={`Conductor charge ${meter.pips} of ${meter.maxPips}`}>
      {Array.from({ length: meter.maxPips }, (_, idx) => (
        <span key={idx} className={idx < meter.pips ? "pip filled" : "pip"} />
      ))}
    </div>
    <p aria-live="polite" className={preview.ok ? "field-help" : "warning"} id="conductor-cost">
      {preview.ok
        ? <>Spend all {meter.maxPips} pips to restore <b>+{preview.healed} Strength</b> (to {preview.newStrength}) and grant <b>+{preview.auraStars}★</b> to{" "}
          {preview.recipientIds.length > 0 ? preview.recipientIds.join(", ") : "no allies within 2 hexes"} until your next turn.</>
        : preview.error}
    </p>
    <button type="button" className="action-button cast" data-testid="conduct-btn"
      aria-describedby="conductor-cost" disabled={!preview.ok}
      onClick={() => commit(command)}>Conduct Resonance</button>
  </div>;
}

const percent = (value: number) => `${Math.round(value * 100)}%`;

function ForecastTable({ ordinary, fracture, target }: {
  ordinary: CombatForecast;
  fracture?: CombatForecast;
  target: string;
}) {
  const rows: [string, string, (f: CombatForecast) => string][] = [
    ["Expected loss", "ev", f => f.expectedLoss.toFixed(2)],
    ["Damage range", "range", f => `${f.minLoss}–${f.maxLoss}`],
    ["Chance to wound", "wound", f => percent(f.chanceToDamage)],
    ["Kill chance", "kill", f => percent(f.killChance)],
    ["Cover / mitigation", "cover", f => `${f.effectiveStars}★ / ${f.mitigationPct}%`],
  ];
  if (ordinary.scatterChance !== null) rows.splice(4, 0, ["Scatter", "scatter", f => percent(f.scatterChance!)]);
  return <div className="working" data-testid="forecast-panel">
    <table>
      <caption>{target}</caption>
      <thead><tr><th scope="col">Forecast</th><th scope="col">Ordinary</th>{fracture && <th scope="col">Fracture</th>}</tr></thead>
      <tbody>{rows.map(([label, id, format]) => <tr key={id}>
        <th scope="row">{label}</th>
        <td data-testid={`forecast-${id}`}>{format(ordinary)}</td>
        {fracture && <td data-testid={`fracture-${id}`}>{format(fracture)}</td>}
      </tr>)}</tbody>
    </table>
    {ordinary.retaliation && <p className="field-help">If they survive, your expected loss is{" "}
      <b data-testid="forecast-retaliation">{ordinary.retaliation.expectedLoss.toFixed(2)}</b>.
      {ordinary.retaliation.bonusHits > 0 && ` Retaliation aura +${ordinary.retaliation.bonusHits} hit.`}</p>}
    {ordinary.bonusHits > 0 && <p className="field-help">Banner Aura +{ordinary.bonusHits} hit</p>}
    {ordinary.defenderWardConsumed && <p className="warning">Consumes the target’s Ward even at zero loss.</p>}
    {ordinary.attackerWardBurnedOnRetaliation && <p className="warning">Retaliation will burn your Ward even at zero loss.</p>}
  </div>;
}

export function ResonanceOrders({ scenario, state, caster, path, commit, target, forecast, locked, hasTargets }: PreviewProps & {
  target?: Unit;
  forecast?: CombatForecast;
  locked: boolean;
  hasTargets: boolean;
}) {
  const working = scenario.resonance!.rules.roleWorkings[caster.role].working;
  const battery = working === "fracture_note";
  const command: FractureCommand = {
    type: "unit_action", action: "fracture", unitId: caster.id, targetUnitId: target?.id ?? "", path,
  };
  // Before target selection the engine can already report movement or resource limits.
  const preview = battery ? forecastAttack(scenario, state, command) : null;
  const fracture = preview?.ok ? preview.forecast : undefined;
  const reason = preview && !preview.ok && (target || preview.error !== "Choose a living enemy target")
    ? preview.error
    : hasTargets ? "Select an outlined enemy to compare." : "No enemy in range.";
  return <>
    {forecast && target && <ForecastTable ordinary={fracture?.ordinaryComparison?.forecast ?? forecast}
      fracture={fracture} target={target.name} />}
    {battery && <div className="fracture-order">
      <p id="fracture-cost" className={fracture ? "field-help" : "warning"} aria-live="polite">
        {fracture ? `${payment(fracture.resourceSpent)} · Ordinary attack is free.${locked ? "" : " Select this target to cast."}` : reason}
      </p>
      <button className="action-button cast" disabled={!locked || !fracture} aria-describedby="fracture-cost"
        onClick={() => commit(command)}>Cast Fracture Note{locked && target && ` · ${target.id}`}</button>
    </div>}
    {working === "shelter_chord" && !locked &&
      <ShelterOrder key={`${caster.id}-${path.at(-1)}`} {...{ scenario, state, caster, path, commit }} />}
    {working === "shelter_chord" && !locked && scenario.resonance?.rules.bridgeMemory?.enabled &&
      scenario.cellsById[path.at(-1)!]?.terrain === "bridge" &&
      <BridgeMemoryOrder key={`bridge-${caster.id}-${path.at(-1)}`} {...{ scenario, state, caster, path, commit }} />}
    {!locked && scenario.resonance?.rules.paladinConductor?.enabled && caster.conductor &&
      <PaladinConductorOrder key={`cond-${caster.id}-${path.at(-1)}`} {...{ scenario, state, caster, path, commit }} />}
  </>;
}
