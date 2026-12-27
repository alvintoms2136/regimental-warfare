import type { MatchAnalytics } from "../engine/analytics";
import type { Side } from "../engine/types";

function signed(value: number): string {
  const rounded = Math.abs(value) < 0.05 ? 0 : Number(value.toFixed(1));
  if (rounded > 0) return `+${rounded.toFixed(1)}`;
  if (rounded < 0) return rounded.toFixed(1);
  return "0.0";
}

function shortUnitName(name: string): string {
  return name.split(" (")[0] ?? name;
}

export function MatchAnalyticsView({
  analytics,
  compact = false,
}: {
  analytics: MatchAnalytics;
  compact?: boolean;
}) {
  const hasResonance = analytics.variantId !== null;
  const maxRoundStr = Math.max(
    1,
    ...analytics.rounds.map((r) => Math.max(r.attackerStrength, r.defenderStrength)),
  );

  return (
    <div
      className={`analytics-panel${compact ? " analytics-compact" : ""}`}
      data-testid="match-analytics"
      data-orders-analyzed={analytics.ordersAnalyzed}
    >
      <div className="analytics-side-grid">
        {(["attacker", "defender"] as const).map((side: Side) => {
          const s = analytics.sides[side];
          const label = side === "attacker" ? "Attackers" : "Defenders";
          const resonanceActions = s.sheltersCast + s.fracturesCast + s.bridgesImprinted + s.conductsCast;
          return (
            <div key={side} className="analytics-side-card" data-testid={`analytics-side-${side}`}>
              <div className="eyebrow">
                {label} · {s.survivingUnits}/{s.totalUnits} surviving ({s.endingStrength}/{s.startingStrength} Str)
              </div>
              <dl className="analytics-stats">
                <div>
                  <dt>Damage dealt</dt>
                  <dd data-testid={`analytics-${side}-damage`}>
                    <strong>{s.damageDealt}</strong>{" "}
                    <small>(EV {s.expectedDamageDealt.toFixed(1)}, {signed(s.damageLuck)})</small>
                  </dd>
                </div>
                <div>
                  <dt>Dice hits</dt>
                  <dd>
                    <strong>{s.rolledHits}</strong>/{s.diceRolled}{" "}
                    <small>(EV {s.expectedHits.toFixed(1)}, {signed(s.hitsLuck)})</small>
                  </dd>
                </div>
                <div>
                  <dt>Mitigation saved</dt>
                  <dd>
                    <strong>{s.mitigationSaved}</strong> Str{" "}
                    <small>
                      ({s.coverStarsMitigated}★ def{hasResonance ? ` · ${s.resonanceStarsMitigated}★ Res` : ""})
                    </small>
                  </dd>
                </div>
                <div>
                  <dt>Routs &amp; Objective</dt>
                  <dd>
                    <strong>{s.kills}</strong> {s.kills === 1 ? "rout" : "routs"}
                    {s.capturePointsApplied > 0 ? ` · ${s.capturePointsApplied} CP` : ""}
                    {s.healingDone > 0 ? ` · +${s.healingDone} healed` : ""}
                    {hasResonance && resonanceActions > 0 ? ` · ${resonanceActions} workings` : ""}
                  </dd>
                </div>
              </dl>
            </div>
          );
        })}
      </div>

      <div className="analytics-rounds" data-testid="analytics-rounds">
        <div className="eyebrow">Round Progression ({analytics.rounds.length} {analytics.rounds.length === 1 ? "round" : "rounds"})</div>
        <div className="analytics-round-list">
          {analytics.rounds.map((r) => (
            <div key={r.round} className="analytics-round-row">
              <span className="analytics-round-label">R{r.round}</span>
              <div className="analytics-bars" aria-label={`Round ${r.round}: Attackers ${r.attackerStrength} Strength, Defenders ${r.defenderStrength} Strength, Objective ${r.towerRemainingPoints} of ${r.towerMaxPoints} capture points`}>
                <span
                  className="analytics-bar analytics-bar-atk"
                  style={{ width: `${Math.round((r.attackerStrength / maxRoundStr) * 100)}%` }}
                  title={`Attackers: ${r.attackerStrength} Str (${r.attackerUnits} units)`}
                />
                <span
                  className="analytics-bar analytics-bar-def"
                  style={{ width: `${Math.round((r.defenderStrength / maxRoundStr) * 100)}%` }}
                  title={`Defenders: ${r.defenderStrength} Str (${r.defenderUnits} units)`}
                />
              </div>
              <small className="analytics-round-numbers">
                A {r.attackerStrength} · D {r.defenderStrength} · CP {r.towerRemainingPoints}/{r.towerMaxPoints}
              </small>
            </div>
          ))}
        </div>
      </div>

      <div className="muster-table-wrap" data-testid="analytics-regiments">
        <table className="muster-table analytics-table">
          <thead>
            <tr>
              <th scope="col">Regiment</th>
              <th scope="col">Str</th>
              <th scope="col">Dealt (EV)</th>
              <th scope="col">Taken / Mit</th>
              <th scope="col">Hits</th>
              <th scope="col">Routs</th>
            </tr>
          </thead>
          <tbody>
            {analytics.regiments.map((reg) => (
              <tr key={reg.unitId} data-analytics-unit={reg.unitId} data-side={reg.side}>
                <td>
                  <strong>{reg.unitId}</strong> {shortUnitName(reg.name)}
                </td>
                <td>{reg.startingStrength}→{reg.endingStrength}</td>
                <td>
                  {reg.damageDealt} <small>({reg.expectedDamageDealt.toFixed(1)})</small>
                </td>
                <td>
                  {reg.damageTaken} / {reg.mitigationSaved}
                </td>
                <td>
                  {reg.rolledHits}/{reg.diceRolled}
                </td>
                <td>{reg.kills}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
