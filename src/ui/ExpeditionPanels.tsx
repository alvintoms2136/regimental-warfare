import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { approachChronicle, resolveCampaignArcEnding } from "../engine/campaignArc";
import { deriveCampaignServiceHistory } from "../engine/campaignHistory";
import { deriveCampaignMemorialAndHonours } from "../engine/campaignMemorial";
import { stoneGate } from "../engine/scenario";
import {
  campaignRoutes,
  previewCampTiming,
  previewCivilianSpecialist,
  previewRouteApproach,
} from "../engine/campaignRoutes";
import type {
  CampTimingOption,
  CivilianAidOption,
  ExpeditionChapter3Run,
  ExpeditionRouteId,
  ExpeditionStage,
} from "../engine/campaignRoutes";
import {
  campaignWaves,
  previewReserveSubstitution,
  previewWaveDeadline,
} from "../engine/campaignWaves";
import type { ReserveSubstitution, WaveDecision } from "../engine/campaignWaves";
import { companyName, companyOfficer, outcomeLine } from "./campaignDisplay";
import { MemorialAndHonoursBlock } from "./CampaignPanels";
import { Icon } from "./Insignia";
import { officerPortraitUrl } from "./officerPortraits";

const CHAPTER3_STEPS: readonly { readonly stage: ExpeditionStage; readonly label: string }[] = [
  { stage: "route_select", label: "Pass Route" },
  { stage: "camp_timing", label: "Camp & Pioneers" },
  { stage: "stone_gate", label: "Stone Gate" },
  { stage: "wave2_active", label: "Counter-Wave" },
  { stage: "ashen_causeway", label: "Ashen Causeway" },
  { stage: "expedition_complete", label: "Ending" },
];

function Chapter3Stepper({ stage }: { stage: ExpeditionStage }) {
  const activeIndex = CHAPTER3_STEPS.findIndex((item) => item.stage === stage);
  return (
    <ol className="expedition-stepper" data-testid="chapter3-stepper" aria-label="Chapter 3 progress">
      {CHAPTER3_STEPS.map((item, index) => {
        const state = index < activeIndex ? "done" : index === activeIndex ? "current" : "upcoming";
        return (
          <li key={item.stage} data-step-state={state} aria-current={state === "current" ? "step" : undefined}>
            <span>0{index + 1}</span>
            {item.label}
          </li>
        );
      })}
    </ol>
  );
}

function moveTwoOptionRadio(event: KeyboardEvent<HTMLDivElement>) {
  if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(event.key)) return;
  event.preventDefault();
  const next = event.currentTarget.querySelector<HTMLButtonElement>(
    'button[role="radio"]:not(:disabled)[aria-checked="false"]',
  );
  next?.focus();
  next?.click();
}

export function expeditionStageLabel(stage: ExpeditionStage, pending = false, chapter4 = false): string {
  switch (stage) {
    case "route_select":
      return "Ch. 3 · Choose Highland Route";
    case "camp_timing":
      return "Ch. 3 · Camp Timing & Pioneers";
    case "stone_gate":
      return "Ch. 3 · Assault on The Stone Gate";
    case "wave2_active":
      return "Ch. 3 · Wave 2 Counter-Attack Hold";
    case "ashen_causeway":
      return "Ch. 4 · Assault on The Ashen Causeway";
    case "expedition_complete":
      return chapter4
        ? "Ch. 4 · Four-Chapter Campaign Complete"
        : pending
          ? "Ch. 3 · Stand or Withdraw"
          : "Ch. 3 · Campaign Arc Complete";
  }
}

export function ExpeditionRouteDialog({
  dialog,
  expedition,
  onConfirmRoute,
  onExport,
}: {
  dialog: RefObject<HTMLDialogElement | null>;
  expedition: ExpeditionChapter3Run;
  onConfirmRoute: (routeId: ExpeditionRouteId) => void;
  onExport: () => void;
}) {
  const [selectedRoute, setSelectedRoute] = useState<ExpeditionRouteId>("highland_ridge");

  useEffect(() => {
    if (dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      dialog.current.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
      dialog.current.scrollTop = 0;
    }
  }, [dialog, expedition.stage, expedition.seed]);

  const ridge = previewRouteApproach(stoneGate, expedition.baseMuster, "highland_ridge", expedition.startingSupplies, campaignRoutes);
  const hollow = previewRouteApproach(stoneGate, expedition.baseMuster, "timber_hollow", expedition.startingSupplies, campaignRoutes);
  const activePreview = selectedRoute === "highland_ridge" ? ridge : hollow;

  return (
    <dialog
      ref={dialog}
      className="field-dialog campaign-dialog"
      data-testid="expedition-route-dialog"
      aria-labelledby="expedition-route-heading"
    >
      <div className="campaign-road-banner stone-gate-banner">
        <span className="banner-caption">Chapter 3 · The Bastion at Stone Gate · Highland Approach</span>
      </div>
      <div className="dialog-body">
        <Chapter3Stepper stage="route_select" />
        <div className="eyebrow">
          Chapter 3 · Decision 1 of 2 &nbsp; / &nbsp; Supplies: {expedition.startingSupplies} &nbsp; / &nbsp; Seed {expedition.seed}
        </div>
        <h2 id="expedition-route-heading" tabIndex={-1}>Choose the Pass to The Stone Gate</h2>
        <p className="campaign-lead">
          Beyond Twin Fords, the granite fortress of The Stone Gate bars the upper road. Both mountain passes
          reconverge below the Gate Keep at J5, but your route determines where your surviving regiments deploy
          for the assault.
        </p>

        <div
          className="choice-grid"
          role="radiogroup"
          aria-label="Choose highland route"
          onKeyDown={moveTwoOptionRadio}
        >
          {([
            ["highland_ridge", ridge],
            ["timber_hollow", hollow],
          ] as const).map(([routeId, res]) => {
            if (!res.ok) return null;
            const p = res.preview;
            return (
              <button
                key={routeId}
                type="button"
                role="radio"
                aria-checked={selectedRoute === routeId}
                tabIndex={selectedRoute === routeId ? 0 : -1}
                className="choice-card"
                data-testid={`route-${routeId}`}
                onClick={() => setSelectedRoute(routeId)}
              >
                <strong>{p.title}</strong>
                <span>{p.summary}</span>
                <small className="choice-cost">{p.previewEffect}</small>
              </button>
            );
          })}
        </div>

        {activePreview.ok && (
          <div className="decision-preview-box" data-testid="route-preview-box">
            <strong>Opening formation ({activePreview.preview.title}):</strong>{" "}
            {activePreview.preview.placements
              .map((u) => `${companyName(u.regimentId)} (${u.unitId}@${u.hex}, ${u.strength} Str)`)
              .join(" · ")}
          </div>
        )}

        <p className="provisional-note">
          Both passes lead to the Gate Keep. Neither route costs supplies.
        </p>

        <div className="control-buttons">
          <button
            type="button"
            className="action-button primary-action"
            data-testid="confirm-route-btn"
            onClick={() => {
              dialog.current?.close();
              onConfirmRoute(selectedRoute);
            }}
          >
            Confirm route &amp; make camp plan
          </button>
          <button type="button" className="action-button" onClick={onExport}>
            <Icon name="download" /> Export Chapter 3 JSON
          </button>
        </div>
      </div>
    </dialog>
  );
}

export function ExpeditionCampDialog({
  dialog,
  expedition,
  onConfirmCamp,
  onExport,
}: {
  dialog: RefObject<HTMLDialogElement | null>;
  expedition: ExpeditionChapter3Run;
  onConfirmCamp: (timing: CampTimingOption, aid: CivilianAidOption, resonanceEnabled: boolean) => void;
  onExport: () => void;
}) {
  const selectedRoute = expedition.selectedRoute;
  const baseEnding = expedition.baseCampaign.ending;
  const restPreview = selectedRoute ? previewCampTiming(selectedRoute, "rest", campaignRoutes) : null;
  const marchPreview = selectedRoute ? previewCampTiming(selectedRoute, "march_early", campaignRoutes) : null;
  const canRest = Boolean(restPreview?.ok && restPreview.preview.available);
  const [selectedTiming, setSelectedTiming] = useState<CampTimingOption>(canRest ? "rest" : "march_early");

  const activeTimingPreview = selectedTiming === "rest" && canRest ? restPreview : marchPreview;
  const specialistPreview = activeTimingPreview?.ok && baseEnding
    ? previewCivilianSpecialist(activeTimingPreview.preview, baseEnding, "timber_causeway", campaignRoutes)
    : null;
  const canUsePioneers = Boolean(specialistPreview?.ok && specialistPreview.preview.available);
  const [usePioneers, setUsePioneers] = useState<boolean>(canUsePioneers);
  const [resonanceEnabled, setResonanceEnabled] = useState<boolean>(false);

  useEffect(() => {
    if (!canRest && selectedTiming === "rest") setSelectedTiming("march_early");
  }, [canRest, selectedTiming]);

  useEffect(() => {
    if (!canUsePioneers && usePioneers) setUsePioneers(false);
  }, [canUsePioneers, usePioneers]);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      dialog.current.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
      dialog.current.scrollTop = 0;
    }
  }, [dialog, expedition.stage, expedition.seed]);

  if (!expedition.selectedRoute) return null;

  return (
    <dialog
      ref={dialog}
      className="field-dialog campaign-dialog"
      data-testid="expedition-camp-dialog"
      aria-labelledby="expedition-camp-heading"
    >
      <div className="campaign-road-banner stone-gate-banner">
        <span className="banner-caption">
          Chapter 3 · {expedition.selectedRoute.title} · Supplies Available: {expedition.remainingSupplies}
        </span>
      </div>
      <div className="dialog-body">
        <Chapter3Stepper stage="camp_timing" />
        <div className="eyebrow">
          Chapter 3 · Decision 2 of 2 &nbsp; / &nbsp; Supplies: {expedition.remainingSupplies} &nbsp; / &nbsp; Seed {expedition.seed}
        </div>
        <h2 id="expedition-camp-heading" tabIndex={-1}>Rest in Camp or Force-March at Dawn</h2>
        <p className="campaign-lead">
          Your column halts below the bastion ridge. Spend 1 reserve supply to mend wounded companies before the
          climb, or force-march at dawn at zero supply cost to catch the enemy Bastion Catapult unready.
        </p>

        <div
          className="choice-grid"
          role="radiogroup"
          aria-label="Choose camp timing"
          onKeyDown={moveTwoOptionRadio}
        >
          {restPreview?.ok && (
            <button
              type="button"
              role="radio"
              aria-checked={selectedTiming === "rest"}
              disabled={!restPreview.preview.available}
              tabIndex={selectedTiming === "rest" ? 0 : -1}
              className="choice-card"
              data-testid="timing-rest"
              onClick={() => setSelectedTiming("rest")}
            >
              <strong>{restPreview.preview.title}</strong>
              <span>{restPreview.preview.summary}</span>
              <small className="choice-cost">
                {restPreview.preview.available
                  ? `Costs ${restPreview.preview.supplyCost} supply (${restPreview.preview.remainingSupplies} left) · Restores +${restPreview.preview.healedTotal} total Strength across wounded companies.`
                  : restPreview.preview.disabledReason ?? "Requires 1 supply."}
              </small>
            </button>
          )}
          {marchPreview?.ok && (
            <button
              type="button"
              role="radio"
              aria-checked={selectedTiming === "march_early"}
              tabIndex={selectedTiming === "march_early" ? 0 : -1}
              className="choice-card"
              data-testid="timing-march-early"
              onClick={() => setSelectedTiming("march_early")}
            >
              <strong>{marchPreview.preview.title}</strong>
              <span>{marchPreview.preview.summary}</span>
              <small className="choice-cost">
                Costs 0 supplies · {marchPreview.preview.maxRounds} rounds total · Bastion Catapult starts −{marchPreview.preview.enemyBatteryPenaltyApplied} Strength.
              </small>
            </button>
          )}
        </div>

        <div className="memorial-panel" data-testid="pioneers-panel">
          <div className="eyebrow">Civilian aid · Red Gorge families</div>
          {specialistPreview?.ok && specialistPreview.preview.available ? (
            <label className="resonance-toggle" data-testid="pioneers-toggle-label">
              <input
                type="checkbox"
                data-testid="pioneers-checkbox"
                checked={usePioneers}
                onChange={(e) => setUsePioneers(e.target.checked)}
              />
              <span>
                <strong>Deploy {specialistPreview.preview.title}</strong> — {specialistPreview.preview.previewEffect}
              </span>
            </label>
          ) : (
            <p className="memorial-empty" data-testid="pioneers-locked-reason">
              <strong>Gorge Pioneers unavailable:</strong>{" "}
              {specialistPreview?.ok
                ? specialistPreview.preview.disabledReason
                : "Requires rescuing the stranded Red Gorge families and bringing the convoy clear of Twin Fords."}
              {" "}The unaided mountain approach remains open.
            </p>
          )}
        </div>

        <div className="memorial-panel" data-testid="ch3-resonance-panel">
          <div className="eyebrow">Optional · Resonance Magic</div>
          <label className="resonance-toggle" data-testid="ch3-resonance-label">
            <input
              type="checkbox"
              data-testid="ch3-resonance-checkbox"
              checked={resonanceEnabled}
              onChange={(e) => setResonanceEnabled(e.target.checked)}
            />
            <span>
              <strong>Enable Stone Gate Resonance Starter</strong> — 2 Quartz per side (reset each battle, zero carryover),
              Readiness (Neutral / Tuned / Scattered), Shelter Chord &amp; Fracture Note.
            </span>
          </label>
        </div>

        {activeTimingPreview?.ok && (
          <div className="decision-preview-box" data-testid="camp-preview-box">
            <strong>Assault summary:</strong> {activeTimingPreview.preview.maxRounds}-round window ·{" "}
            {activeTimingPreview.preview.remainingSupplies} supplies remaining ·{" "}
            {canUsePioneers && usePioneers
              ? "Gorge Pioneers breaching H6 to plain and raising timber cover on D4/E5."
              : "Unaided assault on standard Stone Gate terrain."}
            {resonanceEnabled ? " Resonance Starter active (2 Quartz/side)." : ""}
          </div>
        )}

        <div className="control-buttons">
          <button
            type="button"
            className="action-button primary-action"
            data-testid="confirm-camp-btn"
            onClick={() => {
              dialog.current?.close();
              onConfirmCamp(
                selectedTiming,
                canUsePioneers && usePioneers ? "timber_causeway" : "none",
                resonanceEnabled,
              );
            }}
          >
            Launch assault on The Stone Gate
          </button>
          <button type="button" className="action-button" onClick={onExport}>
            <Icon name="download" /> Export Chapter 3 JSON
          </button>
        </div>
      </div>
    </dialog>
  );
}

export function ExpeditionResultDialog({
  dialog,
  expedition,
  onConfirmWaveDecision,
  onContinueChapter4,
  onRestartCampaign,
  onExport,
}: {
  dialog: RefObject<HTMLDialogElement | null>;
  expedition: ExpeditionChapter3Run;
  onConfirmWaveDecision?: (decision: WaveDecision, reserveSubstitution: ReserveSubstitution | null) => void;
  onContinueChapter4?: () => void;
  onRestartCampaign: () => void;
  onExport: () => void;
}) {
  const [selectedReserveId, setSelectedReserveId] = useState<string>("none");
  const [selectedSlotId, setSelectedSlotId] = useState<string>("N1");

  useEffect(() => {
    if (dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      dialog.current.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
      dialog.current.scrollTop = 0;
    }
  }, [dialog, expedition.stage, expedition.seed, expedition.waveEncounter?.decision, expedition.ashenCausewayOutcome?.reason]);

  const sgBattle = expedition.stoneGate;
  const sgOutcome = expedition.stoneGateOutcome;
  const baseEnding = expedition.baseCampaign.ending;
  const rgOutcome = expedition.baseCampaign.redGorge.state.outcome;
  if (!sgBattle || !sgOutcome || !baseEnding || !rgOutcome) return null;

  const wonGate = sgOutcome.winner === "attacker";
  const acBattle = expedition.ashenCauseway;
  const acOutcome = expedition.ashenCausewayOutcome;
  const chapter4Done = Boolean(acBattle && acOutcome);
  const wonCitadel = acOutcome?.winner === "attacker";
  const wave = expedition.waveEncounter;
  const wavePending = Boolean(!chapter4Done && wonGate && wave && wave.stage === "stand_or_withdraw" && onConfirmWaveDecision);
  const wavePreview = wave ? previewWaveDeadline(wave, campaignWaves) : null;

  const eligibleReserves = wave
    ? wave.reservePool.filter((r) => (r.status === "ready" || r.status === "wounded") && r.strength > 0)
    : [];
  const chosenReserve = eligibleReserves.find((r) => r.regimentId === selectedReserveId) ?? null;
  const matchingSlots = chosenReserve
    ? sgBattle.scenario.startingUnits.filter(
        (u) => u.side === sgBattle.scenario.soloSide && u.role === chosenReserve.role,
      )
    : [];
  const effectiveSlotId = matchingSlots.some((u) => u.id === selectedSlotId)
    ? selectedSlotId
    : matchingSlots[0]?.id ?? "N1";
  const reserveSubstitution: ReserveSubstitution | null = chosenReserve
    ? { reserveRegimentId: chosenReserve.regimentId, targetSlotId: effectiveSlotId }
    : null;
  const subPreview = wave && reserveSubstitution
    ? previewReserveSubstitution(wave, reserveSubstitution, campaignWaves)
    : null;

  const effectiveWaveDecision = wave?.decision ?? null;
  const arc = {
    redGorgeWon: rgOutcome.winner === "defender",
    twinFordsWon: baseEnding.fortTaken,
    convoySaved: baseEnding.convoyEscaped,
    familiesFate: baseEnding.familiesFate,
    reachedChapter3: true,
    routeId: expedition.selectedRoute?.routeId ?? null,
    campTiming: expedition.selectedTiming?.timing ?? null,
    specialistActive: Boolean(expedition.selectedAid?.applied),
    resonanceEnabled: expedition.resonanceEnabled,
    stoneGateWave1Won: wonGate,
    stoneGateDefeatReason: wonGate ? null : sgOutcome.reason,
    waveDecision: effectiveWaveDecision,
    wave2Held: effectiveWaveDecision === "stand" ? Boolean(wave?.reward.wave2Held) : null,
    reserveRelieved: Boolean(wave?.reserveSubstitution),
    reachedChapter4: chapter4Done,
    ashenCausewayWon: chapter4Done ? wonCitadel : null,
    ashenCausewayDefeatReason: chapter4Done && !wonCitadel ? acOutcome!.reason : null,
    chapter4SupplyBonus: expedition.chapter4SupplyBonus,
  };
  const resolved = wavePending ? null : resolveCampaignArcEnding(arc);
  if (resolved && !resolved.ok) return null;
  const ending = resolved?.result.ending;
  const chronicleClauses = resolved?.result.chronicleClauses ?? approachChronicle(arc);
  const serviceHistory = deriveCampaignServiceHistory(expedition.baseCampaign, undefined, expedition);
  const memorial = deriveCampaignMemorialAndHonours(expedition.baseCampaign, serviceHistory, undefined, undefined, expedition);
  // A reserve may reuse a slot, but the outgoing company's last strength stays in Wave 1.
  const strengths = new Map(expedition.baseMuster.map(({ regimentId, unitId }) =>
    [regimentId, sgBattle.state.units.find(u => u.id === unitId)?.strength ?? 0]));
  const reserves = wave?.wave2Roster.filter(entry => entry.source === "reserve_relief") ?? [];
  for (const entry of wave?.wave2Roster ?? []) {
    strengths.set(entry.regimentId, wave?.wave2State?.units.find(u => u.id === entry.unitId)?.strength ?? 0);
  }
  if (chapter4Done && expedition.chapter4Muster && acBattle) {
    for (const entry of expedition.chapter4Muster) {
      strengths.set(entry.regimentId, acBattle.state.units.find(u => u.id === entry.unitId)?.strength ?? 0);
    }
  }
  const rosterRows = chapter4Done && expedition.chapter4Muster
    ? expedition.chapter4Muster
    : [...expedition.baseMuster, ...reserves];

  return (
    <dialog
      ref={dialog}
      className="field-dialog campaign-dialog"
      data-testid="expedition-result-dialog"
      data-arc-ending-id={ending?.id}
      data-stone-gate-outcome={wonGate ? "victory" : "defeat"}
      data-ashen-causeway-outcome={chapter4Done ? (wonCitadel ? "victory" : "defeat") : undefined}
      data-wave-decision={wave?.decision ?? (wavePending ? "pending" : undefined)}
      aria-labelledby="expedition-result-heading"
    >
      <div className={`campaign-road-banner ${chapter4Done ? "ashen-causeway-banner" : "stone-gate-banner"}`}>
        <span className="banner-caption">
          {chapter4Done
            ? "Chapter 4 complete · The Gorge-to-Citadel Relief"
            : wavePending
              ? "Chapter 3 · Gate Keep Seized — Counter-Wave Approaching"
              : "Chapter 3 complete · The Gorge-to-Gate Relief"}
        </span>
      </div>
      <div className="dialog-body">
        <Chapter3Stepper stage={wavePending ? "wave2_active" : "expedition_complete"} />
        <div className="eyebrow">
          {wavePending
            ? `Optional Counter-Wave Deadline (${wavePreview?.deadlineRounds ?? 4} Rounds)`
            : `Campaign Ending (${ending?.tone})`} &nbsp; / &nbsp; Seed {expedition.seed} &nbsp; / &nbsp; Provisional Lore
        </div>
        <h2 id="expedition-result-heading" tabIndex={-1}>
          {wavePending ? "Gate Keep Taken — Stand or Withdraw?" : ending?.title}
        </h2>
        <p className="campaign-lead" data-testid="arc-ending-summary">
          {wavePending
            ? `Your assault broke The Stone Gate garrison in Round ${sgBattle.state.round}. Scouts report a 4-regiment enemy relief wave approaching the pass. Withdraw now to lock in your earned victory safely, or stand and hold the Gate Keep for ${wavePreview?.deadlineRounds ?? 4} rounds.`
            : ending?.summary}
        </p>

        {wavePending && wave && wavePreview && onConfirmWaveDecision && (
          <div className="memorial-panel" data-testid="wave2-decision-panel">
            <div className="eyebrow">
              Optional Wave 2 Counter-Attack · {wavePreview.deadlineRounds}-Round Hold · Max {wavePreview.maxSubstitutions} Reserve Relief
            </div>
            <p className="honour-condition-text">
              <strong>Stand Reward:</strong> {wavePreview.standReward.summary}{" "}
              <strong>Safe Exit:</strong> {wavePreview.withdrawSummary}
            </p>
            <div className="choice-grid">
              <div className="choice-card reserve-choice">
                <strong>Reserve relief · Choose up to one company</strong>
                <select
                  aria-label="Select reserve relief detachment"
                  data-testid="wave-reserve-select"
                  value={selectedReserveId}
                  onChange={(e) => setSelectedReserveId(e.target.value)}
                >
                  <option value="none">No relief · Keep the survivors</option>
                  {wave.reservePool.map((r) => {
                    const disabled = (r.status !== "ready" && r.status !== "wounded") || r.strength <= 0;
                    return (
                      <option key={r.regimentId} value={r.regimentId} disabled={disabled}>
                        {r.name} · {r.status}
                      </option>
                    );
                  })}
                </select>
                {chosenReserve && (
                  <span>{chosenReserve.officerName} · {chosenReserve.role} · {chosenReserve.strength}/{chosenReserve.maxStrength} Str</span>
                )}
                {chosenReserve && matchingSlots.length > 0 && (
                  <select
                    aria-label="Select target garrison slot"
                    data-testid="wave-slot-select"
                    value={effectiveSlotId}
                    onChange={(e) => setSelectedSlotId(e.target.value)}
                  >
                    {matchingSlots.map((slot) => {
                      const left = sgBattle.state.units.find((u) => u.id === slot.id)?.strength ?? 0;
                      return (
                        <option key={slot.id} value={slot.id}>
                          {slot.id} · {left > 0 ? `${left} Str survivor` : "Fallen slot"} → {campaignWaves.defenderSlots[slot.id]}
                        </option>
                      );
                    })}
                  </select>
                )}
                {subPreview?.ok && (
                  <small className="choice-cost" data-testid="wave-reserve-preview">
                    Deploys {subPreview.preview.reserve.name} at {subPreview.preview.deployedStrength} Str on{" "}
                    {subPreview.preview.targetHex}. {companyName(subPreview.preview.replacedRegimentId)}{" "}
                    {subPreview.preview.previousStrength > 0 ? "will leave the line." : "fell in the assault."}
                  </small>
                )}
              </div>
            </div>
            <div className="control-buttons" style={{ marginTop: "10px" }}>
              <button
                type="button"
                className="action-button primary-action"
                data-testid="wave-stand-btn"
                onClick={() => {
                  dialog.current?.close();
                  onConfirmWaveDecision("stand", reserveSubstitution);
                }}
              >
                Stand &amp; hold Gate Keep ({wavePreview.deadlineRounds} rounds)
              </button>
              <button
                type="button"
                className="action-button"
                data-testid="wave-withdraw-btn"
                onClick={() => {
                  onConfirmWaveDecision("withdraw", null);
                }}
              >
                Withdraw safely (preserve victory)
              </button>
            </div>
          </div>
        )}

        <div className="ending-pillars">
          {chapter4Done && acBattle && acOutcome ? (
            <div className={`pillar-card ${wonCitadel ? "pillar-good" : "pillar-bad"}`}>
              <span className="eyebrow">Chapter 4 · The Ashen Causeway</span>
              <strong>{wonCitadel ? "Watch Citadel Seized" : "Repulsed on the Spans"}</strong>
              <small>Round {acBattle.state.round} · {outcomeLine(acBattle.scenario, acOutcome)}</small>
            </div>
          ) : (
            <div className={`pillar-card ${wonGate ? "pillar-good" : "pillar-bad"}`}>
              <span className="eyebrow">Chapter 3 · The Stone Gate</span>
              <strong>{wonGate ? "Gate Keep Seized" : "Assault Repulsed"}</strong>
              <small>Round {sgBattle.state.round} · {outcomeLine(sgBattle.scenario, sgOutcome)}</small>
            </div>
          )}
          <div className={`pillar-card ${baseEnding.convoyEscaped ? "pillar-good" : "pillar-bad"}`}>
            <span className="eyebrow">Valley Convoy &amp; Supplies</span>
            <strong>{baseEnding.convoyEscaped ? "Convoy Escaped" : "Convoy Lost"}</strong>
            <small>Supplies remaining: {expedition.remainingSupplies} · Route: {expedition.selectedRoute?.title}</small>
          </div>
        </div>

        <div className="memorial-panel" data-testid="arc-chronicle-clauses">
          <div className="eyebrow">Campaign chronicle</div>
          <ul className="service-deed-list">
            {chronicleClauses.map((clause) => (
              <li key={clause}>{clause}</li>
            ))}
          </ul>
        </div>

        <div className="muster-table-wrap">
          <table className="muster-table">
            <thead>
              <tr>
                <th scope="col">Company</th>
                <th scope="col">{chapter4Done ? "Chapter 4 Slot" : "Chapter 3 Slot"}</th>
                <th scope="col">{wavePending ? "After assault" : "Final status"}</th>
              </tr>
            </thead>
            <tbody>
              {rosterRows.map((entry) => {
                const endStr = strengths.get(entry.regimentId) ?? 0;
                const reserve = !chapter4Done ? wave?.reservePool.find(r => r.regimentId === entry.regimentId) : undefined;
                const relieved = !chapter4Done && wave?.relievedRegiments.includes(entry.regimentId);
                const officer = companyOfficer(entry.regimentId);
                return (
                  <tr key={entry.regimentId} data-ch3-regiment={entry.regimentId}>
                    <td>
                      <div className="officer-cell">
                        {officer && (
                          <img
                            src={officerPortraitUrl(officer.portraitId)}
                            alt=""
                            className={`officer-avatar${officer.isReplacement ? " officer-replacement" : ""}`}
                          />
                        )}
                        <div>
                          <strong>{reserve?.name ?? companyName(entry.regimentId)}</strong>
                          {reserve && <small className="officer-line">{reserve.officerName} · Reserve</small>}
                          {officer && <small className="officer-line">{officer.displayName}</small>}
                        </div>
                      </div>
                    </td>
                    <td>{entry.unitId}</td>
                    <td>
                      <span className={`status-pill ${endStr > 0 ? "status-survivor" : "status-fallen"}`}>
                        {relieved
                          ? `Relieved (${endStr} Str)`
                          : endStr > 0
                            ? `Survived (${endStr} Str)`
                            : chapter4Done
                              ? "Fallen at Ashen Causeway"
                              : "Fallen at Stone Gate"}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <MemorialAndHonoursBlock memorial={memorial} testIdPrefix="ch3" />

        <p className="provisional-note">
          Campaign names and story are provisional.
        </p>

        <div className="control-buttons">
          {!chapter4Done && !wavePending && onContinueChapter4 && (
            <button
              type="button"
              className="action-button primary-action"
              data-testid="continue-chapter4-btn"
              onClick={() => {
                dialog.current?.close();
                onContinueChapter4();
              }}
            >
              Continue to Chapter 4 · The Ashen Causeway
            </button>
          )}
          <button
            type="button"
            className={`action-button${!chapter4Done && !wavePending && onContinueChapter4 ? "" : " primary-action"}`}
            data-testid="expedition-restart-btn"
            onClick={() => {
              dialog.current?.close();
              onRestartCampaign();
            }}
          >
            Start new expedition (same seed)
          </button>
          <button type="button" className="action-button" onClick={onExport}>
            <Icon name="download" /> Export {chapter4Done ? "4-battle" : "3-battle"} JSON
          </button>
          <button type="button" className="action-button" onClick={() => dialog.current?.close()}>
            View battlefield
          </button>
        </div>
      </div>
    </dialog>
  );
}

export function ExpeditionControls({
  expedition,
  onSave,
  onLoad,
  onExport,
  onImport,
  onOpenStageDialog,
  onOpenMemorial,
  onRestartCampaign,
}: {
  expedition: ExpeditionChapter3Run;
  onSave: () => void;
  onLoad: () => void;
  onExport: () => void;
  onImport: (file: File) => Promise<void>;
  onOpenStageDialog?: () => void;
  onOpenMemorial?: () => void;
  onRestartCampaign: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const chapter4Active = Boolean(expedition.ashenCauseway);
  const pending = !chapter4Active && expedition.waveEncounter?.stage === "stand_or_withdraw";
  const memorial = deriveCampaignMemorialAndHonours(expedition.baseCampaign, undefined, undefined, undefined, expedition);
  const stageButtonLabel = pending ? "Stand or withdraw"
    : expedition.stage === "route_select"
      ? "Choose highland route"
      : expedition.stage === "camp_timing"
        ? "Choose camp timing"
        : chapter4Active
          ? "View Chapter 4 ending"
          : "View Chapter 3 ending";

  return (
    <section
      className="field-card match-controls"
      aria-labelledby="expedition-controls-heading"
      data-testid="expedition-controls"
    >
      <h2 id="expedition-controls-heading">
        <Icon name="banner" /> {chapter4Active ? "Chapter 4 · Ashen Causeway" : "Chapter 3 · Stone Gate"}
      </h2>
      <dl className="order-details">
        <div><dt>Stage</dt><dd data-testid="expedition-stage-label">{expeditionStageLabel(expedition.stage, pending, chapter4Active)}</dd></div>
        <div><dt>Supplies</dt><dd data-testid="expedition-supplies">{expedition.remainingSupplies}</dd></div>
        {expedition.baseCampaign.veteran && (
          <div><dt>Difficulty</dt><dd data-testid="expedition-difficulty-label">Veteran AI</dd></div>
        )}
        {expedition.selectedRoute && (
          <div><dt>Route</dt><dd>{expedition.selectedRoute.title}</dd></div>
        )}
        {expedition.selectedTiming && (
          <div><dt>Camp plan</dt><dd>{expedition.selectedTiming.title}</dd></div>
        )}
        {expedition.selectedAid && (
          <div><dt>Pioneers</dt><dd>{expedition.selectedAid.applied ? "Active (H6/D4/E5)" : "Unaided"}</dd></div>
        )}
      </dl>
      <div className="control-buttons">
        {onOpenStageDialog && (
          <button type="button" className="action-button primary-action commit" onClick={onOpenStageDialog}>
            {stageButtonLabel}
          </button>
        )}
        {onOpenMemorial && (
          <button type="button" className="action-button commit" data-testid="open-memorial-btn" onClick={onOpenMemorial}>
            Memorial &amp; Honours ({memorial.fallen.length} fallen · {memorial.awards.length} honoured)
          </button>
        )}
        <button type="button" className="action-button" onClick={onRestartCampaign}>
          <Icon name="restart" /> Restart from Ch. 1
        </button>
      </div>
      <div className="save-actions">
        <button type="button" onClick={onSave}><Icon name="save" />Save</button>
        <button type="button" onClick={onLoad}><Icon name="load" />Load</button>
        <button type="button" aria-label="Export Chapter 3 JSON" title="Export Chapter 3 JSON" onClick={onExport}>
          <Icon name="download" />Export
        </button>
        <button type="button" aria-label="Import expedition JSON" title="Import expedition JSON" onClick={() => input.current?.click()}>
          <Icon name="upload" />Import
        </button>
      </div>
      <input
        ref={input}
        hidden
        type="file"
        accept=".json,application/json"
        aria-label="Import Chapter 3 expedition file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void onImport(file);
        }}
      />
    </section>
  );
}
