import { useEffect, useRef, useState } from "react";
import type { CampaignRun } from "../engine/campaignLog";
import {
  dailyChallengeForDate,
  decodeChallengeCode,
  formatLocalDateKey,
  resolveChallengeScenario,
} from "../engine/challenge";
import type { ChallengeResultSummary, TacticalChallenge } from "../engine/challenge";
import { soloMode } from "../engine/replay";
import type { PlayMode } from "../engine/replay";
import { resolvePuzzleBaseScenario, tacticalPuzzles } from "../engine/puzzles";
import type { TacticalPuzzle } from "../engine/puzzles";
import { redGorge, scenarios, stoneGate, twinFords } from "../engine/scenario";
import { redGorgeResonance, twinFordsResonanceV2 } from "../engine/resonance";
import { stoneGateResonance } from "../engine/campaignResonanceChapter";
import type { Scenario } from "../engine/types";
import { briefing, soloLabel } from "./battlefields";
import { campaignStageLabel } from "./campaignDisplay";
import { formatChallengeBest, getChallengeBest } from "./challengeStorage";
import { loadExpeditionCheckpoint } from "./expeditionStorage";
import { expeditionStageLabel } from "./ExpeditionPanels";
import { loadCampaignCheckpoint } from "./campaignStorage";
import { loadPuzzleCompletions } from "./puzzleStorage";
import type { PuzzleCompletionRecord } from "./puzzleStorage";
import { Crest, Icon } from "./Insignia";

function todayLocalDateKey(): string {
  const now = new Date();
  return formatLocalDateKey(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function ResonanceToggle({ choice, onChange }: { choice: Scenario; onChange: (choice: Scenario) => void }) {
  const pair = choice.scenarioId === redGorge.scenarioId
    ? { base: redGorge, variant: redGorgeResonance, label: "Resonance Magic" }
    : choice.scenarioId === twinFords.scenarioId
      ? { base: twinFords, variant: twinFordsResonanceV2, label: "Resonance Codex v2" }
      : choice.scenarioId === stoneGate.scenarioId
        ? { base: stoneGate, variant: stoneGateResonance, label: "Resonance Magic" }
        : null;
  if (!pair) return null;
  return <label className="resonance-toggle">
    <input type="checkbox" checked={!!choice.resonance}
      onChange={event => onChange(event.target.checked ? pair.variant : pair.base)} />
    {pair.label}
  </label>;
}

export function VeteranToggle({ enabled, onChange }: { enabled: boolean; onChange: (enabled: boolean) => void }) {
  return <label className="resonance-toggle">
    <input type="checkbox" checked={enabled} onChange={event => onChange(event.target.checked)} />
    Veteran AI for new solo matches
  </label>;
}

export function MatchMenu({
  scenario,
  direct,
  inProgress,
  campaignRun,
  activePuzzleId,
  veteran = false,
  onStart,
  onStartChallenge,
  onStartPuzzle,
  onLoad,
  campaignSeed,
  onStartCampaign,
  onResumeCampaign,
  onImportCampaign,
}: {
  scenario: Scenario;
  direct: boolean;
  inProgress: boolean;
  campaignRun: CampaignRun | null;
  activePuzzleId?: string | null;
  veteran?: boolean;
  onStart: (mode: PlayMode, scenario: Scenario, veteran: boolean) => void;
  onStartChallenge: (challenge: TacticalChallenge) => void;
  onStartPuzzle: (puzzle: TacticalPuzzle) => void;
  onLoad: (scenario: Scenario) => void;
  campaignSeed?: number;
  onStartCampaign: (veteran?: boolean) => void;
  onResumeCampaign: () => void;
  onImportCampaign: (file: File) => Promise<void>;
}) {
  const menu = useRef<HTMLDialogElement>(null);
  const campaignInput = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<"skirmish" | "campaign" | "challenge" | "puzzles">(
    activePuzzleId ? "puzzles" : campaignRun ? "campaign" : "skirmish",
  );
  const [veteranSelected, setVeteranSelected] = useState(veteran);
  const [campaignVeteran, setCampaignVeteran] = useState(Boolean(campaignRun?.veteran));
  const [choice, setChoice] = useState(scenario);
  const [savedSummary, setSavedSummary] = useState<{ stage: string; seed: number } | null>(null);
  const [dailyDateKey, setDailyDateKey] = useState<string>(() => todayLocalDateKey());
  const [dailyBest, setDailyBest] = useState<ChallengeResultSummary | null>(null);
  const [puzzleCompletions, setPuzzleCompletions] = useState<Record<string, PuzzleCompletionRecord>>({});
  const [codeInput, setCodeInput] = useState("");
  const [codeError, setCodeError] = useState("");
  const [copiedNotice, setCopiedNotice] = useState("");
  const dailyResult = dailyChallengeForDate(dailyDateKey);
  const dailyChallenge = dailyResult.ok ? dailyResult.challenge : null;
  const dailyScenario = dailyChallenge ? resolveChallengeScenario(dailyChallenge) : redGorge;
  const preview = briefing(choice);
  const resumeSkirmish = !campaignRun && !activePuzzleId && inProgress && choice === scenario;
  const solvedPuzzleCount = tacticalPuzzles.filter((entry) => Boolean(puzzleCompletions[entry.id])).length;
  const activePuzzlePreview =
    tacticalPuzzles.find((entry) => entry.id === activePuzzleId) ?? tacticalPuzzles[0]!;
  const puzzleLandscapeSlug = briefing(resolvePuzzleBaseScenario(activePuzzlePreview.baseScenario)).slug;

  function refreshPuzzlesState() {
    setPuzzleCompletions(loadPuzzleCompletions());
  }

  function refreshDailyState() {
    const key = todayLocalDateKey();
    setDailyDateKey(key);
    const res = dailyChallengeForDate(key);
    setDailyBest(res.ok ? getChallengeBest(res.challenge.code) : null);
    setCodeError("");
    setCopiedNotice("");
  }

  function refreshSavedCampaign() {
    const checkpoint = loadExpeditionCheckpoint();
    if (checkpoint.ok) {
      const { stage, seed, waveEncounter, ashenCauseway } = checkpoint.expedition;
      setSavedSummary({
        stage: expeditionStageLabel(stage, !ashenCauseway && waveEncounter?.stage === "stand_or_withdraw", Boolean(ashenCauseway)),
        seed,
      });
      return;
    }
    const saved = loadCampaignCheckpoint();
    if (saved.ok) {
      setSavedSummary({ stage: campaignStageLabel(saved.run.stage), seed: saved.run.seed });
    } else {
      setSavedSummary(null);
    }
  }

  useEffect(() => {
    refreshSavedCampaign();
    refreshDailyState();
    refreshPuzzlesState();
    if (!direct) menu.current?.showModal();
  }, [direct]);

  function launch(mode: PlayMode) {
    menu.current?.close();
    onStart(mode, choice, veteranSelected && mode !== "local_two_player");
  }

  function launchDailyChallenge() {
    if (!dailyChallenge) return;
    menu.current?.close();
    onStartChallenge(dailyChallenge);
  }

  function launchPuzzle(puzzle: TacticalPuzzle) {
    menu.current?.close();
    onStartPuzzle(puzzle);
  }

  function submitChallengeCode() {
    const decoded = decodeChallengeCode(codeInput);
    if (!decoded.ok) {
      setCodeError(decoded.error);
      return;
    }
    setCodeError("");
    menu.current?.close();
    onStartChallenge(decoded.challenge);
  }

  async function copyDailyCode() {
    if (!dailyChallenge) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(dailyChallenge.code);
        setCopiedNotice("Code copied.");
        return;
      }
    } catch {
      // Fall back to visible inline confirmation.
    }
    setCopiedNotice(`Code ready: ${dailyChallenge.code}`);
  }

  const hasSavedOrActiveCampaign = Boolean(campaignRun || savedSummary);

  return <>
    <button className="menu-trigger" aria-label="Main menu" title="Main menu" onClick={() => {
      setChoice(scenario);
      setVeteranSelected(veteran);
      setCampaignVeteran(Boolean(campaignRun?.veteran));
      setTab(activePuzzleId ? "puzzles" : campaignRun ? "campaign" : "skirmish");
      refreshSavedCampaign();
      refreshDailyState();
      refreshPuzzlesState();
      menu.current?.showModal();
    }}>
      <Crest />
    </button>
    <dialog ref={menu} className="field-dialog match-menu" aria-labelledby="menu-title"
      data-landscape={
        tab === "campaign"
          ? "campaign-road"
          : tab === "challenge"
            ? briefing(dailyScenario).slug
            : tab === "puzzles"
              ? puzzleLandscapeSlug
              : preview.slug
      }>
      <button className="tool close-guide" aria-label="Close menu" onClick={() => menu.current?.close()}><Icon name="close" /></button>
      <div className="menu-content">
        <div className="eyebrow"><Crest /> Regimental Warfare</div>
        <div className="battle-picker" role="group" aria-label="Choose battlefield">
          {scenarios.map((entry, index) => (
            <button
              key={entry.scenarioId}
              aria-pressed={tab === "skirmish" && entry.scenarioId === choice.scenarioId}
              onClick={() => {
                setTab("skirmish");
                // A campaign deployment can share an id with a skirmish but has a different army.
                if (campaignRun || entry.scenarioId !== choice.scenarioId) setChoice(entry);
              }}
            >
              <span aria-hidden="true">0{index + 1}</span>{briefing(entry).title}
            </button>
          ))}
          <button
            aria-pressed={tab === "campaign"}
            onClick={() => {
              refreshSavedCampaign();
              setTab("campaign");
            }}
          >
            <span aria-hidden="true">0{scenarios.length + 1}</span>Campaign
          </button>
          <button
            data-testid="menu-tab-challenge"
            aria-pressed={tab === "challenge"}
            onClick={() => {
              refreshDailyState();
              setTab("challenge");
            }}
          >
            <span aria-hidden="true">0{scenarios.length + 2}</span>Daily
          </button>
          <button
            data-testid="menu-tab-puzzles"
            aria-pressed={tab === "puzzles"}
            onClick={() => {
              refreshPuzzlesState();
              setTab("puzzles");
            }}
          >
            <span aria-hidden="true">0{scenarios.length + 3}</span>Puzzles
          </button>
        </div>

        {tab === "puzzles" ? (
          <div className="puzzles-tab" data-testid="puzzles-panel">
            <h2 id="menu-title">Tactical Puzzles</h2>
            <div className="eyebrow" data-testid="puzzles-progress">
              {solvedPuzzleCount} / {tacticalPuzzles.length} drills solved · Deterministic
            </div>
            <p>
              Curated 1-turn checkmate and Resonance drills with fixed dice rolls. Master Banner Aura positioning, Tuned Fracture, Paladin Conductor, and Bridge Memory.
            </p>
            <div className="puzzle-list">
              {tacticalPuzzles.map((puzzle) => {
                const solved = puzzleCompletions[puzzle.id];
                return (
                  <article
                    key={puzzle.id}
                    className={`puzzle-card ${solved ? "puzzle-card-solved" : ""}`}
                    data-testid={`puzzle-card-${puzzle.id}`}
                    data-solved={solved ? "true" : "false"}
                  >
                    <div className="puzzle-card-head">
                      <span className="eyebrow">0{puzzle.number} · {puzzle.mechanicTag}</span>
                      {solved && (
                        <span className="puzzle-solved-badge" data-testid={`puzzle-solved-${puzzle.id}`}>
                          Solved · {solved.bestOrders} {solved.bestOrders === 1 ? "order" : "orders"}
                        </span>
                      )}
                    </div>
                    <h3>{puzzle.title}</h3>
                    <p>{puzzle.subtitle}</p>
                    <button
                      type="button"
                      className={`action-button ${solved ? "" : "primary-action"}`}
                      data-testid={`play-puzzle-${puzzle.id}`}
                      onClick={() => launchPuzzle(puzzle)}
                    >
                      <Icon name="target" /> {solved ? "Replay drill" : "Play drill"}
                    </button>
                  </article>
                );
              })}
            </div>
          </div>
        ) : tab === "challenge" && dailyChallenge ? (
          <div className="challenge-tab" data-testid="daily-challenge-panel">
            <h2 id="menu-title">Daily Challenge</h2>
            <div className="eyebrow" data-testid="daily-challenge-date">
              {dailyChallenge.dateKey} · {dailyChallenge.title} · {dailyChallenge.veteran ? "Veteran AI" : "Standard AI"}
            </div>
            <p>
              Deterministic offline challenge generated from your local calendar date. Share the code below so another player can fight the exact same opening rolls.
            </p>
            <div className="challenge-code-card">
              <span className="eyebrow">Today&apos;s code · Seed {dailyChallenge.seed}</span>
              <div className="challenge-code-row">
                <code data-testid="daily-challenge-code">{dailyChallenge.code}</code>
                <button type="button" className="action-button" data-testid="copy-daily-code-btn" onClick={() => { void copyDailyCode(); }}>
                  Copy code
                </button>
              </div>
              {copiedNotice && <span className="challenge-feedback" role="status">{copiedNotice}</span>}
              <p className="challenge-best-line" data-testid="daily-challenge-best">
                {dailyBest ? `Personal best: ${formatChallengeBest(dailyBest)}` : "Personal best: Not completed yet"}
              </p>
            </div>
            <button
              type="button"
              className="action-button primary-action"
              data-testid="play-daily-challenge-btn"
              onClick={launchDailyChallenge}
            >
              <Icon name={dailyScenario.soloSide === "attacker" ? "orders" : "shield"} /> Play today&apos;s challenge
            </button>
            <form
              className="challenge-code-form"
              onSubmit={(event) => {
                event.preventDefault();
                submitChallengeCode();
              }}
            >
              <label>
                Enter challenge code
                <input
                  type="text"
                  value={codeInput}
                  data-testid="challenge-code-input"
                  placeholder="RWE1-RG-S-00000539-XX"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => {
                    setCodeInput(event.target.value);
                    if (codeError) setCodeError("");
                  }}
                />
              </label>
              <button type="submit" className="action-button" data-testid="play-challenge-code-btn">
                Play challenge code
              </button>
              {codeError && (
                <p className="warning challenge-error" data-testid="challenge-code-error" role="alert">
                  {codeError}
                </p>
              )}
            </form>
          </div>
        ) : tab === "campaign" ? (
          <>
            <h2 id="menu-title">Gorge to Gate</h2>
            <div className="eyebrow">Solo campaign · 3 linked chapters · persistent army</div>
            <p>
              Defend the Signal Tower at Red Gorge, muster your survivors and replacements, then cross Twin Fords and lead the assault on the Stone Gate.
            </p>
            {savedSummary && (
              <p className="campaign-saved-summary" data-testid="saved-campaign-summary">
                Saved progress: {savedSummary.stage} · Seed {savedSummary.seed}
              </p>
            )}
            <label className="resonance-toggle">
              <input
                type="checkbox"
                checked={campaignVeteran}
                onChange={(event) => setCampaignVeteran(event.target.checked)}
              />
              Veteran AI for new campaigns
            </label>
            {campaignRun ? (
              <button className="action-button primary-action" onClick={() => menu.current?.close()}>
                Resume campaign
              </button>
            ) : savedSummary ? (
              <button className="action-button primary-action" onClick={() => { menu.current?.close(); onResumeCampaign(); }}>
                Resume campaign
              </button>
            ) : null}
            <button
              className={`action-button ${hasSavedOrActiveCampaign ? "" : "primary-action"}`}
              onClick={() => { menu.current?.close(); onStartCampaign(campaignVeteran); }}
            >
              <Icon name="banner" />{hasSavedOrActiveCampaign ? "New campaign" : "Start campaign"}
              {campaignSeed !== undefined && ` · Seed ${campaignSeed}`}
            </button>
            <button className="load-link" onClick={() => campaignInput.current?.click()}>
              <Icon name="upload" /> Import campaign JSON
            </button>
            <input
              ref={campaignInput}
              hidden
              type="file"
              accept=".json,application/json"
              aria-label="Import campaign file from menu"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) {
                  menu.current?.close();
                  void onImportCampaign(file);
                }
              }}
            />
          </>
        ) : (
          <>
            <h2 id="menu-title">{choice.name}</h2>
            <div className="eyebrow">{choice.rules.maxRounds} rounds · {choice.startingUnits.length} regiments</div>
            <p>{preview.orders}</p>
            <ResonanceToggle choice={choice} onChange={setChoice} />
            <VeteranToggle enabled={veteranSelected} onChange={setVeteranSelected} />
            {resumeSkirmish && <button className="action-button primary-action" onClick={() => menu.current?.close()}>Resume match</button>}
            <button className={`action-button ${resumeSkirmish ? "" : "primary-action"}`} onClick={() => launch(soloMode(choice))}>
              <Icon name={choice.soloSide === "attacker" ? "orders" : "shield"} />{resumeSkirmish ? "New solo match" : `Play ${soloLabel(choice)}`}
            </button>
            <button className="action-button" onClick={() => launch("local_two_player")}>
              <Icon name="orders" />{resumeSkirmish ? "New local match" : "Local two-player"}
            </button>
            <button className="load-link" onClick={() => { menu.current?.close(); onLoad(choice); }}>
              <Icon name="load" /> Load saved match
            </button>
          </>
        )}
        <details className="credits-disclosure" data-testid="credits-disclosure">
          <summary>Credits &amp; Build Provenance</summary>
          <p>
            <strong>Regimental Warfare Engine</strong> · Pure deterministic TypeScript engine, React + SVG tactical board,
            synthesized Web Audio cues, and original dark-fantasy WebP illustrations (Red Gorge, Twin Fords, Campaign Road,
            The Stone Gate, The Ashen Causeway, 5 officer portraits, terrain &amp; regimental tokens). Offline single-file edition requires zero
            external network calls. Provisional campaign names &amp; lore await owner narrative sign-off.
          </p>
        </details>
      </div>
    </dialog>
  </>;
}
