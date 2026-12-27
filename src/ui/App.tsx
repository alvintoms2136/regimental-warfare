import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { computeMatchAnalytics } from "../engine/analytics";
import type { CombatForecast } from "../engine/combat";
import type { CampaignRun } from "../engine/campaignLog";
import type { CrossingFlankOption, EscortSlotOption, OpeningCartOption } from "../engine/campaignConvoy";
import { honouredActiveUnitIds } from "../engine/campaignMemorial";
import { EXPEDITION_FILE_TYPE } from "../engine/campaignRoutes";
import type {
  CampTimingOption,
  CivilianAidOption,
  ExpeditionChapter3Run,
  ExpeditionRouteId,
} from "../engine/campaignRoutes";
import type { ReserveSubstitution, WaveDecision } from "../engine/campaignWaves";
import { applyCommand, forecastAttack } from "../engine/game";
import {
  challengeForMatch,
  decodeChallengeCode,
  formatLocalDateKey,
  resolveChallengeScenario,
  summarizeChallengeOutcome,
} from "../engine/challenge";
import type { ChallengeResultSummary, TacticalChallenge } from "../engine/challenge";
import { Inspector } from "./Inspector";
import { CodexDialog } from "./CodexDialog";
import { KeyboardHelp } from "./KeyboardHelp";
import { enemyThreatHexes, inspectRange, reachableHexes } from "../engine/movement";
import { applyPuzzleCommand, getTacticalPuzzle, startPuzzleSession } from "../engine/puzzles";
import type { PuzzleSession, TacticalPuzzle } from "../engine/puzzles";
import { recordChallengeCompletion } from "./challengeStorage";
import { loadPuzzleCompletions, recordPuzzleSolve } from "./puzzleStorage";
import type { PuzzleCompletionRecord } from "./puzzleStorage";
import { buildReplayTimeline, exportSave, importSave, soloMode } from "../engine/replay";
import type { PlayMode, ReplayStep } from "../engine/replay";
import { ashenCauseway, createGameState, redGorge, scenarios, stoneGate, twinFords } from "../engine/scenario";
import { redGorgeResonance, twinFordsResonanceV2 } from "../engine/resonance";
import { stoneGateResonance } from "../engine/campaignResonanceChapter";
import type { AttackCommand, CaptureCommand, Command, GameEvent, Scenario } from "../engine/types";
import { advanceSoloTurn, computerTurn, playOrder, startMatch } from "./match";
import type { Match, OrderStep } from "./match";
import { CombatLog, ForecastPanel, MatchControls, ResultDialog, sideName } from "./MatchPanels";
import {
  CampaignControls,
  CampaignMemorialDialog,
  CampaignResultDialog,
  DeploymentDialog,
  MusterDialog,
  OpeningCartDialog,
} from "./CampaignPanels";
import {
  ExpeditionCampDialog,
  ExpeditionControls,
  ExpeditionResultDialog,
  ExpeditionRouteDialog,
} from "./ExpeditionPanels";
import {
  advanceCampaignAiTurn,
  confirmCampaignDecision,
  isCampaignComputerTurn,
  playCampaignOrder,
  startCampaignSession,
} from "./campaignSession";
import type { CampaignActionResult } from "./campaignSession";
import {
  createCampaignExportPayload,
  importCampaignIntoStorage,
  loadCampaignCheckpoint,
  saveCampaignCheckpoint,
} from "./campaignStorage";
import type { CampaignExportPayload } from "./campaignStorage";
import {
  advanceExpeditionAiTurn,
  confirmChapter3CampDecision,
  confirmChapter3RouteDecision,
  confirmChapter3WaveStandOrWithdraw,
  isExpeditionComputerTurn,
  playExpeditionOrder,
  startChapter3Session,
  startChapter4Session,
} from "./expeditionSession";
import type { ExpeditionActionResult } from "./expeditionSession";
import {
  EXPEDITION_STORAGE_KEY,
  clearExpeditionCheckpoint,
  createExpeditionExportPayload,
  importExpeditionIntoStorage,
  loadExpeditionCheckpoint,
  saveExpeditionCheckpoint,
} from "./expeditionStorage";
import type { ExpeditionExportPayload } from "./expeditionStorage";
import { Icon } from "./Insignia";
import { MatchMenu } from "./MatchMenu";
import { PuzzleBriefingCard } from "./PuzzlePanels";
import { OrdersPortrait, Regiments } from "./Regiments";
import { ReplayTheater } from "./ReplayTheater";
import { ResonanceOrders } from "./Resonance";
import { Sound } from "./Sound";
import { FieldGuide } from "./FieldGuide";
import { ReadinessLegend, TacticalBoard } from "./TacticalBoard";
import { boardFrames } from "./boardPlayback";
import type { BoardFrame } from "./boardPlayback";
import { briefing, commanderTitle, faction } from "./battlefields";
import { openScene } from "./qaScenes";
import { useInspection } from "./inspection";

const query = new URLSearchParams(globalThis.location?.search);
const campaignParam = query.get("campaign");
const directCampaign = Boolean(campaignParam && campaignParam !== "0" && campaignParam !== "false");
const challengeParam = query.get("challenge");
const puzzleParam = query.get("puzzle");
const scenarioParam = query.get("scenario");
const modeParam = query.get("mode");
const directScenario = scenarioParam
  ? scenarios.find((entry) => entry.scenarioId === scenarioParam || briefing(entry).slug === scenarioParam) ?? null
  : modeParam === "solo_attacker"
    ? twinFords
    : null;
const initialScenario = directScenario ?? redGorge;
const directMode: PlayMode | null =
  modeParam === "local_two_player" || modeParam === soloMode(initialScenario) ? modeParam : null;
const seedParam = query.get("seed");
const seeded = seedParam !== null && /^\d+$/.test(seedParam) && Number(seedParam) <= 0xffff_ffff;
const initialSeed = seeded ? Number(seedParam) : 1337;
const saveName = (scenario: Scenario) =>
  briefing(scenario).slug + (scenario.resonance ? `-${scenario.resonance.variantId}` : "");
const storageKey = (scenario: Scenario) => `regimental-warfare/${saveName(scenario)}.v1/save`;

function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function matchFromCampaign(run: CampaignRun): Match {
  const battle = (run.stage === "twin_fords" || run.stage === "complete") && run.twinFords
    ? run.twinFords
    : run.redGorge;
  return {
    scenario: battle.scenario,
    mode: soloMode(battle.scenario),
    state: battle.state,
    commands: battle.commands,
    events: battle.events,
  };
}

function matchFromExpedition(expedition: ExpeditionChapter3Run): Match {
  if (expedition.ashenCauseway) {
    return {
      scenario: expedition.ashenCauseway.scenario,
      mode: soloMode(expedition.ashenCauseway.scenario),
      state: expedition.ashenCauseway.state,
      commands: expedition.ashenCauseway.commands,
      events: expedition.ashenCauseway.events,
    };
  }
  if (
    (expedition.stage === "wave2_active" || expedition.waveEncounter?.decision === "stand") &&
    expedition.waveEncounter?.wave2Scenario &&
    expedition.waveEncounter.wave2State
  ) {
    return {
      scenario: expedition.waveEncounter.wave2Scenario,
      mode: soloMode(expedition.waveEncounter.wave2Scenario),
      state: expedition.waveEncounter.wave2State,
      commands: expedition.waveEncounter.wave2Commands,
      events: expedition.waveEncounter.wave2Events,
    };
  }
  if (expedition.stoneGate) {
    return {
      scenario: expedition.stoneGate.scenario,
      mode: soloMode(expedition.stoneGate.scenario),
      state: expedition.stoneGate.state,
      commands: expedition.stoneGate.commands,
      events: expedition.stoneGate.events,
    };
  }
  const previewScenario = expedition.selectedRoute?.scenario ?? stoneGate;
  return {
    scenario: previewScenario,
    mode: soloMode(previewScenario),
    state: createGameState(previewScenario, expedition.seed),
    commands: [],
    events: [],
  };
}

function matchFromPuzzle(session: PuzzleSession): Match {
  return {
    scenario: session.scenario,
    mode: soloMode(session.scenario),
    state: session.state,
    commands: session.commands,
    events: session.events,
  };
}

function initialMatch() {
  const scene = openScene(query.get("scene"));
  if (scene) return { match: scene.match, steps: [] as readonly OrderStep[], scene, activeChallenge: null as TacticalChallenge | null, puzzleSession: null as PuzzleSession | null, campaignRun: null as CampaignRun | null, expeditionRun: null as ExpeditionChapter3Run | null, fallbackExport: null as (CampaignExportPayload | ExpeditionExportPayload | null), notice: "" };
  if (puzzleParam) {
    const puzzle = getTacticalPuzzle(puzzleParam);
    if (puzzle) {
      const session = startPuzzleSession(puzzle);
      return {
        match: matchFromPuzzle(session),
        steps: [] as readonly OrderStep[],
        scene: null,
        activeChallenge: null as TacticalChallenge | null,
        puzzleSession: session as PuzzleSession | null,
        campaignRun: null as CampaignRun | null,
        expeditionRun: null as ExpeditionChapter3Run | null,
        fallbackExport: null as (CampaignExportPayload | ExpeditionExportPayload | null),
        notice: "",
      };
    }
  }
  if (challengeParam) {
    const decoded = decodeChallengeCode(challengeParam);
    if (decoded.ok) {
      const challengeScenario = resolveChallengeScenario(decoded.challenge);
      const started = startMatch(soloMode(challengeScenario), decoded.challenge.seed, challengeScenario, decoded.challenge.veteran);
      if (started.ok) {
        return {
          ...started,
          scene: null,
          activeChallenge: decoded.challenge as TacticalChallenge | null,
          puzzleSession: null as PuzzleSession | null,
          campaignRun: null as CampaignRun | null,
          expeditionRun: null as ExpeditionChapter3Run | null,
          fallbackExport: null as (CampaignExportPayload | ExpeditionExportPayload | null),
          notice: "",
        };
      }
    }
    const fallback = startMatch(directMode ?? "local_two_player", initialSeed, initialScenario);
    if (!fallback.ok) throw new Error(fallback.error);
    return {
      ...fallback,
      scene: null,
      activeChallenge: null as TacticalChallenge | null,
      puzzleSession: null as PuzzleSession | null,
      campaignRun: null as CampaignRun | null,
      expeditionRun: null as ExpeditionChapter3Run | null,
      fallbackExport: null as (CampaignExportPayload | ExpeditionExportPayload | null),
      notice: decoded.ok ? "" : decoded.error,
    };
  }
  if (directCampaign) {
    // If an active Chapter 3 expedition checkpoint exists, restore it directly across refresh.
    const savedExpedition = loadExpeditionCheckpoint(browserStorage());
    if (savedExpedition.ok) {
      return {
        match: matchFromExpedition(savedExpedition.expedition),
        steps: [] as readonly OrderStep[],
        scene: null,
        activeChallenge: null as TacticalChallenge | null,
        puzzleSession: null as PuzzleSession | null,
        campaignRun: savedExpedition.expedition.baseCampaign,
        expeditionRun: savedExpedition.expedition,
        fallbackExport: null as (CampaignExportPayload | ExpeditionExportPayload | null),
        notice: "",
      };
    }
    // A launch seed only initializes an empty slot. Refresh must preserve even an imported run.
    const saved = loadCampaignCheckpoint(browserStorage());
    if (saved.ok) {
      return {
        match: matchFromCampaign(saved.run),
        steps: [] as readonly OrderStep[],
        scene: null,
        activeChallenge: null as TacticalChallenge | null,
        puzzleSession: null as PuzzleSession | null,
        campaignRun: saved.run,
        expeditionRun: null as ExpeditionChapter3Run | null,
        fallbackExport: null as (CampaignExportPayload | ExpeditionExportPayload | null),
        notice: "",
      };
    }
    const started = startCampaignSession(initialSeed, saved.reason === "empty" ? { storage: browserStorage() } : undefined);
    if (!started.ok) throw new Error(started.error);
    const failedCheckpoint = started.checkpoint && !started.checkpoint.ok ? started.checkpoint : null;
    return {
      match: matchFromCampaign(started.run),
      steps: started.steps,
      scene: null,
      activeChallenge: null as TacticalChallenge | null,
      puzzleSession: null as PuzzleSession | null,
      campaignRun: started.run,
      expeditionRun: null as ExpeditionChapter3Run | null,
      fallbackExport: failedCheckpoint?.fallbackExport ?? null,
      notice: saved.reason === "empty" ? failedCheckpoint?.error ?? "" : saved.error,
    };
  }
  const result = startMatch(directMode ?? "local_two_player", initialSeed, initialScenario);
  if (!result.ok) throw new Error(result.error);
  return { ...result, scene: null, activeChallenge: null as TacticalChallenge | null, puzzleSession: null as PuzzleSession | null, campaignRun: null as CampaignRun | null, expeditionRun: null as ExpeditionChapter3Run | null, fallbackExport: null as (CampaignExportPayload | ExpeditionExportPayload | null), notice: "" };
}

function playbackFor(steps: readonly OrderStep[]) {
  if (!steps.length) return null;
  const reducedMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const frames = boardFrames(steps, reducedMotion);
  return frames.length ? { frames, index: 0 } : null;
}

export function App() {
  const resultDialog = useRef<HTMLDialogElement>(null);
  const openingDialog = useRef<HTMLDialogElement>(null);
  const musterDialog = useRef<HTMLDialogElement>(null);
  const deploymentDialog = useRef<HTMLDialogElement>(null);
  const campaignResultDialog = useRef<HTMLDialogElement>(null);
  const memorialDialog = useRef<HTMLDialogElement>(null);
  const expeditionRouteDialog = useRef<HTMLDialogElement>(null);
  const expeditionCampDialog = useRef<HTMLDialogElement>(null);
  const expeditionResultDialog = useRef<HTMLDialogElement>(null);
  const orders = useRef<HTMLElement>(null);
  const board = useRef<HTMLElement>(null);
  const [opening] = useState(initialMatch);
  const supersededExpedition = useRef<string | null>(null);
  const [campaignRun, setCampaignRun] = useState<CampaignRun | null>(opening.campaignRun);
  const [expeditionRun, setExpeditionRun] = useState<ExpeditionChapter3Run | null>(opening.expeditionRun);
  const [activeChallenge, setActiveChallenge] = useState<TacticalChallenge | null>(opening.activeChallenge);
  const [puzzleSession, setPuzzleSession] = useState<PuzzleSession | null>(opening.puzzleSession);
  const [puzzleCompletion, setPuzzleCompletion] = useState<PuzzleCompletionRecord | null>(() =>
    opening.puzzleSession
      ? loadPuzzleCompletions(browserStorage())[opening.puzzleSession.puzzle.id] ?? null
      : null,
  );
  const [challengeBestRecord, setChallengeBestRecord] = useState<{
    readonly updated: boolean;
    readonly best: ChallengeResultSummary;
  } | null>(null);
  const [match, setMatch] = useState(opening.match);
  const [playback, setPlayback] = useState<{
    frames: readonly BoardFrame[];
    index: number;
  } | null>(() => playbackFor(opening.steps));
  const [replay, setReplay] = useState<{
    readonly steps: readonly ReplayStep[];
    readonly events: readonly GameEvent[];
    readonly index: number;
    readonly playing: boolean;
  } | null>(null);
  const [inspectId, setInspectId] = useState<string | null>(null);
  const [showThreat, setShowThreat] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(opening.scene?.selected ?? null);
  const [destinationId, setDestinationId] = useState<string | null>(opening.scene?.destination ?? null);
  const [targetId, setTargetId] = useState<string | null>(opening.scene?.target ?? null);
  const [hoverTarget, setHoverTarget] = useState<string | null>(null);
  const [mode, setMode] = useState<PlayMode>(match.mode);
  const [veteranSetup, setVeteranSetup] = useState(false);
  const [seedInput, setSeedInput] = useState(String(match.state.seed));
  const [notice, setNotice] = useState(opening.notice);
  const [fallbackExport, setFallbackExport] = useState<CampaignExportPayload | ExpeditionExportPayload | null>(opening.fallbackExport);
  const [commandError, setCommandError] = useState<string | null>(null);
  const { state, scenario } = match;
  const [setup, setSetup] = useState(scenario);
  const { slug, target } = briefing(scenario);
  const opponent = state.activeSide === "attacker" ? "Attacker" : "Defender";

  useEffect(() => {
    document.title = puzzleSession
      ? `Drill · ${puzzleSession.puzzle.title} · Regimental Warfare`
      : expeditionRun
        ? `${expeditionRun.ashenCauseway ? "Chapter 4" : "Chapter 3"} · ${scenario.name} · Regimental Warfare`
        : campaignRun
          ? `Campaign · ${scenario.name} · Regimental Warfare`
          : `${scenario.name} · Regimental Warfare`;
  }, [scenario, campaignRun, expeditionRun, puzzleSession]);
  const frame = replay ? undefined : playback?.frames[playback.index];
  const replayStep = replay ? replay.steps[replay.index] ?? replay.steps[0]! : null;
  const viewState = replayStep?.state ?? state;
  useInspection(match, frame, commandError, campaignRun, expeditionRun);
  const visibleEvents = replay && replayStep
    ? replay.events.slice(0, replayStep.totalEvents)
    : frame
      ? match.events.slice(0, frame.eventsShown)
      : match.events;
  const quartz = replayStep ? viewState.quartz : frame?.quartz ?? state.quartz;
  const displayed = replayStep ? viewState.units : frame?.units ?? state.units;
  const actorId = frame?.type === "strike" ? frame.strike.attackerId : frame?.unitId;
  const actor = displayed.find(unit => unit.id === actorId);
  const winner = replayStep ? viewState.outcome?.winner : frame ? undefined : state.outcome?.winner;
  const actingSide = winner ?? (replayStep ? viewState.activeSide : frame?.side ?? state.activeSide);
  const army = displayed.filter(unit => unit.side === actingSide);
  const ready = army.some(unit => !unit.acted);
  const points = replayStep ? viewState.tower.remainingPoints : frame?.towerPoints ?? state.tower.remainingPoints;
  const towerContested = points < viewState.tower.maxPoints && !winner;
  const soloTurn = puzzleSession
    ? false
    : expeditionRun
      ? isExpeditionComputerTurn(expeditionRun)
      : campaignRun
        ? isCampaignComputerTurn(campaignRun)
        : computerTurn(match);
  const puzzleConcluded = Boolean(puzzleSession && puzzleSession.status !== "in_progress");
  const soloDefeat = Boolean(
    puzzleSession
      ? puzzleSession.status === "failed"
      : winner && match.mode !== "local_two_player" && winner !== scenario.soloSide,
  );
  const inspected = state.units.find(unit => unit.id === inspectId);
  const selected = state.units.find((unit) => unit.id === selectedId);
  const routes = selected && !soloTurn ? reachableHexes(scenario, state, selected.id) : [];
  const plan = routes.find(({ hex }) => hex === (destinationId ?? selected?.hex));
  const terrain = plan && scenario.terrainTypes[scenario.cellsById[plan.hex]!.terrain];
  const battery = scenario.roles.battery;
  const reachable = new Set(routes.map(({ hex }) => hex));
  const forecasts = new Map<string, { command: AttackCommand; forecast: CombatForecast }>();
  let capture: CaptureCommand | null = null;
  if (selected && plan) {
    for (const unit of state.units) {
      if (unit.side === selected.side) continue;
      const command: AttackCommand = {
        type: "unit_action", action: "attack", unitId: selected.id, path: plan.path, targetUnitId: unit.id,
      };
      const result = forecastAttack(scenario, state, command);
      if (result.ok) forecasts.set(unit.id, { command, forecast: result.forecast });
    }
    if (plan.hex === state.tower.hex && selected.role === "infantry") {
      const command: CaptureCommand = {
        type: "unit_action", action: "capture", unitId: selected.id, path: plan.path,
      };
      if (applyCommand(scenario, state, command).ok) capture = command;
    }
  }
  const attack = targetId ? forecasts.get(targetId)?.command : undefined;
  const previewId = targetId ?? hoverTarget;
  const forecast = previewId ? forecasts.get(previewId)?.forecast : undefined;
  const previewUnit = state.units.find((unit) => unit.id === previewId);
  const focusName = previewUnit?.name;

  useEffect(() => {
    if (!playback) return;
    const { frames, index } = playback;
    const timer = window.setTimeout(() => {
      setPlayback(index + 1 < frames.length ? { ...playback, index: index + 1 } : null);
    }, frames[index]!.durationMs);
    return () => window.clearTimeout(timer);
  }, [playback]);

  useEffect(() => {
    if (!replay?.playing) return;
    const last = replay.steps.length - 1;
    if (replay.index >= last) {
      setReplay((prev) => (prev ? { ...prev, playing: false } : null));
      return;
    }
    const timer = window.setTimeout(() => {
      setReplay((prev) => {
        if (!prev || !prev.playing) return prev;
        const nextIndex = prev.index + 1;
        return { ...prev, index: nextIndex, playing: nextIndex < prev.steps.length - 1 };
      });
    }, 850);
    return () => window.clearTimeout(timer);
  }, [replay]);

  function openReplay() {
    if (match.commands.length === 0) return;
    const timeline = buildReplayTimeline(scenario, state.seed, match.commands);
    if (!timeline.ok) {
      setNotice(timeline.error);
      return;
    }
    setPlayback(null);
    cancel();
    setReplay({
      steps: timeline.steps,
      events: timeline.events,
      index: timeline.steps.length - 1,
      playing: false,
    });
  }

  function cancel() {
    setInspectId(null);
    setSelectedId(null);
    setDestinationId(null);
    setTargetId(null);
    setHoverTarget(null);
  }

  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
      if (replay) setReplay(null);
      else if (playback) setPlayback(null);
      else if (inspectId) setInspectId(null);
      else if (selectedId) cancel();
      else {
        setNotice("");
        setFallbackExport(null);
      }
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [replay, playback, selectedId, inspectId]);

  useEffect(() => {
    function toggleThreatKey(event: KeyboardEvent) {
      if ((event.key !== "t" && event.key !== "T") || event.ctrlKey || event.metaKey || event.altKey) return;
      if (document.querySelector("dialog[open]")) return;
      const targetEl = event.target;
      if (
        targetEl instanceof HTMLElement &&
        (targetEl.tagName === "INPUT" ||
          targetEl.tagName === "TEXTAREA" ||
          targetEl.tagName === "SELECT" ||
          targetEl.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      setShowThreat((on) => !on);
    }
    window.addEventListener("keydown", toggleThreatKey);
    return () => window.removeEventListener("keydown", toggleThreatKey);
  }, []);

  function showBoard() {
    if (orders.current) orders.current.scrollTop = 0;
    if (window.matchMedia("(max-width: 930px)").matches) {
      board.current?.scrollIntoView({ block: "nearest" });
    }
  }

  // A phone user may have scrolled past the board to confirm a forecast.
  // Reveal the first impact after layout, then leave scrolling to the player.
  useLayoutEffect(() => {
    if (playback?.index === 0) showBoard();
  }, [playback]);

  function chooseHex(id: string) {
    if (replay) return;
    if (inspected) {
      setInspectId(null);
      return;
    }
    if (!reachable.has(id)) return;
    setDestinationId(id);
    setTargetId(null);
    setHoverTarget(null);
  }

  function chooseUnit(id: string) {
    if (replay || frame || soloTurn) return;
    if (state.outcome || puzzleConcluded) {
      if (state.units.some((entry) => entry.id === id)) {
        showBoard();
        setInspectId(id);
      }
      return;
    }
    if (!inspected && forecasts.has(id)) {
      setTargetId(id);
      return;
    }
    const unit = state.units.find((entry) => entry.id === id);
    if (!unit) return;
    showBoard();
    if (unit.side !== state.activeSide || unit.acted) {
      setInspectId(id);
      return;
    }
    setInspectId(null);
    setSelectedId(id);
    setDestinationId(null);
    setTargetId(null);
    setHoverTarget(null);
  }

  function replaceMatch(replacement: Match, challenge: TacticalChallenge | null = null) {
    supersededExpedition.current = null;
    setCommandError(null);
    setCampaignRun(null);
    setExpeditionRun(null);
    setPuzzleSession(null);
    setPuzzleCompletion(null);
    setActiveChallenge(challenge);
    setChallengeBestRecord(null);
    setFallbackExport(null);
    setMatch(replacement);
    setPlayback(null);
    setReplay(null);
    setMode(replacement.mode);
    setVeteranSetup(Boolean(replacement.veteran));
    setSetup(replacement.scenario);
    setSeedInput(String(replacement.state.seed));
    showBoard();
    cancel();
  }

  // A failed write can be retried after the warning is dismissed. Only retire
  // the checkpoint we replaced, never a more recent save from another tab.
  function finishCampaignWrite(saved: boolean, replacing = false) {
    if (!replacing && supersededExpedition.current === null) return;
    const storage = browserStorage();
    if (!storage) return;
    try {
      const previous = storage.getItem(EXPEDITION_STORAGE_KEY);
      if (replacing) supersededExpedition.current = previous;
      if (saved) {
        if (previous !== null && previous === supersededExpedition.current) clearExpeditionCheckpoint(storage);
        supersededExpedition.current = null;
      }
    } catch {
      // If storage cannot be read, keep the existing checkpoint.
    }
  }

  function applyCampaignOutcome(result: CampaignActionResult) {
    setCommandError(result.ok ? null : result.error);
    if (!result.ok) {
      setNotice(result.error);
      return;
    }
    if (result.checkpoint) finishCampaignWrite(result.checkpoint.ok, result.run.stage === "opening");
    const nextMatch = matchFromCampaign(result.run);
    setExpeditionRun(null);
    setCampaignRun(result.run);
    setPuzzleSession(null);
    setPuzzleCompletion(null);
    setActiveChallenge(null);
    setChallengeBestRecord(null);
    setMatch(nextMatch);
    setMode(nextMatch.mode);
    setSetup(nextMatch.scenario);
    setSeedInput(String(nextMatch.state.seed));
    setPlayback(playbackFor(result.steps));
    setReplay(null);
    if (result.checkpoint && !result.checkpoint.ok) {
      setNotice(result.checkpoint.error);
      setFallbackExport(result.checkpoint.fallbackExport ?? null);
    } else {
      setNotice("");
      setFallbackExport(null);
    }
    showBoard();
    cancel();
  }

  function applyExpeditionOutcome(result: ExpeditionActionResult) {
    setCommandError(result.ok ? null : result.error);
    if (!result.ok) {
      setNotice(result.error);
      return;
    }
    supersededExpedition.current = null;
    const nextMatch = matchFromExpedition(result.expedition);
    setExpeditionRun(result.expedition);
    setCampaignRun(result.expedition.baseCampaign);
    setPuzzleSession(null);
    setPuzzleCompletion(null);
    setActiveChallenge(null);
    setChallengeBestRecord(null);
    setMatch(nextMatch);
    setMode(nextMatch.mode);
    setSetup(nextMatch.scenario);
    setSeedInput(String(nextMatch.state.seed));
    setPlayback(playbackFor(result.steps));
    setReplay(null);
    if (result.checkpoint && !result.checkpoint.ok) {
      setNotice(result.checkpoint.error);
      setFallbackExport(result.checkpoint.fallbackExport ?? null);
    } else {
      setNotice("");
      setFallbackExport(null);
    }
    showBoard();
    cancel();
  }

  function replaceCampaignRun(run: CampaignRun, statusNotice: string, fallback: CampaignExportPayload | null = null) {
    const nextMatch = matchFromCampaign(run);
    setCommandError(null);
    setExpeditionRun(null);
    setCampaignRun(run);
    setPuzzleSession(null);
    setPuzzleCompletion(null);
    setActiveChallenge(null);
    setChallengeBestRecord(null);
    setMatch(nextMatch);
    setPlayback(null);
    setReplay(null);
    setMode(nextMatch.mode);
    setSetup(nextMatch.scenario);
    setSeedInput(String(nextMatch.state.seed));
    setNotice(statusNotice);
    setFallbackExport(fallback);
    showBoard();
    cancel();
  }

  function replaceExpeditionRun(
    expedition: ExpeditionChapter3Run,
    statusNotice: string,
    fallback: ExpeditionExportPayload | null = null,
  ) {
    supersededExpedition.current = null;
    const nextMatch = matchFromExpedition(expedition);
    setCommandError(null);
    setExpeditionRun(expedition);
    setCampaignRun(expedition.baseCampaign);
    setPuzzleSession(null);
    setPuzzleCompletion(null);
    setActiveChallenge(null);
    setChallengeBestRecord(null);
    setMatch(nextMatch);
    setPlayback(null);
    setReplay(null);
    setMode(nextMatch.mode);
    setSetup(nextMatch.scenario);
    setSeedInput(String(nextMatch.state.seed));
    setNotice(statusNotice);
    setFallbackExport(fallback);
    showBoard();
    cancel();
  }

  function begin(nextMode: PlayMode, seed: number, nextScenario = scenario, veteran = match.veteran) {
    const result = startMatch(nextMode, seed, nextScenario, veteran);
    if (!result.ok) {
      setCommandError(result.error);
      setNotice(result.error);
      return;
    }
    replaceMatch(result.match, null);
    setPlayback(playbackFor(result.steps));
    setNotice("");
  }

  function beginChallenge(challenge: TacticalChallenge) {
    const nextScenario = resolveChallengeScenario(challenge);
    const result = startMatch(soloMode(nextScenario), challenge.seed, nextScenario, challenge.veteran);
    if (!result.ok) {
      setCommandError(result.error);
      setNotice(result.error);
      return;
    }
    replaceMatch(result.match, challenge);
    setPlayback(playbackFor(result.steps));
    setNotice("");
  }

  function beginPuzzle(puzzle: TacticalPuzzle) {
    supersededExpedition.current = null;
    const session = startPuzzleSession(puzzle);
    const nextMatch = matchFromPuzzle(session);
    setCommandError(null);
    setCampaignRun(null);
    setExpeditionRun(null);
    setActiveChallenge(null);
    setChallengeBestRecord(null);
    setFallbackExport(null);
    setPuzzleSession(session);
    setPuzzleCompletion(loadPuzzleCompletions(browserStorage())[puzzle.id] ?? null);
    setMatch(nextMatch);
    setPlayback(null);
    setReplay(null);
    setMode(nextMatch.mode);
    setVeteranSetup(false);
    setSetup(nextMatch.scenario);
    setSeedInput(String(nextMatch.state.seed));
    setNotice("");
    showBoard();
    cancel();
  }

  async function copyChallengeCode(code: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
        setNotice(`Challenge code copied: ${code}`);
        return;
      }
    } catch {
      // Fall back to visible status banner.
    }
    setNotice(`Challenge code: ${code}`);
  }

  useEffect(() => {
    if (!activeChallenge || !state.outcome || campaignRun) return;
    const now = new Date();
    const completedAt = formatLocalDateKey(now.getFullYear(), now.getMonth() + 1, now.getDate());
    const summary = summarizeChallengeOutcome(scenario, state, activeChallenge, completedAt);
    if (!summary) return;
    const recorded = recordChallengeCompletion(summary, browserStorage());
    setChallengeBestRecord({ updated: recorded.updated, best: recorded.best });
  }, [activeChallenge, state.outcome, state.round, state.commandCount, scenario, campaignRun]);

  function beginCampaign(seed: number, veteran = false) {
    const started = startCampaignSession(seed, { storage: browserStorage() }, veteran);
    applyCampaignOutcome(started);
  }

  function beginChapter3() {
    if (!campaignRun || frame) return;
    applyExpeditionOutcome(startChapter3Session(campaignRun, { storage: browserStorage() }));
  }

  function beginChapter4() {
    if (!expeditionRun || frame) return;
    const started = startChapter4Session(expeditionRun, { storage: browserStorage() });
    applyExpeditionOutcome(started);
    if (started.ok && started.expedition.chapter4Muster) {
      const roster = started.expedition.chapter4Muster;
      const survivors = roster.filter((entry) => entry.status === "survivor").length;
      const replacements = roster.length - survivors;
      const bonus = started.expedition.chapter4SupplyBonus;
      const musterText =
        `Chapter 4 · The Ashen Causeway mustered (${survivors} surviving, ${replacements} replacement${replacements === 1 ? "" : "s"}${bonus > 0 ? `, +${bonus} Wave 2 supply recovery` : ""}).`;
      setNotice(
        started.checkpoint && !started.checkpoint.ok
          ? `${musterText} ${started.checkpoint.error}`
          : musterText,
      );
    }
  }

  function confirmRouteChoice(routeId: ExpeditionRouteId) {
    if (!expeditionRun || frame) return;
    applyExpeditionOutcome(confirmChapter3RouteDecision(expeditionRun, routeId, { storage: browserStorage() }));
  }

  function confirmCampChoice(timing: CampTimingOption, aid: CivilianAidOption, resonanceEnabled: boolean) {
    if (!expeditionRun || frame) return;
    applyExpeditionOutcome(
      confirmChapter3CampDecision(expeditionRun, timing, aid, resonanceEnabled, { storage: browserStorage() }),
    );
  }

  function confirmWaveChoice(decision: WaveDecision, reserveSubstitution: ReserveSubstitution | null) {
    if (!expeditionRun || frame) return;
    applyExpeditionOutcome(
      confirmChapter3WaveStandOrWithdraw(expeditionRun, decision, reserveSubstitution, { storage: browserStorage() }),
    );
  }

  function startFromForm() {
    const seed = Number(seedInput);
    if (seedInput.trim() === "" || !Number.isInteger(seed) || seed < 0 || seed > 0xffff_ffff) {
      setNotice("Enter a whole-number seed from 0 to 4294967295.");
      return;
    }
    begin(mode, seed, setup, veteranSetup);
  }

  function freshSeed() {
    const candidate = crypto.getRandomValues(new Uint32Array(1))[0];
    return candidate === state.seed ? (candidate + 1) >>> 0 : candidate;
  }

  function restartWithNewSeed() {
    if (campaignRun) beginCampaign(freshSeed(), Boolean(campaignRun.veteran));
    else begin(match.mode, freshSeed());
  }

  function commit(command: Command) {
    if (frame) return;
    if (puzzleSession) {
      const result = applyPuzzleCommand(puzzleSession, command);
      setCommandError(result.ok ? null : result.error);
      if (!result.ok) {
        setNotice(result.error);
        return;
      }
      setPuzzleSession(result.session);
      setMatch(matchFromPuzzle(result.session));
      setPlayback(playbackFor(result.steps));
      setNotice("");
      cancel();
      if (result.session.status === "solved") {
        const now = new Date();
        const solvedAt = formatLocalDateKey(now.getFullYear(), now.getMonth() + 1, now.getDate());
        const saved = recordPuzzleSolve(
          result.session.puzzle.id,
          result.session.playerOrders,
          solvedAt,
          browserStorage(),
        );
        setPuzzleCompletion(saved.record);
      }
      return;
    }
    if (expeditionRun) {
      applyExpeditionOutcome(playExpeditionOrder(expeditionRun, command, { storage: browserStorage() }));
      return;
    }
    if (campaignRun) {
      applyCampaignOutcome(playCampaignOrder(campaignRun, command, { storage: browserStorage() }));
      return;
    }
    const result = playOrder(match, command);
    setCommandError(result.ok ? null : result.error);
    if (!result.ok) {
      setNotice(result.error);
      return;
    }
    setMatch(result.match);
    setPlayback(playbackFor(result.steps));
    setNotice("");
    cancel();
  }

  function resumeSolo() {
    if (frame) return;
    if (expeditionRun) {
      applyExpeditionOutcome(advanceExpeditionAiTurn(expeditionRun, { storage: browserStorage() }));
      return;
    }
    if (campaignRun) {
      applyCampaignOutcome(advanceCampaignAiTurn(campaignRun, { storage: browserStorage() }));
      return;
    }
    const result = advanceSoloTurn(match);
    setCommandError(result.ok ? null : result.error);
    if (!result.ok) {
      setNotice(result.error);
      return;
    }
    setMatch(result.match);
    setPlayback(playbackFor(result.steps));
    setNotice("");
    cancel();
  }

  function confirmOpeningCart(option: OpeningCartOption) {
    if (!campaignRun || frame) return;
    applyCampaignOutcome(confirmCampaignDecision(
      campaignRun,
      { step: "opening_cart", option },
      { storage: browserStorage() },
    ));
  }

  function confirmMusterEscort(option: EscortSlotOption) {
    if (!campaignRun || frame) return;
    applyCampaignOutcome(confirmCampaignDecision(
      campaignRun,
      { step: "muster_escort", option },
      { storage: browserStorage() },
    ));
  }

  function confirmCrossingFlank(option: CrossingFlankOption) {
    if (!campaignRun || frame) return;
    applyCampaignOutcome(confirmCampaignDecision(
      campaignRun,
      { step: "crossing_flank", option },
      { storage: browserStorage() },
    ));
  }

  const serialized = () => exportSave(scenario, state.seed, match.mode, match.commands, match.veteran);

  function saveLocally() {
    try {
      localStorage.setItem(storageKey(scenario), serialized());
      setNotice("Saved in this browser.");
    } catch {
      setNotice("The browser could not write the save. Export JSON to keep this match.");
    }
  }

  function saveCampaignLocally() {
    if (!campaignRun) return;
    const outcome = saveCampaignCheckpoint(campaignRun, browserStorage());
    if (outcome.ok) {
      finishCampaignWrite(true);
      setFallbackExport(null);
      setNotice("Campaign saved in this browser.");
    } else {
      setFallbackExport(outcome.fallbackExport ?? null);
      setNotice(outcome.error);
    }
  }

  function restore(json: string, expected?: Scenario) {
    const result = importSave(expected ?? [...scenarios, redGorgeResonance, twinFordsResonanceV2, stoneGateResonance], json);
    if (!result.ok) {
      setCommandError(result.error);
      setNotice(result.error);
      return;
    }
    replaceMatch({
      scenario: result.scenario, mode: result.save.mode, veteran: result.save.veteran, state: result.state, commands: result.save.commands, events: result.events,
    });
    setNotice("Match restored.");
  }

  function loadLocally(selectedScenario: Scenario) {
    try {
      const saved = localStorage.getItem(storageKey(selectedScenario));
      if (saved === null) setNotice(`No saved match for ${selectedScenario.name} in this browser.`);
      else restore(saved, selectedScenario);
    } catch {
      setNotice("This browser could not read the save.");
    }
  }

  function saveExpeditionLocally() {
    if (!expeditionRun) return;
    const outcome = saveExpeditionCheckpoint(expeditionRun, browserStorage());
    if (outcome.ok) {
      setFallbackExport(null);
      setNotice("Chapter 3 expedition saved in this browser.");
    } else {
      setFallbackExport(outcome.fallbackExport ?? null);
      setNotice(outcome.error);
    }
  }

  function loadCampaignLocally() {
    const savedExp = loadExpeditionCheckpoint(browserStorage());
    if (savedExp.ok) {
      replaceExpeditionRun(
        savedExp.expedition,
        savedExp.expedition.ashenCauseway ? "Chapter 4 expedition restored." : "Chapter 3 expedition restored.",
      );
      return;
    }
    const loaded = loadCampaignCheckpoint(browserStorage());
    if (!loaded.ok) {
      setCommandError(loaded.error);
      setNotice(loaded.error);
      return;
    }
    replaceCampaignRun(loaded.run, "Campaign restored.");
  }

  function loadExpeditionLocally() {
    const loaded = loadExpeditionCheckpoint(browserStorage());
    if (!loaded.ok) {
      setCommandError(loaded.error);
      setNotice(loaded.error);
      return;
    }
    replaceExpeditionRun(
      loaded.expedition,
      loaded.expedition.ashenCauseway ? "Chapter 4 expedition restored." : "Chapter 3 expedition restored.",
    );
  }

  function triggerJsonDownload(payload: { filename: string; json: string }, statusMessage: string) {
    const url = URL.createObjectURL(new Blob([payload.json], { type: "application/json" }));
    const download = document.createElement("a");
    download.href = url;
    download.download = payload.filename;
    download.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    setNotice(statusMessage);
  }

  function downloadSave() {
    triggerJsonDownload({ filename: `${saveName(scenario)}-save.json`, json: serialized() }, "Match exported as JSON.");
  }

  function downloadCampaignSave(payload?: CampaignExportPayload | ExpeditionExportPayload) {
    const targetPayload = payload ?? (expeditionRun
      ? createExpeditionExportPayload(expeditionRun)
      : campaignRun
        ? createCampaignExportPayload(campaignRun)
        : null);
    if (!targetPayload) return;
    triggerJsonDownload(targetPayload, expeditionRun ? "Chapter 3 expedition exported as JSON." : "Campaign exported as JSON.");
  }

  async function uploadSave(file: File) {
    try {
      restore(await file.text());
    } catch {
      setNotice("This file could not be read.");
    }
  }

  async function uploadCampaignSave(file: File) {
    try {
      const text = await file.text();
      let isExpedition = false;
      try {
        const parsed = JSON.parse(text) as { fileType?: unknown };
        isExpedition = parsed?.fileType === EXPEDITION_FILE_TYPE;
      } catch {
        isExpedition = false;
      }
      if (isExpedition) {
        const importedExp = importExpeditionIntoStorage(text, browserStorage());
        if (!importedExp.ok) {
          setCommandError(importedExp.error);
          setNotice(importedExp.error);
          return;
        }
        const chapterLabel = importedExp.expedition.ashenCauseway ? "Chapter 4" : "Chapter 3";
        replaceExpeditionRun(
          importedExp.expedition,
          importedExp.persisted ? `${chapterLabel} expedition restored.` : importedExp.storageError ?? `${chapterLabel} expedition restored (storage unavailable).`,
          importedExp.fallbackExport ?? null,
        );
        return;
      }
      const imported = importCampaignIntoStorage(text, browserStorage());
      if (!imported.ok) {
        setCommandError(imported.error);
        setNotice(imported.error);
        return;
      }
      // Keep the last durable expedition until a replacement campaign is safely stored.
      finishCampaignWrite(imported.persisted, true);
      replaceCampaignRun(
        imported.run,
        imported.persisted ? "Campaign restored." : imported.storageError ?? "Campaign restored (storage unavailable).",
        imported.fallbackExport ?? null,
      );
    } catch {
      setNotice("This campaign file could not be read.");
    }
  }

  const activeVeteran = Boolean(expeditionRun?.baseCampaign.veteran || campaignRun?.veteran || (!campaignRun && match.veteran));
  const currentShareCode = !campaignRun && !puzzleSession
    ? activeChallenge?.code ?? challengeForMatch(scenario, state.seed, Boolean(match.veteran))?.code ?? null
    : null;
  const campaignEyebrow = puzzleSession
    ? `Tactical Drill 0${puzzleSession.puzzle.number} · ${puzzleSession.puzzle.mechanicTag}`
    : expeditionRun
      ? expeditionRun.ashenCauseway
        ? `Campaign${activeVeteran ? " · Veteran" : ""} · Chapter 4 · The Ashen Causeway`
        : `Campaign${activeVeteran ? " · Veteran" : ""} · Chapter 3 · The Stone Gate`
      : campaignRun
        ? campaignRun.stage === "opening" || campaignRun.stage === "red_gorge" || campaignRun.stage === "muster" || campaignRun.stage === "deployment"
          ? `Campaign${activeVeteran ? " · Veteran" : ""} · Battle 1 of 3`
          : `Campaign${activeVeteran ? " · Veteran" : ""} · Battle 2 of 3`
        : activeChallenge?.dateKey
          ? `Daily Challenge · ${activeChallenge.dateKey}${activeVeteran ? " · Veteran" : ""}`
          : activeChallenge
            ? `Challenge · ${activeChallenge.code}`
            : match.veteran ? "Regimental Warfare · Veteran" : "Regimental Warfare";

  const resultAnalytics = useMemo(() => {
    if (campaignRun || puzzleSession || !state.outcome || frame || match.commands.length === 0) return null;
    const computed = computeMatchAnalytics(scenario, state.seed, match.commands);
    return computed.ok ? computed.analytics : null;
  }, [campaignRun, puzzleSession, state.outcome, state.seed, frame, scenario, match.commands]);

  return (
    <main className="command-deck mx-auto w-full" data-testid="game-shell" data-mode={match.mode} data-difficulty={activeVeteran ? "veteran" : "standard"}
      data-scenario={scenario.scenarioId} data-landscape={slug} data-variant={scenario.resonance?.variantId}
      data-challenge={activeChallenge?.code} data-puzzle={puzzleSession?.puzzle.id} data-puzzle-status={puzzleSession?.status}
      data-campaign={campaignRun?.campaignId} data-campaign-stage={expeditionRun ? `${expeditionRun.ashenCauseway ? "ch4" : "ch3"}:${expeditionRun.stage}` : campaignRun?.stage}
      data-seed={state.seed} data-round={state.round} data-active-side={state.activeSide}
      data-command-count={state.commandCount} data-rng-state={state.rngState}>
      <header className="deck-header">
        <div className="wordmark">
          <MatchMenu scenario={scenario} direct={Boolean(opening.scene || directCampaign || directMode || seeded || directScenario || challengeParam || puzzleParam || query.has("board"))}
            inProgress={state.commandCount > 0 && !state.outcome}
            campaignRun={campaignRun}
            activePuzzleId={puzzleSession?.puzzle.id ?? null}
            veteran={match.veteran}
            onStart={(nextMode, battlefield, veteran) => begin(nextMode, freshSeed(), battlefield, veteran)}
            onStartChallenge={beginChallenge}
            onStartPuzzle={beginPuzzle}
            onLoad={loadLocally}
            campaignSeed={directCampaign && seeded ? initialSeed : undefined}
            onStartCampaign={(veteran = false) => beginCampaign(directCampaign && seeded ? initialSeed : freshSeed(), veteran)}
            onResumeCampaign={loadCampaignLocally}
            onImportCampaign={uploadCampaignSave} />
          <div><div className="eyebrow">{campaignEyebrow}</div><h1>{puzzleSession ? puzzleSession.puzzle.title : scenario.name}</h1></div>
        </div>
        <div className="turn-status" data-testid="round-indicator">
          <span data-side={actingSide}><Icon name={actingSide === "attacker" ? "orders" : "shield"} />
            {sideName(actingSide)}{winner ? " win" : ""}
          </span>
          <span>Round {replayStep ? viewState.round : frame?.round ?? state.round} / {scenario.rules.maxRounds}</span>
          {quartz && <div className="quartz" aria-label="Quartz remaining">
            <span>Quartz</span>
            {(["attacker", "defender"] as const).map(side => (
              <strong key={side} data-side={side} data-testid={`quartz-${side}`}>
                {sideName(side)} <b>{quartz[side]}</b>
              </strong>
            ))}
          </div>}
        </div>
        <div className="turn-controls">
          <div className="turn-tools">
            <Sound frame={frame} winner={winner} defeat={soloDefeat} />
            <button
              type="button"
              className="tool"
              data-testid="threat-overlay-btn"
              aria-pressed={showThreat}
              aria-label="Enemy threat overlay"
              title="Enemy threat overlay (T)"
              onClick={() => setShowThreat((on) => !on)}
            >
              <Icon name="target" />
            </button>
            <KeyboardHelp />
            <CodexDialog scenario={scenario} />
            <FieldGuide key={scenario.resonance?.variantId ?? scenario.scenarioId} scenario={scenario} />
          </div>
          {soloTurn
            ? <button className="action-button primary-action" disabled={!!frame || !!replay} onClick={resumeSolo}>Run {opponent} turn</button>
            : <button className="action-button primary-action" data-testid="end-turn-btn"
                disabled={!!frame || !!replay || !!state.outcome || puzzleConcluded} onClick={() => commit({ type: "end_turn" })}>
                {scenario.resonance ? "End Turn (Pass)" : "End turn"} <Icon name="turn" />
              </button>}
        </div>
      </header>
      <div className="deck-layout">
        <aside className="army-panel">
          <section className="field-card tower-card" aria-labelledby="tower-heading" data-contested={towerContested}>
            <div className="tower-image"><span className="eyebrow">Objective &nbsp; / &nbsp; {state.tower.hex}</span></div>
            <div className="brief">
              <div className="card-title">
                <h2 id="tower-heading">{scenario.terrainTypes.tower.label}</h2>
                <p className="tower-number" data-testid="tower-cp">{points} <span>/ {state.tower.maxPoints} CP</span></p>
              </div>
              <progress aria-label={`${target} capture points`} value={points} max={state.tower.maxPoints} />
              <p className="field-help">{winner
                ? `${sideName(winner)} won in round ${state.round}.`
                : actingSide === "attacker"
                  ? `Capture with infantry or defeat all defenders by round ${scenario.rules.maxRounds}. If the ${commanderTitle(scenario)} falls, you lose immediately.`
                  : `Hold through round ${scenario.rules.maxRounds} or defeat the ${commanderTitle(scenario)}. Drive capturers off the ${target} to reset it.`}</p>
              {towerContested && <p className="warning">Capture in progress · {points} points left</p>}
            </div>
          </section>
          <Regiments scenario={scenario} units={army} disabled={!!frame || !!replay || !!state.outcome || puzzleConcluded || soloTurn}
            selectedId={inspectId ?? selectedId} choose={chooseUnit} campaignRun={campaignRun} expedition={expeditionRun} />
        </aside>
        <section ref={board} className="map-frame" aria-label="Battlefield">
          <TacticalBoard
            scenario={scenario} state={viewState} towerContested={towerContested}
            escortUnitId={!expeditionRun && campaignRun && (campaignRun.stage === "twin_fords" || campaignRun.stage === "complete") ? campaignRun.deployment?.escortUnitId ?? null : null}
            honouredUnitIds={honouredActiveUnitIds(campaignRun, undefined,
              expeditionRun?.chapter4Muster ?? (expeditionRun?.waveEncounter?.wave2State ? expeditionRun.waveEncounter.wave2Roster : expeditionRun?.baseMuster),
              expeditionRun)}
            selectedId={replay ? null : inspectId ?? selectedId} targetId={replay || inspected ? null : targetId}
            previewTargetId={replay || inspected ? null : previewId} previewAura={!replay && !inspected && Boolean(forecast?.bonusHits)}
            coverage={!replay && inspected ? inspectRange(scenario, state, inspected) : undefined}
            enemyThreat={showThreat && !inspected ? enemyThreatHexes(scenario, viewState, viewState.activeSide) : undefined}
            path={replay || inspected ? [] : plan?.path ?? []} frame={frame} frameIndex={playback?.index}
            reachable={replay || inspected ? new Set() : reachable} attackable={new Set(replay || inspected ? [] : forecasts.keys())} onHex={chooseHex} onUnit={chooseUnit}
            onTargetPreview={setHoverTarget}
          />
          {replay && (
            <ReplayTheater
              scenario={scenario}
              steps={replay.steps}
              index={replay.index}
              playing={replay.playing}
              onSeek={(nextIndex) => setReplay((prev) => (prev ? { ...prev, index: nextIndex, playing: false } : null))}
              onTogglePlay={() =>
                setReplay((prev) => {
                  if (!prev) return null;
                  const atEnd = prev.index >= prev.steps.length - 1;
                  return {
                    ...prev,
                    index: !prev.playing && atEnd ? 0 : prev.index,
                    playing: !prev.playing,
                  };
                })
              }
              onExit={() => setReplay(null)}
            />
          )}
          {scenario.resonance && <ReadinessLegend />}
          <div className="map-legend">
            {inspected ? <><span><i className="legend-move" /> Move · blue fill</span>
              <span><i className="legend-threat" /> Threat · dashed edge</span></>
              : showThreat ? <><span><i className="legend-threat-melee" /> Enemy melee</span>
              <span><i className="legend-threat-ranged" /> Enemy battery</span>
              <span><i className="legend-threat-both" /> Both</span></> : <>
            <span><i className={`legend-${faction(scenario, "attacker")}`} /> Attackers</span>
            <span><i className={`legend-${faction(scenario, "defender")}`} /> Defenders</span>
            <span><i className="legend-cover" /> Cover</span>
            <span><i className="legend-banner" /> Banner aura</span></>}
          </div>
        </section>
        <aside ref={orders} className="orders-panel">
          {puzzleSession && (
            <PuzzleBriefingCard
              session={puzzleSession}
              completion={puzzleCompletion}
              onReset={() => beginPuzzle(puzzleSession.puzzle)}
              onSelectPuzzle={beginPuzzle}
            />
          )}
          <section className="field-card selection-card" aria-labelledby="orders-heading">
            <h2 id="orders-heading"><Icon name="orders" /> {inspected ? "Inspection" : "Field orders"}</h2>
            {inspected ? <Inspector scenario={scenario} unit={inspected} close={() => setInspectId(null)} campaignRun={campaignRun} expedition={expeditionRun} /> : selected && plan ? (
              <>
                <OrdersPortrait scenario={scenario} unit={selected} campaignRun={campaignRun} expedition={expeditionRun} />
                <dl className="order-details">
                  <div><dt>Strength</dt><dd>{selected.strength} / {selected.maxStrength}</dd></div>
                  <div><dt>Route</dt><dd>{selected.hex} → <span data-testid="planned-hex">{plan.hex}</span></dd></div>
                  <div><dt>Move cost</dt><dd>{plan.cost} / {scenario.roles[selected.role].move}</dd></div>
                  {terrain && <div><dt>{terrain.label}</dt><dd>{terrain.defenseStars} cover</dd></div>}
                </dl>
                {!(scenario.resonance && selected.role === "battery") && <p className="field-help">{capture
                  ? `Capture removes ${Math.min(selected.strength, points)} of the ${target}’s ${points} remaining points.`
                  : selected.role === "battery"
                    ? plan.cost > 0 ? "A battery cannot fire after moving."
                      : `Fire from here at range ${battery.minRange}–${battery.maxRange}, or move and wait.`
                    : attack ? "Review the forecast before you commit."
                      : forecasts.size ? "Choose an outlined enemy to preview an attack."
                      : "Pick a gold hex to preview a move."}</p>}
                {scenario.resonance && <ResonanceOrders scenario={scenario} state={state} caster={selected}
                  path={plan.path} commit={commit} target={previewUnit} forecast={forecast} locked={!!attack}
                  hasTargets={forecasts.size > 0} />}
                <div className="control-buttons">
                  {attack && <button className="action-button primary-action commit" onClick={() => commit(attack)}>Attack {focusName}</button>}
                  {capture && <button className="action-button primary-action commit" onClick={() => commit(capture)}>Capture {target}</button>}
                  <button className={`action-button ${!attack && !capture ? "primary-action" : ""}`}
                    data-tune={!!selected.readiness && plan.path.length === 1} onClick={() => commit({
                    type: "unit_action", action: "wait", unitId: selected.id, path: plan.path,
                  })}>{plan.path.length > 1 ? scenario.resonance ? "Move + Wait" : "Move & wait"
                    : selected.readiness ? "Wait (Tune)" : "Wait"}</button>
                  <button className="action-button" onClick={() => setInspectId(targetId ?? selected.id)}>
                    {targetId ? "Inspect target" : "Inspect regiment"}
                  </button>
                  <button className="action-button" onClick={cancel}>Cancel preview</button>
                </div>
              </>
            ) : frame ? (
              <div className="playback">
                <p aria-live="polite">{frame.type === "move"
                  ? `${actor?.name} moves to ${frame.path.at(-1)}`
                  : frame.type === "resonance" ? `${frame.cue} · ${actor?.name}`
                  : `${actor?.name} ${frame.fracture ? "casts Fracture Note" : frame.strike.retaliation ? "counters" : "attacks"} at ${frame.to}`}</p>
                {frame.type === "strike" && frame.wardBurned && <p className="warning">Ward spent · {frame.strike.loss} loss</p>}
                {frame.type === "strike" && frame.scattered && <p className="warning">{frame.strike.targetUnitId} scattered</p>}
                <button className="action-button" onClick={() => setPlayback(null)}>Skip animation <Icon name="turn" /></button>
              </div>
            ) : (
              <div className="next-order">
                <h3>
                  {puzzleConcluded
                    ? puzzleSession?.status === "solved" ? "Drill solved" : "Drill failed"
                    : winner ? "Battle complete" : soloTurn ? `${opponent} turn` : ready ? "Select a regiment" : "Orders complete"}
                </h3>
                <p className="field-help">
                  {puzzleConcluded
                    ? puzzleSession?.message
                    : winner
                      ? campaignRun?.stage === "muster"
                        ? "Red Gorge concluded. Review the muster report to march on Twin Fords."
                        : campaignRun?.stage === "complete"
                          ? "Review the expedition record or restart the campaign."
                          : "Restart with this seed or begin a new match."
                      : soloTurn ? `Run the ${opponent} turn to resume your match.`
                      : ready ? "Choose a ready unit to give orders. Select an enemy or acted unit to inspect its range."
                      : "End your turn to pass play to the other army."}
                </p>
                {winner && !puzzleSession && <div className="control-buttons">
                  {expeditionRun?.stage === "expedition_complete" ? (
                    <button className="action-button primary-action" onClick={() => expeditionResultDialog.current?.showModal()}>
                      {expeditionRun.ashenCauseway
                        ? "View Chapter 4 ending"
                        : expeditionRun.waveEncounter?.stage === "stand_or_withdraw"
                          ? "Stand or withdraw"
                          : "View Chapter 3 ending"}
                    </button>
                  ) : campaignRun?.stage === "muster" ? (
                    <button className="action-button primary-action" onClick={() => musterDialog.current?.showModal()}>
                      Open muster &amp; escort
                    </button>
                  ) : campaignRun?.stage === "deployment" ? (
                    <button className="action-button primary-action" onClick={() => deploymentDialog.current?.showModal()}>
                      Choose crossing flank
                    </button>
                  ) : campaignRun?.stage === "complete" ? (
                    <button className="action-button primary-action" onClick={() => campaignResultDialog.current?.showModal()}>
                      View expedition record
                    </button>
                  ) : (
                    <button className="action-button primary-action" onClick={() => resultDialog.current?.showModal()}>
                      View result
                    </button>
                  )}
                  <button className="action-button" onClick={() => campaignRun ? beginCampaign(campaignRun.seed, Boolean(campaignRun.veteran)) : begin(match.mode, state.seed)}>
                    Restart same seed
                  </button>
                  <button className="action-button" onClick={restartWithNewSeed}>New seed</button>
                </div>}
                {!puzzleSession && !replay && !frame && match.commands.length > 0 && (
                  <div className="control-buttons" style={{ marginTop: "8px" }}>
                    <button type="button" className="action-button" data-testid="open-replay-btn" onClick={openReplay}>
                      Review replay ({match.commands.length} {match.commands.length === 1 ? "order" : "orders"})
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
          {!scenario.resonance && !inspected && forecast && focusName && <ForecastPanel forecast={forecast} target={focusName} />}
          <CombatLog scenario={scenario} events={visibleEvents} />
          {puzzleSession ? null : expeditionRun ? (
            <ExpeditionControls
              expedition={expeditionRun}
              onSave={saveExpeditionLocally}
              onLoad={loadExpeditionLocally}
              onExport={() => downloadCampaignSave()}
              onImport={uploadCampaignSave}
              onRestartCampaign={() => beginCampaign(expeditionRun.seed, Boolean(expeditionRun.baseCampaign.veteran))}
              onOpenMemorial={() => {
                if (memorialDialog.current && !memorialDialog.current.open) {
                  memorialDialog.current.showModal();
                  memorialDialog.current.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
                  memorialDialog.current.scrollTop = 0;
                }
              }}
              onOpenStageDialog={
                expeditionRun.stage === "route_select"
                  ? () => expeditionRouteDialog.current?.showModal()
                  : expeditionRun.stage === "camp_timing"
                    ? () => expeditionCampDialog.current?.showModal()
                    : expeditionRun.stage === "expedition_complete"
                      ? () => expeditionResultDialog.current?.showModal()
                      : undefined
              }
            />
          ) : campaignRun ? (
            <CampaignControls
              run={campaignRun}
              onRestartSameSeed={() => beginCampaign(campaignRun.seed, Boolean(campaignRun.veteran))}
              onRestartNewSeed={() => beginCampaign(freshSeed(), Boolean(campaignRun.veteran))}
              onSave={saveCampaignLocally}
              onLoad={loadCampaignLocally}
              onExport={() => downloadCampaignSave()}
              onImport={uploadCampaignSave}
              onOpenStageDialog={
                campaignRun.stage === "opening"
                  ? () => openingDialog.current?.showModal()
                  : campaignRun.stage === "muster"
                    ? () => musterDialog.current?.showModal()
                    : campaignRun.stage === "deployment"
                      ? () => deploymentDialog.current?.showModal()
                      : campaignRun.stage === "complete"
                        ? () => campaignResultDialog.current?.showModal()
                        : undefined
              }
              onOpenMemorial={() => {
                if (memorialDialog.current && !memorialDialog.current.open) {
                  memorialDialog.current.showModal();
                  memorialDialog.current.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
                  memorialDialog.current.scrollTop = 0;
                }
              }}
            />
          ) : (
            <MatchControls veteran={veteranSetup} onVeteran={setVeteranSetup} scenario={setup} onScenario={choice => {
              setSetup(choice);
              if (setup.scenarioId !== choice.scenarioId) setMode(soloMode(choice));
            }} mode={mode} seed={seedInput} onMode={setMode} onSeed={setSeedInput} onStart={startFromForm}
              onRestart={() => activeChallenge ? beginChallenge(activeChallenge) : begin(match.mode, state.seed)} onNewSeed={restartWithNewSeed}
              onSave={saveLocally} onLoad={() => loadLocally(setup)} onExport={downloadSave} onImport={uploadSave}
              shareCode={currentShareCode} onCopyCode={(code) => { void copyChallengeCode(code); }} />
          )}
        </aside>
      </div>
      {notice && (
        <div className="field-notice" role="region" aria-label="Status notice">
          <span role="status">{notice}</span>
          {fallbackExport && (
            <button type="button" className="action-button notice-export" onClick={() => downloadCampaignSave(fallbackExport)}>
              Export campaign JSON
            </button>
          )}
          <button type="button" className="notice-dismiss" aria-label="Dismiss notice" onClick={() => { setNotice(""); setFallbackExport(null); }}>
            <Icon name="close" />
          </button>
        </div>
      )}
      {!campaignRun && !puzzleSession && state.outcome && !frame && <ResultDialog dialog={resultDialog} scenario={scenario}
        onAdvance={scenario.scenarioId === redGorge.scenarioId && winner === "defender"
          ? () => begin(match.mode === "local_two_player" ? match.mode : soloMode(twinFords), state.seed, twinFords)
          : scenario.scenarioId === twinFords.scenarioId && winner === "attacker"
            ? () => begin(match.mode === "local_two_player" ? match.mode : soloMode(stoneGate), state.seed, stoneGate)
            : scenario.scenarioId === stoneGate.scenarioId && winner === "attacker"
              ? () => begin(match.mode === "local_two_player" ? match.mode : soloMode(ashenCauseway), state.seed, ashenCauseway)
              : undefined}
        advanceLabel={
          scenario.scenarioId === stoneGate.scenarioId
            ? "Next battle · The Ashen Causeway"
            : scenario.scenarioId === twinFords.scenarioId
              ? "Next battle · The Stone Gate"
              : "Next battle · Twin Fords"
        }
        onReplay={match.commands.length > 0 ? openReplay : undefined}
        analytics={resultAnalytics}
        challenge={activeChallenge}
        challengeBest={challengeBestRecord?.best ?? null}
        challengeUpdated={challengeBestRecord?.updated ?? false}
        onCopyCode={(code) => { void copyChallengeCode(code); }}
        outcome={state.outcome} round={state.round} seed={state.seed}
        onRestart={() => activeChallenge ? beginChallenge(activeChallenge) : begin(match.mode, state.seed)} onNewSeed={restartWithNewSeed} />}
      {campaignRun && campaignRun.stage === "opening" && !frame && (
        <OpeningCartDialog
          dialog={openingDialog}
          run={campaignRun}
          onConfirm={confirmOpeningCart}
          onExport={() => downloadCampaignSave()}
        />
      )}
      {campaignRun && campaignRun.stage === "muster" && !frame && (
        <MusterDialog
          dialog={musterDialog}
          run={campaignRun}
          onConfirmEscort={confirmMusterEscort}
          onExport={() => downloadCampaignSave()}
        />
      )}
      {campaignRun && campaignRun.stage === "deployment" && !frame && (
        <DeploymentDialog
          dialog={deploymentDialog}
          run={campaignRun}
          onConfirmFlank={confirmCrossingFlank}
          onExport={() => downloadCampaignSave()}
        />
      )}
      {campaignRun && !expeditionRun && campaignRun.stage === "complete" && !frame && (
        <CampaignResultDialog
          dialog={campaignResultDialog}
          run={campaignRun}
          onContinueChapter3={beginChapter3}
          onRestartSameSeed={() => beginCampaign(campaignRun.seed, Boolean(campaignRun.veteran))}
          onRestartNewSeed={() => beginCampaign(freshSeed(), Boolean(campaignRun.veteran))}
          onExport={() => downloadCampaignSave()}
        />
      )}
      {expeditionRun && expeditionRun.stage === "route_select" && !frame && (
        <ExpeditionRouteDialog
          dialog={expeditionRouteDialog}
          expedition={expeditionRun}
          onConfirmRoute={confirmRouteChoice}
          onExport={() => downloadCampaignSave()}
        />
      )}
      {expeditionRun && expeditionRun.stage === "camp_timing" && !frame && (
        <ExpeditionCampDialog
          dialog={expeditionCampDialog}
          expedition={expeditionRun}
          onConfirmCamp={confirmCampChoice}
          onExport={() => downloadCampaignSave()}
        />
      )}
      {expeditionRun && expeditionRun.stage === "expedition_complete" && !frame && (
        <ExpeditionResultDialog
          dialog={expeditionResultDialog}
          expedition={expeditionRun}
          onConfirmWaveDecision={confirmWaveChoice}
          onContinueChapter4={beginChapter4}
          onRestartCampaign={() => beginCampaign(expeditionRun.seed, Boolean(expeditionRun.baseCampaign.veteran))}
          onExport={() => downloadCampaignSave()}
        />
      )}
      {campaignRun && <CampaignMemorialDialog dialog={memorialDialog} run={campaignRun} expedition={expeditionRun} />}
    </main>
  );
}
