import { useLayoutEffect } from "react";
import { deriveCampaignServiceHistory } from "../engine/campaignHistory";
import type { CampaignRun } from "../engine/campaignLog";
import { deriveCampaignMemorialAndHonours } from "../engine/campaignMemorial";
import { getCampaignOfficerRoster } from "../engine/campaignOfficers";
import type { ExpeditionChapter3Run } from "../engine/campaignRoutes";
import type { BoardFrame } from "./boardPlayback";
import type { Match } from "./match";

function snapshot(
  { state, mode }: Match,
  frame: BoardFrame | undefined,
  lastCommandError: string | null,
  campaignRun: CampaignRun | null,
  expeditionRun: ExpeditionChapter3Run | null,
) {
  const { scenarioId, variantId, round, activeSide, seed, rngState, commandCount, tower, quartz, units } = state;
  const campaignHistory = campaignRun ? deriveCampaignServiceHistory(campaignRun, undefined, expeditionRun) : null;
  return {
    schemaVersion: "1.0.0", scenarioId, variantId: variantId ?? null, mode, round, activeSide, seed,
    rngState, commandCount, tower, quartz: quartz ?? null, units, lastCommandError,
    campaign: campaignRun && campaignHistory ? {
      campaignId: campaignRun.campaignId,
      campaignVersion: campaignRun.campaignVersion,
      contentVersion: campaignRun.contentVersion,
      encounterId: campaignRun.encounterId,
      encounterVersion: campaignRun.encounterVersion,
      stage: campaignRun.stage,
      seed: campaignRun.seed,
      veteran: Boolean(campaignRun.veteran),
      choices: campaignRun.choices,
      decisions: campaignRun.decisions,
      redGorgeOutcome: campaignRun.redGorge.state.outcome,
      twinFordsOutcome: campaignRun.twinFords?.state.outcome ?? null,
      roster: campaignRun.muster?.roster ?? null,
      officers: getCampaignOfficerRoster(campaignRun),
      serviceHistory: campaignHistory,
      memorial: deriveCampaignMemorialAndHonours(campaignRun, campaignHistory, undefined, undefined, expeditionRun),
      ending: campaignRun.ending,
    } : null,
    expedition: expeditionRun ? {
      fileType: expeditionRun.fileType,
      routesVersion: expeditionRun.routesVersion,
      stage: expeditionRun.stage,
      seed: expeditionRun.seed,
      startingSupplies: expeditionRun.startingSupplies,
      remainingSupplies: expeditionRun.remainingSupplies,
      routeId: expeditionRun.selectedRoute?.routeId ?? null,
      campTiming: expeditionRun.selectedTiming?.timing ?? null,
      civilianAid: expeditionRun.selectedAid?.aid ?? null,
      resonanceEnabled: expeditionRun.resonanceEnabled,
      stoneGateOutcome: expeditionRun.stoneGateOutcome,
      waveDecision: expeditionRun.waveEncounter?.decision ?? null,
      wave2Held: expeditionRun.waveEncounter?.reward.wave2Held ?? null,
      reserveRelieved: Boolean(expeditionRun.waveEncounter?.reserveSubstitution),
      chapter4Active: Boolean(expeditionRun.ashenCauseway),
      ashenCausewayOutcome: expeditionRun.ashenCausewayOutcome,
    } : null,
    playback: frame ? {
      type: frame.type, side: frame.side, round: frame.round, durationMs: frame.durationMs, eventsShown: frame.eventsShown,
      towerPoints: frame.towerPoints, units: frame.units, quartz: frame.quartz ?? null,
      cue: frame.type === "resonance" ? frame.cue : null,
      unitId: frame.type === "strike" ? frame.strike.attackerId : frame.unitId,
      retaliation: frame.type === "strike" && frame.strike.retaliation,
      wardBurned: frame.type === "strike" && frame.wardBurned,
    } : null,
  };
}

declare global {
  interface Window {
    readonly __RWE_INSPECT__?: Readonly<ReturnType<typeof snapshot>>;
  }
}

function freezeTree<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freezeTree(child);
    Object.freeze(value);
  }
  return value;
}

// Top-level fields describe the committed match. Playback describes the current visual frame.
// Clone only on demand. Neither consumers nor the freezer ever touch a live engine object.
export function useInspection(
  match: Match,
  frame: BoardFrame | undefined,
  error: string | null,
  campaignRun: CampaignRun | null = null,
  expeditionRun: ExpeditionChapter3Run | null = null,
) {
  useLayoutEffect(() => {
    Object.defineProperty(window, "__RWE_INSPECT__", {
      configurable: true,
      get: () => freezeTree(structuredClone(snapshot(match, frame, error, campaignRun, expeditionRun))),
    });
    return () => { Reflect.deleteProperty(window, "__RWE_INSPECT__"); };
  }, [match, frame, error, campaignRun, expeditionRun]);
}
