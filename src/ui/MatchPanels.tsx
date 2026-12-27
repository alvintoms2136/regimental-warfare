import { useEffect, useRef, useState, type RefObject } from "react";
import { Icon } from "./Insignia";
import type { MatchAnalytics } from "../engine/analytics";
import type { ChallengeResultSummary, TacticalChallenge } from "../engine/challenge";
import type { CombatForecast } from "../engine/combat";
import type { PlayMode } from "../engine/replay";
import { soloMode } from "../engine/replay";
import { scenarios } from "../engine/scenario";
import type { GameEvent, Outcome, Scenario, Side } from "../engine/types";
import { briefing, commanderTitle, soloLabel } from "./battlefields";
import { formatChallengeBest } from "./challengeStorage";
import { MatchAnalyticsView } from "./MatchAnalytics";
import { ResonanceToggle, VeteranToggle } from "./MatchMenu";

export function sideName(side: Side) {
  return side === "attacker" ? "Attackers" : "Defenders";
}

function resultText(scenario: Scenario, outcome: Outcome) {
  const objective = scenario.terrainTypes.tower.label;
  return {
    tower_captured: `The ${objective} fell.`,
    commander_broken: `The ${commanderTitle(scenario)} was defeated.`,
    defenders_routed: "All Defender regiments were defeated.",
    attackers_routed: "All Attacker regiments were defeated.",
    hold_signal: `The Defenders held the ${objective} through the final round.`,
  }[outcome.reason];
}

interface MatchControlsProps {
  scenario: Scenario;
  onScenario: (scenario: Scenario) => void;
  mode: PlayMode;
  seed: string;
  onMode: (mode: PlayMode) => void;
  veteran: boolean;
  onVeteran: (enabled: boolean) => void;
  onSeed: (seed: string) => void;
  onStart: () => void;
  onRestart: () => void;
  onNewSeed: () => void;
  onSave: () => void;
  onLoad: () => void;
  onExport: () => void;
  onImport: (file: File) => Promise<void>;
  shareCode?: string | null;
  onCopyCode?: (code: string) => void;
}

export function MatchControls({
  scenario, onScenario, mode, seed, veteran, onVeteran, onMode, onSeed, onStart, onRestart, onNewSeed, onSave, onLoad, onExport, onImport, shareCode, onCopyCode,
}: MatchControlsProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <section className="field-card match-controls" aria-labelledby="match-heading">
      <h2 id="match-heading"><Icon name="settings" /> Match setup</h2>
      <form className="match-form" onSubmit={(event) => { event.preventDefault(); onStart(); }}>
        <label className="battlefield-select">
          Battlefield
          <select value={scenario.scenarioId} onChange={event => onScenario(scenarios[event.target.selectedIndex])}>
            {scenarios.map(entry => <option key={entry.scenarioId} value={entry.scenarioId}>{entry.name}</option>)}
          </select>
        </label>
        <ResonanceToggle choice={scenario} onChange={onScenario} />
        <label>
          Play mode
          <select value={mode} onChange={(event) => onMode(event.target.value as PlayMode)}>
            <option value="local_two_player">Local two-player</option>
            <option value={soloMode(scenario)}>{soloLabel(scenario)}</option>
          </select>
        </label>
        <label>
          Match seed
          <input type="number" min="0" max="4294967295" required value={seed} onChange={(event) => onSeed(event.target.value)} />
        </label>
        {mode !== "local_two_player" && <VeteranToggle enabled={veteran} onChange={onVeteran} />}
        <div className="control-buttons">
          <button type="submit" className="action-button">Start match</button>
          <button type="button" className="tool" title="Restart same seed" aria-label="Restart same seed" onClick={onRestart}><Icon name="restart" /></button>
          <button type="button" className="tool" title="New seed" aria-label="New seed" onClick={onNewSeed}><Icon name="dice" /></button>
        </div>
      </form>
      <div className="save-actions">
        <button type="button" onClick={onSave}><Icon name="save" />Save</button>
        <button type="button" onClick={onLoad}><Icon name="load" />Load</button>
        <button type="button" aria-label="Export JSON" title="Export JSON" onClick={onExport}><Icon name="download" />Export</button>
        <button type="button" aria-label="Import JSON" title="Import JSON" onClick={() => input.current?.click()}><Icon name="upload" />Import</button>
      </div>
      {shareCode && onCopyCode && (
        <div className="share-code-bar" data-testid="match-share-code">
          <span>Challenge code</span>
          <div className="share-code-inline">
            <code>{shareCode}</code>
            <button type="button" className="action-button" data-testid="copy-match-code-btn" onClick={() => onCopyCode(shareCode)}>
              Copy
            </button>
          </div>
        </div>
      )}
      <input ref={input} hidden type="file" accept=".json,application/json" aria-label="Import match file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void onImport(file);
        }} />
    </section>
  );
}

export function ForecastPanel({ forecast, target }: { forecast: CombatForecast; target: string }) {
  return (
    <section className="field-card forecast-card" aria-labelledby="forecast-heading" data-testid="forecast-panel">
      <h2 id="forecast-heading">Forecast</h2>
      <p className="forecast-target">{target}</p>
      <dl className="order-details">
        <div><dt>Expected loss</dt><dd data-testid="forecast-ev">{forecast.expectedLoss.toFixed(2)}</dd></div>
        <div><dt>Damage range</dt><dd data-testid="forecast-range">{forecast.minLoss}–{forecast.maxLoss}</dd></div>
        <div><dt>Chance to wound</dt><dd data-testid="forecast-wound">{Math.round(forecast.chanceToDamage * 100)}%</dd></div>
        <div><dt>Kill chance</dt><dd data-testid="forecast-kill">{Math.round(forecast.killChance * 100)}%</dd></div>
        {forecast.retaliation && (
          <div><dt>Your expected loss if they survive</dt><dd data-testid="forecast-retaliation">{forecast.retaliation.expectedLoss.toFixed(2)}</dd></div>
        )}
        {forecast.bonusHits > 0 && <div><dt>Banner Aura</dt><dd>+{forecast.bonusHits} hit</dd></div>}
        {(forecast.retaliation?.bonusHits ?? 0) > 0 && <div><dt>Retaliation aura</dt><dd>+{forecast.retaliation?.bonusHits} hit</dd></div>}
      </dl>
    </section>
  );
}

export function eventText(scenario: Scenario, event: GameEvent): string {
  const label = (id: string) => scenario.startingUnits.find((unit) => unit.id === id)?.name ?? id;
  const { target } = briefing(scenario);
  switch (event.type) {
    case "unit_waited": {
      const origin = event.path[0];
      const destination = event.path.at(-1);
      if (event.path.length === 1 && scenario.startingUnits.find(unit => unit.id === event.unitId)?.readiness) {
        return `${label(event.unitId)} tuned at ${origin}.`;
      }
      return origin === destination
        ? `${label(event.unitId)} held at ${origin}.`
        : `${label(event.unitId)} moved from ${origin} to ${destination}.`;
    }
    case "unit_attacked":
      return `${label(event.unitId)} attacked ${label(event.targetUnitId)} from ${event.path.at(-1)}.`;
    case "unit_sheltered": {
      const targetName = event.targetUnitId === event.unitId ? "itself" : label(event.targetUnitId);
      return `${label(event.unitId)} cast Shelter Chord (${event.resourceSpent}) on ${targetName} (+${event.wardStars} cover).`;
    }
    case "unit_fractured":
      return `${label(event.unitId)} cast Fracture Note (${event.resourceSpent}, −${event.ignoredStars} cover) at ${label(event.targetUnitId)} from ${event.path.at(-1)}.`;
    case "ward_expired":
      return `${label(event.unitId)}'s Shelter ward faded.`;
    case "bridge_imprinted":
      return `${label(event.unitId)} imprinted Bridge Memory (+${event.wardStars}★ Ward) onto ${event.hex}.`;
    case "bridge_imprint_triggered":
      return event.wardGranted
        ? `${label(event.unitId)} entered ${event.hex} and claimed its +${event.wardStars}★ Bridge Memory ward.`
        : `${label(event.unitId)} entered ${event.hex} and spent its Bridge Memory imprint (already warded).`;
    case "bridge_imprint_expired":
      return `The Bridge Memory imprint on ${event.hex} faded.`;
    case "unit_conducted":
      return `${label(event.unitId)} conducted Resonance (+${event.healed} Strength to ${event.newStrength}${event.recipientIds.length ? `; +${event.auraStars}★ aura to ${event.recipientIds.map(label).join(", ")}` : ""}).`;
    case "conductor_aura_expired":
      return `${label(event.unitId)}'s Paladin conductor aura faded.`;
    case "strike": {
      const attack = event.retaliation ? "retaliated and rolled" : "rolled";
      const bonus = event.bonusHits ? ` plus ${event.bonusHits} from Banner Aura` : "";
      const loss = event.targetRemaining === 0 ? " and was defeated" : ` and has ${event.targetRemaining} remaining`;
      return `${label(event.attackerId)} ${attack} ${event.dice.join(", ")}. ${event.rolledHits} hits${bonus}. ${label(event.targetUnitId)} lost ${event.loss} Strength${loss}.`;
    }
    case "tower_captured_progress": {
      const objective = scenario.terrainTypes.tower.label;
      return event.remainingPoints === 0
        ? `${label(event.unitId)} captured the ${objective}.`
        : `${label(event.unitId)} reduced the ${objective} by ${event.strength} capture points. ${event.remainingPoints} remain.`;
    }
    case "tower_reset":
      return `The ${target} reset to ${event.remainingPoints} capture points.`;
    case "turn_ended":
      return event.nextSide
        ? `${sideName(event.nextSide)} act in Round ${event.nextRound}.`
        : `${sideName(event.side)} ended Round ${event.round}.`;
    case "match_ended":
      return `${sideName(event.outcome.winner)} win. ${resultText(scenario, event.outcome)}`;
  }
}

export function CombatLog({ scenario, events }: { scenario: Scenario; events: readonly GameEvent[] }) {
  const log = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [events.length]);
  return (
    <section className="field-card log-card" aria-labelledby="combat-log-heading">
      <h2 id="combat-log-heading"><Icon name="scroll" /> Combat log</h2>
      {events.length === 0 && <p className="field-help">No orders yet. The Attackers move first.</p>}
      <ol className="combat-log" ref={log} data-testid="combat-log" aria-label="Match events" tabIndex={0}>
        {events.map((event, index) => <li key={index}>{eventText(scenario, event)}</li>)}
      </ol>
    </section>
  );
}

export function ResultDialog({ dialog, scenario, outcome, round, seed, onRestart, onNewSeed, onAdvance, advanceLabel = "Next battle · Twin Fords", onReplay, analytics, challenge, challengeBest, challengeUpdated, onCopyCode }: {
  dialog: RefObject<HTMLDialogElement | null>;
  scenario: Scenario;
  onAdvance?: () => void;
  advanceLabel?: string;
  onReplay?: () => void;
  analytics?: MatchAnalytics | null;
  challenge?: TacticalChallenge | null;
  challengeBest?: ChallengeResultSummary | null;
  challengeUpdated?: boolean;
  onCopyCode?: (code: string) => void;
  outcome: Outcome;
  round: number;
  seed: number;
  onRestart: () => void;
  onNewSeed: () => void;
}) {
  const [showAnalytics, setShowAnalytics] = useState(false);
  useEffect(() => {
    setShowAnalytics(false);
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [dialog, outcome, seed]);
  return (
    <dialog ref={dialog} className="field-dialog result-dialog" data-testid="result-modal" data-victory-reason={outcome.reason}
      aria-labelledby="result-heading" aria-describedby="result-reason">
      <div className="result-image" />
      <div className="dialog-body">
        <div className="eyebrow">
          {challenge?.dateKey ? `Daily ${challenge.dateKey} · ` : challenge ? "Challenge · " : ""}Round {round} &nbsp; / &nbsp; Seed {seed}
        </div>
        <h2 id="result-heading">{sideName(outcome.winner)} win</h2>
        <p id="result-reason">{resultText(scenario, outcome)}</p>
        {challenge && (
          <div className="challenge-result-box" data-testid="result-challenge-summary">
            <div className="challenge-code-row">
              <code>{challenge.code}</code>
              {onCopyCode && (
                <button type="button" className="action-button" onClick={() => onCopyCode(challenge.code)}>
                  Copy code
                </button>
              )}
            </div>
            {challengeBest && (
              <p className="challenge-best-line" data-testid="result-challenge-best">
                {challengeUpdated ? "New personal best! " : "Personal best: "}
                {formatChallengeBest(challengeBest)}
              </p>
            )}
          </div>
        )}
        {analytics && (
          <div className="result-analytics-wrap">
            <button
              type="button"
              className="action-button"
              data-testid="result-analytics-toggle"
              aria-expanded={showAnalytics}
              onClick={() => setShowAnalytics((open) => !open)}
            >
              {showAnalytics ? "Hide match analytics" : "Match analytics"}
            </button>
            {showAnalytics && <MatchAnalyticsView analytics={analytics} />}
          </div>
        )}
        <div className="control-buttons">
          {onAdvance && <button type="button" className="action-button primary-action" onClick={onAdvance}>{advanceLabel}</button>}
          {onReplay && <button type="button" className="action-button" data-testid="result-replay-btn" onClick={() => { dialog.current?.close(); onReplay(); }}>Review replay</button>}
          <button type="button" className={`action-button ${onAdvance ? "" : "primary-action"}`} onClick={onRestart}>Restart same seed</button>
          <button type="button" className="action-button" onClick={onNewSeed}>New seed</button>
          <button type="button" className="action-button" onClick={() => dialog.current?.close()}>View board</button>
        </div>
      </div>
    </dialog>
  );
}
