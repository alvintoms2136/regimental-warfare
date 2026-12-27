import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildMatchupMatrix,
  buildResonanceCodexSummary,
  buildRoleTable,
  buildTerrainTable,
  computeCodexPreview,
} from "../engine/codex";
import { roleIds } from "../engine/types";
import type { RoleId, Scenario } from "../engine/types";
import { Icon } from "./Insignia";

type CodexTab = "calculator" | "roles" | "terrain" | "resonance";

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

const pct = (value: number) => `${Math.round(value * 100)}%`;

export function CodexDialog({ scenario }: { scenario: Scenario }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<CodexTab>("calculator");

  const [attackerRole, setAttackerRole] = useState<RoleId>("heavy");
  const [attackerStrength, setAttackerStrength] = useState<number>(10);
  const [bannerAura, setBannerAura] = useState<boolean>(false);
  const [defenderRole, setDefenderRole] = useState<RoleId>("infantry");
  const [defenderStrength, setDefenderStrength] = useState<number>(8);
  const [defenderTerrain, setDefenderTerrain] = useState<string>("woods");
  const [wardStars, setWardStars] = useState<number>(0);
  const [conductorAuraStars, setConductorAuraStars] = useState<number>(0);
  const [defenderIsPaladinHost, setDefenderIsPaladinHost] = useState<boolean>(false);
  const [ignoredStars, setIgnoredStars] = useState<number>(0);
  const [resonanceMode, setResonanceMode] = useState<boolean>(() => Boolean(scenario.resonance));

  const roles = useMemo(() => buildRoleTable(scenario), [scenario]);
  const matchups = useMemo(() => buildMatchupMatrix(scenario), [scenario]);
  const terrains = useMemo(() => buildTerrainTable(scenario), [scenario]);
  const resonanceSummary = useMemo(() => buildResonanceCodexSummary(), []);

  // Filter terrain options to passable ground for clarity (excluding impassable river in calculator dropdown, while Terrain tab lists all).
  const selectableTerrains = useMemo(
    () => terrains.filter((row) => Object.values(row.moveCost).some((cost) => cost !== null)),
    [terrains],
  );

  const preview = useMemo(
    () =>
      computeCodexPreview(scenario, {
        attackerRole,
        attackerStrength,
        bannerAura,
        defenderRole,
        defenderStrength,
        defenderTerrain,
        wardStars,
        conductorAuraStars,
        defenderIsPaladinHost,
        ignoredStars,
        resonanceMode,
      }),
    [
      scenario,
      attackerRole,
      attackerStrength,
      bannerAura,
      defenderRole,
      defenderStrength,
      defenderTerrain,
      wardStars,
      conductorAuraStars,
      defenderIsPaladinHost,
      ignoredStars,
      resonanceMode,
    ],
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.key !== "c" && event.key !== "C") || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableElement(event.target)) return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      if (dialog.open) {
        event.preventDefault();
        dialog.close();
        return;
      }
      if (document.querySelector("dialog[open]")) return;
      event.preventDefault();
      dialog.showModal();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return <>
    <button
      type="button"
      className="tool"
      data-testid="codex-btn"
      aria-label="Tactical codex"
      title="Tactical codex & calculator (C)"
      onClick={() => dialogRef.current?.showModal()}
    >
      <Icon name="codex" />
    </button>
    <dialog
      ref={dialogRef}
      className="field-dialog codex-dialog"
      data-testid="codex-dialog"
      aria-labelledby="codex-title"
    >
      <button
        type="button"
        className="tool close-guide"
        aria-label="Close tactical codex"
        onClick={() => dialogRef.current?.close()}
      >
        <Icon name="close" />
      </button>
      <div className="dialog-body">
        <div className="eyebrow">Fixture-driven reference &nbsp; / &nbsp; Zero RNG mutation</div>
        <h2 id="codex-title">Tactical Codex</h2>

        <div className="codex-tabs" role="tablist" aria-label="Codex sections">
          {(
            [
              ["calculator", "Calculator"],
              ["roles", "Regiments"],
              ["terrain", "Terrain"],
              ["resonance", "Resonance"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`codex-tab-btn${tab === id ? " is-active" : ""}`}
              data-testid={`codex-tab-${id}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "calculator" && (
          <div className="codex-panel" role="tabpanel" data-testid="codex-panel-calculator">
            <p className="field-help">
              Exact closed-form binomial forecast computed directly by the rules engine (d{preview.dieSides}, hit on{" "}
              {preview.hitThreshold}+; integer floor, max {preview.maxMitigationPct}% mitigation).
            </p>
            <div className="codex-calc-grid">
              <label>
                Attacker role
                <select
                  data-testid="codex-atk-role"
                  value={attackerRole}
                  onChange={(event) => setAttackerRole(event.target.value as RoleId)}
                >
                  {roles.map((row) => (
                    <option key={row.id} value={row.id}>{row.label}</option>
                  ))}
                </select>
              </label>
              <label>
                Attacker Strength ({attackerStrength})
                <input
                  type="range"
                  min="1"
                  max="10"
                  step="1"
                  data-testid="codex-atk-strength"
                  value={attackerStrength}
                  onChange={(event) => setAttackerStrength(Number(event.target.value))}
                />
              </label>
              <label>
                Defender role
                <select
                  data-testid="codex-def-role"
                  value={defenderRole}
                  onChange={(event) => setDefenderRole(event.target.value as RoleId)}
                >
                  {roles.map((row) => (
                    <option key={row.id} value={row.id}>{row.label}</option>
                  ))}
                </select>
              </label>
              <label>
                Defender Strength ({defenderStrength})
                <input
                  type="range"
                  min="1"
                  max="10"
                  step="1"
                  data-testid="codex-def-strength"
                  value={defenderStrength}
                  onChange={(event) => setDefenderStrength(Number(event.target.value))}
                />
              </label>
              <label>
                Defender terrain
                <select
                  data-testid="codex-def-terrain"
                  value={defenderTerrain}
                  onChange={(event) => setDefenderTerrain(event.target.value)}
                >
                  {selectableTerrains.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.label} ({row.defenseStars}★)
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Shelter / Bridge Ward
                <select
                  data-testid="codex-ward-stars"
                  value={wardStars}
                  onChange={(event) => setWardStars(Number(event.target.value))}
                >
                  <option value={0}>None (0★)</option>
                  <option value={1}>Quartz / Bridge (+1★)</option>
                  <option value={2}>Tuned Shelter (+2★)</option>
                </select>
              </label>
              <label>
                Fracture Note
                <select
                  data-testid="codex-ignored-stars"
                  value={ignoredStars}
                  onChange={(event) => setIgnoredStars(Number(event.target.value))}
                >
                  <option value={0}>Ordinary attack (0★ ignored)</option>
                  <option value={1}>Quartz Fracture (−1★)</option>
                  <option value={2}>Tuned Fracture (−2★)</option>
                </select>
              </label>
              <div className="codex-toggles">
                <label className="codex-checkbox">
                  <input
                    type="checkbox"
                    data-testid="codex-banner-aura"
                    checked={bannerAura}
                    onChange={(event) => setBannerAura(event.target.checked)}
                  />
                  Banner Aura (+{preview.commanderAuraBonusHits} hit)
                </label>
                <label className="codex-checkbox">
                  <input
                    type="checkbox"
                    data-testid="codex-paladin-host"
                    checked={defenderIsPaladinHost}
                    onChange={(event) => setDefenderIsPaladinHost(event.target.checked)}
                  />
                  Paladin host (+{resonanceSummary.paladinConductor.passiveDefenseStars}★ passive)
                </label>
                <label className="codex-checkbox">
                  <input
                    type="checkbox"
                    data-testid="codex-conductor-aura"
                    checked={conductorAuraStars > 0}
                    onChange={(event) => setConductorAuraStars(event.target.checked ? resonanceSummary.paladinConductor.auraDefenseStars : 0)}
                  />
                  Conductor Aura (+{resonanceSummary.paladinConductor.auraDefenseStars}★)
                </label>
                <label className="codex-checkbox">
                  <input
                    type="checkbox"
                    data-testid="codex-resonance-mode"
                    checked={resonanceMode}
                    onChange={(event) => setResonanceMode(event.target.checked)}
                  />
                  Show Resonance scatter odds
                </label>
              </div>
            </div>

            <div className="codex-calc-output" data-testid="codex-calc-output" aria-live="polite">
              <dl className="codex-stats-grid">
                <div>
                  <dt>Matchup</dt>
                  <dd data-testid="codex-matchup">{preview.matchupMultiplier}×</dd>
                </div>
                <div>
                  <dt>Effective cover</dt>
                  <dd data-testid="codex-cover">{preview.effectiveStars}★</dd>
                </div>
                <div>
                  <dt>Total mitigation</dt>
                  <dd data-testid="codex-mitigation">
                    {preview.mitigationPct}% <small>(armor {preview.armorMitigationPct}% · cap {preview.maxMitigationPct}%)</small>
                  </dd>
                </div>
                <div>
                  <dt>Expected loss</dt>
                  <dd data-testid="codex-ev">{preview.forecast.expectedLoss.toFixed(2)}</dd>
                </div>
                <div>
                  <dt>Damage range</dt>
                  <dd data-testid="codex-range">
                    {preview.forecast.minLoss}–{preview.forecast.maxLoss}
                  </dd>
                </div>
                <div>
                  <dt>Chance to wound</dt>
                  <dd data-testid="codex-wound">{pct(preview.forecast.chanceToDamage)}</dd>
                </div>
                <div>
                  <dt>Kill chance</dt>
                  <dd data-testid="codex-kill">{pct(preview.forecast.killChance)}</dd>
                </div>
                {preview.forecast.scatterChance !== null && (
                  <div>
                    <dt>Scatter ({resonanceSummary.scatterLossThreshold}+ loss)</dt>
                    <dd data-testid="codex-scatter">{pct(preview.forecast.scatterChance)}</dd>
                  </div>
                )}
                {preview.forecast.retaliation && (
                  <div>
                    <dt>Retaliation EV</dt>
                    <dd data-testid="codex-retaliation">{preview.forecast.retaliation.expectedLoss.toFixed(2)}</dd>
                  </div>
                )}
              </dl>
            </div>
          </div>
        )}

        {tab === "roles" && (
          <div className="codex-panel" role="tabpanel" data-testid="codex-panel-roles">
            <div className="eyebrow">Regiment roles</div>
            <div className="codex-table-wrap">
              <table className="codex-table" data-testid="codex-roles-table">
                <thead>
                  <tr>
                    <th scope="col">Role</th>
                    <th scope="col">Move</th>
                    <th scope="col">Range</th>
                    <th scope="col">Armor</th>
                    <th scope="col">Capture</th>
                    <th scope="col">Retaliate</th>
                  </tr>
                </thead>
                <tbody>
                  {roles.map((row) => (
                    <tr key={row.id} data-codex-role={row.id}>
                      <th scope="row">{row.label}</th>
                      <td>{row.move}</td>
                      <td>{row.minRange === row.maxRange ? row.minRange : `${row.minRange}–${row.maxRange}`}</td>
                      <td>{row.armor} ({row.armorMitigationPct}%)</td>
                      <td>{row.canCapture ? "Yes" : "No"}</td>
                      <td>{row.canRetaliate ? "Yes" : "No"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="eyebrow" style={{ marginTop: "12px" }}>Matchup multipliers (Attacker → Defender)</div>
            <div className="codex-table-wrap">
              <table className="codex-table" data-testid="codex-matchup-table">
                <thead>
                  <tr>
                    <th scope="col">Attacker \ Defender</th>
                    {roleIds.map((id) => (
                      <th key={id} scope="col">{scenario.roles[id].label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {matchups.map((row, idx) => (
                    <tr key={roleIds[idx]}>
                      <th scope="row">{scenario.roles[roleIds[idx]!].label}</th>
                      {row.map((cell) => (
                        <td key={cell.defender} data-matchup={`${cell.attacker}_vs_${cell.defender}`}>
                          {cell.multiplier}×
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "terrain" && (
          <div className="codex-panel" role="tabpanel" data-testid="codex-panel-terrain">
            <div className="eyebrow">Terrain cover &amp; movement costs</div>
            <div className="codex-table-wrap">
              <table className="codex-table" data-testid="codex-terrain-table">
                <thead>
                  <tr>
                    <th scope="col">Terrain</th>
                    <th scope="col">Cover</th>
                    <th scope="col">Infantry</th>
                    <th scope="col">Heavy</th>
                    <th scope="col">Battery</th>
                  </tr>
                </thead>
                <tbody>
                  {terrains.map((row) => (
                    <tr key={row.id} data-codex-terrain={row.id}>
                      <th scope="row">{row.label}</th>
                      <td>{row.defenseStars}★ ({row.defenseMitigationPct}%)</td>
                      <td>{row.moveCost.infantry ?? "—"}</td>
                      <td>{row.moveCost.heavy ?? "—"}</td>
                      <td>{row.moveCost.battery ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "resonance" && (
          <div className="codex-panel" role="tabpanel" data-testid="codex-panel-resonance">
            <div className="codex-resonance-grid">
              <section className="codex-rule-card">
                <div className="eyebrow">Starter rules · {resonanceSummary.starterName}</div>
                <dl className="codex-stats-grid">
                  <div>
                    <dt>Starting Quartz</dt>
                    <dd>{resonanceSummary.starterStartingQuartz} per side</dd>
                  </div>
                  <div>
                    <dt>Scatter threshold</dt>
                    <dd>{resonanceSummary.scatterLossThreshold}+ Strength lost</dd>
                  </div>
                  <div>
                    <dt>Shelter Chord (Infantry)</dt>
                    <dd>
                      Range {resonanceSummary.shelterRange[0]}–{resonanceSummary.shelterRange[1]} · +{resonanceSummary.shelterStars.tuned}★ Tuned / +{resonanceSummary.shelterStars.quartz}★ Quartz
                    </dd>
                  </div>
                  <div>
                    <dt>Fracture Note (Battery)</dt>
                    <dd>
                      Range {resonanceSummary.fractureRange[0]}–{resonanceSummary.fractureRange[1]} · −{resonanceSummary.fractureIgnoredStars.tuned}★ Tuned / −{resonanceSummary.fractureIgnoredStars.quartz}★ Quartz
                    </dd>
                  </div>
                </dl>
              </section>
              <section className="codex-rule-card">
                <div className="eyebrow">Codex v2 · {resonanceSummary.codexV2Name}</div>
                <dl className="codex-stats-grid">
                  <div>
                    <dt>Bridge Memory</dt>
                    <dd>
                      +{resonanceSummary.bridgeMemory.wardStars}★ Ward · expires after {resonanceSummary.bridgeMemory.expiresAfterCasterTurns} caster turns (requires Tuned)
                    </dd>
                  </div>
                  <div>
                    <dt>Paladin Conductor ({resonanceSummary.paladinConductor.hostUnitIds.join(", ")})</dt>
                    <dd>
                      +{resonanceSummary.paladinConductor.passiveDefenseStars}★ passive · {resonanceSummary.paladinConductor.meterMax} pips → heal +{resonanceSummary.paladinConductor.healAmount} &amp; +{resonanceSummary.paladinConductor.auraDefenseStars}★ aura (radius {resonanceSummary.paladinConductor.auraRadius})
                    </dd>
                  </div>
                  <div>
                    <dt>Defense stacking precedence</dt>
                    <dd>
                      Fracture hits terrain first, then Shelter Ward; effective cover takes max(remaining Ward, Conductor Aura) + Paladin passive.
                    </dd>
                  </div>
                </dl>
              </section>
            </div>
          </div>
        )}

        <div className="control-buttons">
          <button
            type="button"
            className="action-button primary-action"
            onClick={() => dialogRef.current?.close()}
          >
            Return to board
          </button>
        </div>
      </div>
    </dialog>
  </>;
}
