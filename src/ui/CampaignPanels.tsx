import { resolveCampaignArcEnding } from "../engine/campaignArc";
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { previewEscortChoice, previewFlankDeployment } from "../engine/campaignConvoy";
import type { CrossingFlankOption, EscortSlotOption, OpeningCartOption } from "../engine/campaignConvoy";
import type { ExpeditionChapter3Run } from "../engine/campaignRoutes";
import { deriveCampaignServiceHistory, selectHighlightDeeds } from "../engine/campaignHistory";
import type { CampaignRun, CampaignStage } from "../engine/campaignLog";
import { deriveCampaignMemorialAndHonours } from "../engine/campaignMemorial";
import type { CampaignMemorialSnapshot } from "../engine/campaignMemorial";
import {
  campaignStageLabel,
  cartFateLabel,
  companyName,
  companyOfficer,
  endingHeadline,
  endingNarrative,
  flankLabel,
  musterStrengthNote,
  outcomeLine,
  serviceTallyLine,
} from "./campaignDisplay";
import { DeploymentPreviewMap } from "./DeploymentPreviewMap";
import { Icon } from "./Insignia";
import { sideName } from "./MatchPanels";
import { officerPortraitUrl } from "./officerPortraits";

const JOURNEY_STEPS: readonly { readonly stage: CampaignStage; readonly label: string }[] = [
  { stage: "opening", label: "Gorge Road" },
  { stage: "red_gorge", label: "Red Gorge" },
  { stage: "muster", label: "Muster" },
  { stage: "deployment", label: "Crossing" },
  { stage: "twin_fords", label: "Twin Fords" },
  { stage: "complete", label: "Record" },
];

function ExpeditionStepper({ stage }: { stage: CampaignStage }) {
  const activeIndex = JOURNEY_STEPS.findIndex((item) => item.stage === stage);
  return (
    <ol className="expedition-stepper" data-testid="expedition-stepper" aria-label="Expedition progress">
      {JOURNEY_STEPS.map((item, index) => {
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

function moveRadioFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(event.key)) return;
  event.preventDefault();
  // Each decision has two choices, so both directions wrap to the other button.
  const next = event.currentTarget.querySelector<HTMLButtonElement>('button[role="radio"][aria-checked="false"]');
  next?.focus();
  next?.click();
}

function fallenBattleLabel(battle: string): string {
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
    default:
      return battle;
  }
}

export function MemorialAndHonoursBlock({ memorial, testIdPrefix }: { memorial: CampaignMemorialSnapshot; testIdPrefix: string }) {
  return (
    <div className="memorial-honours-grid" data-testid={`${testIdPrefix}-memorial-section`}>
      <div className="memorial-panel" data-testid={`${testIdPrefix}-honours-panel`}>
        <div className="eyebrow">Battle Honours · Cosmetic Only (No Combat Bonus)</div>
        <p className="honour-condition-text">
          <strong>{memorial.distinction.title}:</strong> {memorial.distinction.conditionText}
        </p>
        {memorial.chapter3Distinction && (
          <p className="honour-condition-text">
            <strong>{memorial.chapter3Distinction.title}:</strong> {memorial.chapter3Distinction.conditionText}
          </p>
        )}
        {memorial.chapter4Distinction && (
          <p className="honour-condition-text">
            <strong>{memorial.chapter4Distinction.title}:</strong> {memorial.chapter4Distinction.conditionText}
          </p>
        )}
        {memorial.awards.length > 0 ? (
          <ul className="honour-award-list">
            {memorial.awards.map((award) => (
              <li key={`${award.honourId}:${award.regimentId}`} data-honour-regiment={award.regimentId} data-honour-id={award.honourId}>
                <strong>✦ {award.title} · {companyName(award.regimentId)}</strong>
                {award.officer && <> ({award.officer.displayName})</>} — {award.earnedReason}
              </li>
            ))}
          </ul>
        ) : (
          <p className="memorial-empty">No surviving company qualified for battle honours in this run yet.</p>
        )}
      </div>

      <div className="memorial-panel" data-testid={`${testIdPrefix}-fallen-panel`}>
        <div className="eyebrow">Fallen Companies Memorial ({memorial.fallen.length})</div>
        {memorial.fallen.length > 0 ? (
          <ul className="fallen-memorial-list">
            {memorial.fallen.map((entry) => (
              <li key={entry.id} data-fallen-regiment={entry.regimentId} data-fallen-battle={entry.battle}>
                <div className="officer-cell">
                  {entry.officer && (
                    <img
                      src={officerPortraitUrl(entry.officer.portraitId)}
                      alt=""
                      className="officer-avatar officer-memorial"
                    />
                  )}
                  <div>
                    <strong>
                      {companyName(entry.regimentId)}
                      {entry.officer ? ` · ${entry.officer.displayName}` : ""}
                    </strong>
                    <small className="muster-sub">
                      Fell at {fallenBattleLabel(entry.battle)} (Round {entry.round}
                      {entry.felledByName ? `, to ${entry.felledByName}` : ""}) · {entry.damageDealt} dmg dealt
                      {entry.enemiesRouted > 0 ? ` · ${entry.enemiesRouted} routed` : ""}
                    </small>
                    {entry.standoutDeed && <small className="memorial-deed">{entry.standoutDeed}</small>}
                    {entry.replacedByOfficer && (
                      <small className="memorial-replacement-note">
                        Succeeded at muster by {entry.replacedByOfficer.displayName} (inherits no honours or record).
                      </small>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="memorial-empty">No companies fallen — every garrison officer accounted for.</p>
        )}
      </div>
    </div>
  );
}

export function CampaignMemorialDialog({
  dialog,
  run,
  expedition,
}: {
  dialog: RefObject<HTMLDialogElement | null>;
  run: CampaignRun;
  expedition?: ExpeditionChapter3Run | null;
}) {
  const history = deriveCampaignServiceHistory(run, undefined, expedition);
  const memorial = deriveCampaignMemorialAndHonours(run, history, undefined, undefined, expedition);
  return (
    <dialog
      ref={dialog}
      className="field-dialog campaign-dialog"
      data-testid="memorial-dialog"
      aria-labelledby="memorial-dialog-heading"
    >
      <div className="campaign-road-banner">
        <span className="banner-caption">Expedition Memorial &amp; Battle Honours · Seed {run.seed}</span>
      </div>
      <div className="dialog-body">
        <div className="eyebrow">Regimental Roll &nbsp; / &nbsp; Cosmetic Honours &amp; Fallen Companies</div>
        <h2 id="memorial-dialog-heading" tabIndex={-1}>Memorial &amp; Battle Honours</h2>
        <p className="campaign-lead">
          Every fallen company and distinction below is derived strictly from accepted battle events.
          Replacements never inherit a fallen officer&rsquo;s identity, honours, or service record, and honours confer no combat bonus.
        </p>
        <MemorialAndHonoursBlock memorial={memorial} testIdPrefix="modal" />
        <div className="control-buttons">
          <button type="button" className="action-button primary-action" onClick={() => dialog.current?.close()}>
            Return to battlefield
          </button>
        </div>
      </div>
    </dialog>
  );
}

export function OpeningCartDialog({
  dialog,
  run,
  onConfirm,
  onExport,
}: {
  dialog: RefObject<HTMLDialogElement | null>;
  run: CampaignRun;
  onConfirm: (option: OpeningCartOption) => void;
  onExport: () => void;
}) {
  const [selected, setSelected] = useState<OpeningCartOption>("keep_cart");

  useEffect(() => {
    if (dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      dialog.current.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
      dialog.current.scrollTop = 0;
    }
  }, [dialog, run.stage, run.seed]);

  return (
    <dialog
      ref={dialog}
      className="field-dialog campaign-dialog"
      data-testid="opening-decision-dialog"
      aria-labelledby="opening-decision-heading"
    >
      <div className="campaign-road-banner">
        <span className="banner-caption">Gorge Road · Dawn before the assault</span>
      </div>
      <div className="dialog-body">
        <ExpeditionStepper stage="opening" />
        <div className="eyebrow">Decision 1 of 3 &nbsp; / &nbsp; Before Red Gorge &nbsp; / &nbsp; Seed {run.seed}</div>
        <h2 id="opening-decision-heading" tabIndex={-1}>One Supply Cart on the Gorge Road</h2>
        <p className="campaign-lead">
          Your town guard is tasked with holding the Red Gorge Signal Tower while the civilian convoy clears the pass.
          Stranded families wait in the lower hollow with no transport, and you hold a single supply cart.
          You will not know how badly your companies are hit until the battle ends.
        </p>

        <div
          className="choice-grid"
          role="radiogroup"
          aria-label="Supply cart decision"
          onKeyDown={moveRadioFocus}
        >
          <button
            type="button"
            role="radio"
            aria-checked={selected === "rescue_families"}
            tabIndex={selected === "rescue_families" ? 0 : -1}
            className="choice-card"
            data-testid="choice-rescue-families"
            onClick={() => setSelected("rescue_families")}
          >
            <strong>Send the cart for the stranded families</strong>
            <span>Brings the stranded families into the main convoy. They escape with the convoy if your escort survives Twin Fords.</span>
            <small className="choice-cost">Cost: The cart is spent now — zero bonus healing at muster.</small>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={selected === "keep_cart"}
            tabIndex={selected === "keep_cart" ? 0 : -1}
            className="choice-card"
            data-testid="choice-keep-cart"
            onClick={() => setSelected("keep_cart")}
          >
            <strong>Keep the supply cart for the wounded</strong>
            <span>Restores up to +2 missing Strength on your Twin Fords convoy escort after muster recovery (capped at 10; preserved if full).</span>
            <small className="choice-cost">Cost: Stranded families cannot join the convoy column.</small>
          </button>
        </div>

        <div className="decision-preview-box" data-testid="opening-preview-box">
          <strong>Before you commit:</strong>{" "}
          {selected === "rescue_families"
            ? "Stranded families join the main convoy now. At muster, your chosen escort will deploy using basic recovery alone."
            : "The supply cart stays with the garrison. At muster, it will automatically mend up to +2 missing Strength on whichever guard you name as escort."}
        </div>

        <p className="provisional-note">
          Provisional expedition scenario · Two linked battles (Red Gorge → Twin Fords) on Seed {run.seed}. Every decision and order checkpoints automatically.
        </p>

        <div className="control-buttons">
          <button
            type="button"
            className="action-button primary-action"
            data-testid="confirm-opening-btn"
            onClick={() => {
              dialog.current?.close();
              onConfirm(selected);
            }}
          >
            Confirm &amp; defend Red Gorge
          </button>
          <button type="button" className="action-button" onClick={onExport}>
            <Icon name="download" /> Export campaign JSON
          </button>
        </div>
      </div>
    </dialog>
  );
}

export function MusterDialog({
  dialog,
  run,
  onConfirmEscort,
  onExport,
}: {
  dialog: RefObject<HTMLDialogElement | null>;
  run: CampaignRun;
  onConfirmEscort: (slot: EscortSlotOption) => void;
  onExport: () => void;
}) {
  const [selectedEscort, setSelectedEscort] = useState<EscortSlotOption>("west-guard");

  useEffect(() => {
    if (dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      dialog.current.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
      dialog.current.scrollTop = 0;
    }
  }, [dialog, run.stage, run.seed]);

  const outcome = run.redGorge.state.outcome;
  const muster = run.muster;
  const openingCart = run.decisions.openingCart;
  if (!outcome || !muster || !openingCart) return null;

  const held = outcome.winner === "defender";
  const history = deriveCampaignServiceHistory(run);
  const memorial = deriveCampaignMemorialAndHonours(run, history);
  const westPreview = previewEscortChoice(muster.roster, openingCart, "west-guard");
  const eastPreview = previewEscortChoice(muster.roster, openingCart, "east-guard");
  const activePreview = selectedEscort === "west-guard" ? westPreview : eastPreview;

  return (
    <dialog
      ref={dialog}
      className="field-dialog campaign-dialog"
      data-testid="muster-report"
      aria-labelledby="muster-heading"
    >
      <div className="campaign-road-banner">
        <span className="banner-caption">
          {held ? "Muster Road · Signal Tower held — Relief column arrived" : "Muster Road · Gorge lost — Survivors rallied east"}
        </span>
      </div>
      <div className="dialog-body">
        <ExpeditionStepper stage="muster" />
        <div className="eyebrow">
          Decision 2 of 3 &nbsp; / &nbsp; Campaign Muster &nbsp; / &nbsp; Round {run.redGorge.state.round} &nbsp; / &nbsp; Seed {run.seed}
        </div>
        <h2 id="muster-heading" tabIndex={-1}>
          {held ? "Red Gorge Held — Name the Convoy Escort" : "Red Gorge Fallen — Rally & Name the Escort"}
        </h2>
        <p className="campaign-lead">
          {outcomeLine(run.redGorge.scenario, outcome)}{" "}
          {held
            ? "The beacon held until the relief column reached the ridge. Now the blue garrison turns east to force the Twin Fords crossings."
            : "The watchtower fell, yet the relief column gathered your survivors and raised replacements on the road east. The convoy still needs a crossing at Twin Fords."}
        </p>

        <div className="muster-table-wrap">
          <table className="muster-table">
            <thead>
              <tr>
                <th scope="col">Company</th>
                <th scope="col">Status</th>
                <th scope="col">Carryover</th>
                <th scope="col">Post-Muster Strength</th>
              </tr>
            </thead>
            <tbody>
              {muster.roster.map((entry) => {
                const slot = muster.scenario.startingUnits.find((unit) => unit.id === entry.unitId);
                const officer = companyOfficer(entry.regimentId);
                const fallenOfficer = entry.lostRegimentId ? companyOfficer(entry.lostRegimentId) : null;
                const record = history.recordsByRegiment[entry.regimentId];
                const award = memorial.awardsByRegiment[entry.regimentId];
                return (
                  <tr
                    key={entry.unitId}
                    data-regiment={entry.regimentId}
                    data-status={entry.status}
                    data-officer-id={officer?.officerId}
                    data-officer-replacement={officer ? String(officer.isReplacement) : undefined}
                    data-honour={award?.honourId}
                  >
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
                          <strong>{companyName(entry.regimentId)}</strong>
                          {officer && <small className="officer-line">{officer.displayName}</small>}
                          {award && <small className="honour-pill">✦ {award.title} (cosmetic)</small>}
                          {entry.status === "survivor" && record && (
                            <small className="muster-service-line">{serviceTallyLine(record)}</small>
                          )}
                          {entry.lostRegimentId && (
                            <small className="muster-sub">
                              Fallen at Red Gorge: {companyName(entry.lostRegimentId)}
                              {fallenOfficer ? ` (${fallenOfficer.displayName})` : ""} · 0 inherited deeds
                            </small>
                          )}
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className={`status-pill status-${entry.status}`}>
                        {entry.status === "survivor" ? "Survivor" : entry.status === "replacement" ? "Replacement" : "Fresh"}
                      </span>
                    </td>
                    <td>
                      {entry.sourceUnitId ? `${entry.sourceUnitId} → ${entry.unitId}` : `Fresh → ${entry.unitId}`}
                      {slot && <small className="muster-sub">default {slot.hex}</small>}
                    </td>
                    <td>{musterStrengthNote(entry)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <MemorialAndHonoursBlock memorial={memorial} testIdPrefix="muster" />

        <div
          className="choice-grid"
          role="radiogroup"
          aria-label="Choose convoy escort"
          onKeyDown={moveRadioFocus}
        >
          {([
            ["west-guard", westPreview],
            ["east-guard", eastPreview],
          ] as const).map(([slot, result]) => {
            if (!result.ok) return null;
            const p = result.preview;
            const officer = companyOfficer(p.escortRegimentId);
            return (
              <button
                key={slot}
                type="button"
                role="radio"
                aria-checked={selectedEscort === slot}
                tabIndex={selectedEscort === slot ? 0 : -1}
                className="choice-card"
                data-testid={`escort-${slot}`}
                data-officer-id={officer?.officerId}
                onClick={() => setSelectedEscort(slot)}
              >
                <div className="officer-cell">
                  {officer && (
                    <img
                      src={officerPortraitUrl(officer.portraitId)}
                      alt=""
                      className={`officer-avatar${officer.isReplacement ? " officer-replacement" : ""}`}
                    />
                  )}
                  <div>
                    <strong>Assign {companyName(p.escortRegimentId)}</strong>
                    {officer && <small className="officer-line">{officer.displayName}</small>}
                  </div>
                </div>
                <span>
                  Deploys at <b>{p.finalStrength} / {p.maxStrength} Strength</b>
                  {p.cartBonus > 0 ? ` (${p.baseStrength} + ${p.cartBonus} cart)` : ""}
                </span>
                <small className="choice-cost">{cartFateLabel(p.cartFate, p.cartBonus)}</small>
              </button>
            );
          })}
        </div>

        {activePreview.ok && (
          <div className="decision-preview-box" data-testid="escort-preview-summary">
            <strong>Escort obligation:</strong>{" "}
            <strong>{companyName(activePreview.preview.escortRegimentId)}</strong> will deploy at{" "}
            <strong>{activePreview.preview.finalStrength} Strength</strong> ({cartFateLabel(activePreview.preview.cartFate, activePreview.preview.cartBonus)}).
            If this company survives Twin Fords, the convoy escapes — even if the assault on the East Fort fails. If it breaks, the convoy is lost — even if you take the fort.
          </div>
        )}

        <p className="provisional-note">
          Provisional muster floor: infantry rallies to at least 8 Strength; Wand Battery rallies to at least 9. Supply cart healing applies once after recovery.
        </p>

        <div className="control-buttons">
          <button
            type="button"
            className="action-button primary-action"
            data-testid="confirm-escort-btn"
            onClick={() => {
              dialog.current?.close();
              onConfirmEscort(selectedEscort);
            }}
          >
            Confirm escort &amp; plan crossing
          </button>
          <button type="button" className="action-button" onClick={onExport}>
            <Icon name="download" /> Export campaign JSON
          </button>
          <button type="button" className="action-button" onClick={() => dialog.current?.close()}>
            View board
          </button>
        </div>
      </div>
    </dialog>
  );
}

export function DeploymentDialog({
  dialog,
  run,
  onConfirmFlank,
  onExport,
}: {
  dialog: RefObject<HTMLDialogElement | null>;
  run: CampaignRun;
  onConfirmFlank: (flank: CrossingFlankOption) => void;
  onExport: () => void;
}) {
  const [selectedFlank, setSelectedFlank] = useState<CrossingFlankOption>("north");

  useEffect(() => {
    if (dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      dialog.current.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
      dialog.current.scrollTop = 0;
    }
  }, [dialog, run.stage, run.seed]);

  const muster = run.muster;
  const openingCart = run.decisions.openingCart;
  const escortSlot = run.decisions.escortSlot;
  if (!muster || !openingCart || !escortSlot) return null;

  const previewResult = previewFlankDeployment(muster.roster, openingCart, escortSlot, selectedFlank);

  return (
    <dialog
      ref={dialog}
      className="field-dialog campaign-dialog"
      data-testid="deployment-dialog"
      aria-labelledby="deployment-heading"
    >
      <div className="campaign-road-banner">
        <span className="banner-caption">West Bank Overlook · Twin Fords Crossing Plan</span>
      </div>
      <div className="dialog-body">
        <ExpeditionStepper stage="deployment" />
        <div className="eyebrow">Decision 3 of 3 &nbsp; / &nbsp; Before Twin Fords &nbsp; / &nbsp; Seed {run.seed}</div>
        <h2 id="deployment-heading" tabIndex={-1}>Assign the Convoy Crossing Flank</h2>
        <p className="campaign-lead">
          Two stone bridges cross the river ahead: the North Ford at F3 and the South Ford at F7.
          Place your escort on one crossing; the other guard company takes the opposite flank.
          Confirm once before giving your first Twin Fords order.
        </p>

        <div
          className="choice-grid"
          role="radiogroup"
          aria-label="Choose crossing flank"
          onKeyDown={moveRadioFocus}
        >
          <button
            type="button"
            role="radio"
            aria-checked={selectedFlank === "north"}
            tabIndex={selectedFlank === "north" ? 0 : -1}
            className="choice-card"
            data-testid="flank-north"
            onClick={() => setSelectedFlank("north")}
          >
            <strong>North Crossing · C3 → F3</strong>
            <span>Convoy escort deploys at C3 (N1) facing the northern bridge; opposite guard takes C7 (S1).</span>
            <small className="choice-cost">Escort keeps normal combat and capture actions; survival decides convoy escape.</small>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={selectedFlank === "south"}
            tabIndex={selectedFlank === "south" ? 0 : -1}
            className="choice-card"
            data-testid="flank-south"
            onClick={() => setSelectedFlank("south")}
          >
            <strong>South Crossing · C7 → F7</strong>
            <span>Convoy escort deploys at C7 (S1) facing the southern bridge; opposite guard takes C3 (N1).</span>
            <small className="choice-cost">Escort keeps normal combat and capture actions; survival decides convoy escape.</small>
          </button>
        </div>

        {previewResult.ok && (
          <>
            <DeploymentPreviewMap deployment={previewResult.deployment} />
            <dl className="campaign-chronicle" data-testid="deployment-preview-summary">
              <div>
                <dt>Convoy Escort (Must Survive)</dt>
                <dd>
                  {(() => {
                    const escortOfficer = companyOfficer(previewResult.deployment.escortRegimentId);
                    return (
                      <div className="officer-cell">
                        {escortOfficer && (
                          <img
                            src={officerPortraitUrl(escortOfficer.portraitId)}
                            alt=""
                            className={`officer-avatar${escortOfficer.isReplacement ? " officer-replacement" : ""}`}
                          />
                        )}
                        <div>
                          <strong>{companyName(previewResult.deployment.escortRegimentId)}</strong>
                          {escortOfficer && <> · {escortOfficer.displayName}</>} —{" "}
                          {flankLabel(previewResult.deployment.escortFlank)} ({previewResult.deployment.escortUnitId}) at{" "}
                          <strong>{previewResult.deployment.escortStartStrength} Strength</strong>
                          {previewResult.deployment.cartBonus > 0 ? ` (+${previewResult.deployment.cartBonus} cart)` : ""}
                        </div>
                      </div>
                    );
                  })()}
                </dd>
              </div>
              <div>
                <dt>Opposite Flank</dt>
                <dd>
                  {(() => {
                    const otherOfficer = companyOfficer(previewResult.deployment.otherGuardRegimentId);
                    return (
                      <div className="officer-cell">
                        {otherOfficer && (
                          <img
                            src={officerPortraitUrl(otherOfficer.portraitId)}
                            alt=""
                            className={`officer-avatar${otherOfficer.isReplacement ? " officer-replacement" : ""}`}
                          />
                        )}
                        <div>
                          <strong>{companyName(previewResult.deployment.otherGuardRegimentId)}</strong>
                          {otherOfficer && <> · {otherOfficer.displayName}</>} —{" "}
                          {flankLabel(previewResult.deployment.otherGuardFlank)} ({previewResult.deployment.otherGuardUnitId}) at{" "}
                          <strong>{previewResult.deployment.otherGuardStartStrength} Strength</strong>
                        </div>
                      </div>
                    );
                  })()}
                </dd>
              </div>
            </dl>
          </>
        )}

        <div className="control-buttons">
          <button
            type="button"
            className="action-button primary-action"
            data-testid="confirm-deployment-btn"
            onClick={() => {
              dialog.current?.close();
              onConfirmFlank(selectedFlank);
            }}
          >
            Deploy &amp; march on Twin Fords
          </button>
          <button type="button" className="action-button" onClick={onExport}>
            <Icon name="download" /> Export campaign JSON
          </button>
        </div>
      </div>
    </dialog>
  );
}

export function CampaignResultDialog({
  dialog,
  run,
  onContinueChapter3,
  onRestartSameSeed,
  onRestartNewSeed,
  onExport,
}: {
  dialog: RefObject<HTMLDialogElement | null>;
  run: CampaignRun;
  onContinueChapter3?: () => void;
  onRestartSameSeed: () => void;
  onRestartNewSeed: () => void;
  onExport: () => void;
}) {
  useEffect(() => {
    if (dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      dialog.current.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
      dialog.current.scrollTop = 0;
    }
  }, [dialog, run.stage, run.seed]);

  const rgOutcome = run.redGorge.state.outcome;
  const tfBattle = run.twinFords;
  const tfOutcome = tfBattle?.state.outcome;
  const deployment = run.deployment;
  const ending = run.ending;
  if (!rgOutcome || !tfBattle || !tfOutcome || !deployment || !ending) return null;

  const retreat = !ending.fortTaken && resolveCampaignArcEnding({
    redGorgeWon: rgOutcome.winner === "defender",
    twinFordsWon: false,
    convoySaved: ending.convoyEscaped,
    familiesFate: ending.familiesFate,
    reachedChapter3: false,
  });
  const finalUnits = new Map(tfBattle.state.units.map((u) => [u.id, u.strength]));
  const history = deriveCampaignServiceHistory(run);
  const memorial = deriveCampaignMemorialAndHonours(run, history);
  const contrastLabel =
    ending.endingId === "fort_taken_convoy_lost"
      ? "Pyrrhic Assault — The fort fell to your banner, but the convoy was lost when its escort broke."
      : ending.endingId === "fort_lost_convoy_saved"
        ? "Fighting Withdrawal — The assault on the fort failed, yet the surviving escort brought the convoy clear."
        : ending.endingId === "fort_taken_convoy_saved"
          ? "Full Relief — Both the East Fort and the convoy crossing succeeded."
          : "Broken Column — Neither the fort nor the convoy escort survived the crossing.";

  return (
    <dialog
      ref={dialog}
      className="field-dialog campaign-dialog"
      data-testid="campaign-result"
      data-campaign-outcome={ending.fortTaken ? "victory" : "defeat"}
      data-ending-id={ending.endingId}
      data-convoy-escaped={String(ending.convoyEscaped)}
      aria-labelledby="campaign-result-heading"
    >
      <div className="campaign-road-banner">
        <span className="banner-caption">Chapter 2 · Twin Fords</span>
      </div>
      <div className="dialog-body">
        <ExpeditionStepper stage="complete" />
        <div className="eyebrow">
          Expedition Record &nbsp; / &nbsp; Seed {run.seed}
        </div>
        <h2 id="campaign-result-heading" tabIndex={-1}>{endingHeadline(ending)}</h2>
        <p className="campaign-lead" data-testid="campaign-ending-narrative">{endingNarrative(ending)}</p>

        <div className="ending-pillars" data-testid="ending-pillars">
          <div className={`pillar-card ${ending.fortTaken ? "pillar-good" : "pillar-bad"}`}>
            <span className="eyebrow">East Fort Control</span>
            <strong>{ending.fortTaken ? "Fort Taken" : "Assault Repulsed"}</strong>
            <small>{outcomeLine(tfBattle.scenario, tfOutcome)}</small>
          </div>
          <div className={`pillar-card ${ending.convoyEscaped ? "pillar-good" : "pillar-bad"}`}>
            <span className="eyebrow">Convoy Fate</span>
            <strong>{ending.convoyEscaped ? "Convoy Escaped" : "Convoy Lost"}</strong>
            <small>
              {companyName(ending.escortRegimentId)} ({flankLabel(ending.escortFlank)}):{" "}
              {ending.escortSurvived ? `${ending.escortRemainingStrength} Str remaining` : "Broken"}
            </small>
          </div>
        </div>

        <p className="decision-preview-box" data-testid="ending-contrast-summary">{contrastLabel}</p>

        {retreat && retreat.ok && (
          <details className="memorial-panel retreat-ending" data-testid="retreat-ending" data-arc-ending-id={retreat.result.ending.id}>
            <summary>Retreat at Twin Fords · Read your ending</summary>
            <h3>{retreat.result.ending.title}</h3>
            <p>{retreat.result.ending.summary}</p>
            <ul className="service-deed-list">
              {retreat.result.chronicleClauses.map(clause => <li key={clause}>{clause}</li>)}
            </ul>
            <p>Your expedition ends here. This checkpoint stays available if you decide to press on.</p>
          </details>
        )}

        <div className="control-buttons">
          {onContinueChapter3 && (
            <button
              type="button"
              className="action-button primary-action"
              data-testid="continue-chapter3-btn"
              onClick={() => {
                dialog.current?.close();
                onContinueChapter3();
              }}
            >
              Continue to Chapter 3 · The Stone Gate
            </button>
          )}
        </div>

        <dl className="campaign-chronicle">
          <div>
            <dt>Battle 1 · Red Gorge</dt>
            <dd>
              <strong>{rgOutcome.winner === "defender" ? "Blue Garrison Held" : "Blue Garrison Driven Back"}</strong>{" "}
              (Round {run.redGorge.state.round} · {sideName(rgOutcome.winner)} win) — {outcomeLine(run.redGorge.scenario, rgOutcome)}
            </dd>
          </div>
          <div>
            <dt>Decisions &amp; Supply Ledger</dt>
            <dd>
              <strong>Cart:</strong> {cartFateLabel(ending.cartFate, ending.cartBonusApplied)} ·{" "}
              <strong>Families:</strong>{" "}
              {ending.familiesFate === "escaped_with_convoy"
                ? "Rescued & escaped with convoy"
                : ending.familiesFate === "lost_with_convoy"
                  ? "Joined convoy; lost when escort broke"
                  : "Left behind when cart was retained"}
            </dd>
          </div>
        </dl>

        <div className="muster-table-wrap">
          <table className="muster-table">
            <thead>
              <tr>
                <th scope="col">Company</th>
                <th scope="col">Service Record</th>
                <th scope="col">Final Status</th>
              </tr>
            </thead>
            <tbody>
              {deployment.companies.map((entry) => {
                const endStrength = finalUnits.get(entry.unitId) ?? 0;
                const survived = endStrength > 0;
                const officer = companyOfficer(entry.regimentId);
                const fallenOfficer = entry.lostRegimentId ? companyOfficer(entry.lostRegimentId) : null;
                const record = history.recordsByRegiment[entry.regimentId];
                const award = memorial.awardsByRegiment[entry.regimentId];
                const topDeeds = selectHighlightDeeds(record, 2).filter((d) => d.kind !== "battle_result");
                return (
                  <tr
                    key={entry.unitId}
                    data-regiment={entry.regimentId}
                    data-officer-id={officer?.officerId}
                    data-officer-replacement={officer ? String(officer.isReplacement) : undefined}
                    data-honour={award?.honourId}
                  >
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
                          <strong>{companyName(entry.regimentId)}</strong>
                          {officer && <small className="officer-line">{officer.displayName}</small>}
                          {award && <small className="honour-pill">✦ {award.title}</small>}
                          {entry.isEscort && <small className="muster-sub">★ Convoy Escort</small>}
                          {entry.lostRegimentId && (
                            <small className="muster-sub">
                              Replaced fallen {companyName(entry.lostRegimentId)}
                              {fallenOfficer ? ` (${fallenOfficer.displayName})` : ""}
                            </small>
                          )}
                        </div>
                      </div>
                    </td>
                    <td data-testid={`final-service-${entry.regimentId}`}>
                      <div>{entry.unitId} at {entry.deployHex} ({entry.strength} Str)</div>
                      <small className="muster-service-line">{serviceTallyLine(record)}</small>
                      {topDeeds.map((deed) => (
                        <small key={deed.id} className="muster-sub" data-event-index={deed.eventIndex}>
                          {deed.summary}
                        </small>
                      ))}
                    </td>
                    <td>
                      <span className={`status-pill ${survived ? "status-survivor" : "status-fallen"}`}>
                        {survived ? `Survived (${endStrength} Str)` : "Fallen at Twin Fords"}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <MemorialAndHonoursBlock memorial={memorial} testIdPrefix="result" />

        <div className="control-buttons">
          <button
            type="button"
            className={`action-button${onContinueChapter3 ? "" : " primary-action"}`}
            data-testid="campaign-restart-same"
            onClick={() => {
              dialog.current?.close();
              onRestartSameSeed();
            }}
          >
            Restart campaign (same seed)
          </button>
          <button
            type="button"
            className="action-button"
            data-testid="campaign-restart-new"
            onClick={() => {
              dialog.current?.close();
              onRestartNewSeed();
            }}
          >
            New campaign seed
          </button>
          <button type="button" className="action-button" onClick={onExport}>
            <Icon name="download" /> Export campaign JSON
          </button>
          <button type="button" className="action-button" onClick={() => dialog.current?.close()}>
            View board
          </button>
        </div>
      </div>
    </dialog>
  );
}

export function CampaignControls({
  run,
  onRestartSameSeed,
  onRestartNewSeed,
  onSave,
  onLoad,
  onExport,
  onImport,
  onOpenStageDialog,
  onOpenMemorial,
}: {
  run: CampaignRun;
  onRestartSameSeed: () => void;
  onRestartNewSeed: () => void;
  onSave: () => void;
  onLoad: () => void;
  onExport: () => void;
  onImport: (file: File) => Promise<void>;
  onOpenStageDialog?: () => void;
  onOpenMemorial?: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const memorial = deriveCampaignMemorialAndHonours(run);
  const stageButtonLabel =
    run.stage === "opening"
      ? "Open supply decision"
      : run.stage === "muster"
        ? "Open muster & escort"
        : run.stage === "deployment"
          ? "Choose crossing flank"
          : "View expedition record";

  const escortLive = run.deployment && run.twinFords
    ? run.twinFords.state.units.find((u) => u.id === run.deployment!.escortUnitId)
    : null;

  return (
    <section className="field-card match-controls" aria-labelledby="campaign-controls-heading" data-testid="campaign-controls">
      <h2 id="campaign-controls-heading"><Icon name="banner" /> Campaign expedition</h2>
      <dl className="order-details">
        <div><dt>Stage</dt><dd data-testid="campaign-stage-label">{campaignStageLabel(run.stage)}</dd></div>
        <div><dt>Campaign seed</dt><dd>{run.seed}</dd></div>
        {run.veteran && <div><dt>Difficulty</dt><dd data-testid="campaign-difficulty-label">Veteran AI</dd></div>}
        {run.decisions.openingCart && (
          <div>
            <dt>Supply cart</dt>
            <dd>{run.decisions.openingCart === "rescue_families" ? "Sent for families" : "Kept for wounded"}</dd>
          </div>
        )}
        {run.deployment && (
          <div data-testid="convoy-escort-status">
            <dt>Convoy escort</dt>
            <dd>
              {companyName(run.deployment.escortRegimentId)}
              {(() => {
                const escortOfficer = companyOfficer(run.deployment.escortRegimentId);
                return escortOfficer ? ` · ${escortOfficer.shortName}` : "";
              })()} ({run.deployment.escortUnitId}){" "}
              {escortLive ? `· ${escortLive.strength} Str` : "· Broken"}
            </dd>
          </div>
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
        <button type="button" className="action-button" onClick={onRestartSameSeed}>
          <Icon name="restart" /> Restart seed
        </button>
        <button type="button" className="action-button" onClick={onRestartNewSeed}>
          <Icon name="dice" /> New seed
        </button>
      </div>
      <div className="save-actions">
        <button type="button" onClick={onSave}><Icon name="save" />Save</button>
        <button type="button" onClick={onLoad}><Icon name="load" />Load</button>
        <button type="button" aria-label="Export campaign JSON" title="Export campaign JSON" onClick={onExport}>
          <Icon name="download" />Export
        </button>
        <button type="button" aria-label="Import campaign JSON" title="Import campaign JSON" onClick={() => input.current?.click()}>
          <Icon name="upload" />Import
        </button>
      </div>
      <input
        ref={input}
        hidden
        type="file"
        accept=".json,application/json"
        aria-label="Import campaign file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void onImport(file);
        }}
      />
    </section>
  );
}
