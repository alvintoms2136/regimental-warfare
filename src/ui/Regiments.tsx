import type { ExpeditionChapter3Run } from "../engine/campaignRoutes";
import type { CampaignRun } from "../engine/campaignLog";
import { deriveCampaignMemorialAndHonours } from "../engine/campaignMemorial";
import type { Scenario, Unit } from "../engine/types";
import { faction, unitStatus } from "./battlefields";
import { unitCampaignBadge } from "./campaignDisplay";
import { Icon } from "./Insignia";
import { officerPortraitUrl } from "./officerPortraits";
import { unitArt } from "./TacticalBoard";
import goblin from "./art/goblin-portrait.webp";
import guard from "./art/guard-portrait.webp";
import commander from "./art/commander-portrait.webp";
import battery from "./art/battery-portrait.webp";
import catapult from "./art/catapult-portrait.webp";

function portrait(scenario: Scenario, unit: Unit) {
  const army = faction(scenario, unit.side);
  if (unit.isCommander) return army === "blue" ? unitArt(scenario, unit) : commander;
  if (unit.role === "battery") return army === "rust" ? catapult : battery;
  if (unit.role === "infantry") return army === "rust" ? goblin : guard;
  return unitArt(scenario, unit);
}

function shortName(unit: Unit) {
  return unit.isCommander ? unit.name.split("'s ")[0] : unit.name.split(" (")[0];
}

export function OrdersPortrait({
  scenario,
  unit,
  campaignRun,
  expedition,
}: {
  scenario: Scenario;
  unit: Unit;
  campaignRun?: CampaignRun | null;
  expedition?: ExpeditionChapter3Run | null;
}) {
  const badge = unitCampaignBadge(campaignRun, unit.id, expedition);
  const award = campaignRun && badge
    ? deriveCampaignMemorialAndHonours(campaignRun, undefined, undefined, undefined, expedition).awardsByRegiment[badge.regimentId] ?? null
    : null;
  const src = badge?.officer ? officerPortraitUrl(badge.officer.portraitId) : portrait(scenario, unit);
  return <div
    className="orders-portrait"
    data-side={unit.side}
    data-campaign-regiment={badge?.regimentId}
    data-officer-id={badge?.officer?.officerId}
    data-officer-replacement={badge?.officer ? String(badge.officer.isReplacement) : undefined}
    data-honour={award?.honourId}
  >
    <img src={src} alt="" className={badge?.officer?.isReplacement ? "officer-replacement" : undefined} />
    <div><span className="eyebrow">{unit.id} · {scenario.roles[unit.role].label}</span>
      <h3>{badge ? badge.company : shortName(unit)}</h3>
      {badge?.officer && <small className="campaign-officer-line" data-testid="orders-officer-name">{badge.officer.displayName}</small>}
      {award && <small className="honour-pill" data-testid="orders-honour-pill" title={`${award.earnedReason} (Cosmetic only — no combat bonus)`}>✦ {award.title}</small>}
      {badge && <small className="campaign-unit-tag">{badge.tag}</small>}
      {unitStatus(unit) && <small className="unit-status">{unitStatus(unit)}</small>}</div>
  </div>;
}

export function Regiments({ scenario, units, selectedId, disabled, choose, campaignRun, expedition }: {
  scenario: Scenario;
  units: readonly Unit[];
  selectedId: string | null;
  disabled: boolean;
  choose: (id: string) => void;
  campaignRun?: CampaignRun | null;
  expedition?: ExpeditionChapter3Run | null;
}) {
  const ready = units.filter(unit => !unit.acted).length;
  const memorial = campaignRun ? deriveCampaignMemorialAndHonours(campaignRun, undefined, undefined, undefined, expedition) : null;
  return <section className="field-card roster" aria-labelledby="roster-title">
    <h2 id="roster-title"><Icon name="banner" /> Regiments <small>{ready} ready</small></h2>
    <div className="ranks">
      {units.map(unit => {
        const badge = unitCampaignBadge(campaignRun, unit.id, expedition);
        const award = memorial && badge ? memorial.awardsByRegiment[badge.regimentId] ?? null : null;
        const src = badge?.officer ? officerPortraitUrl(badge.officer.portraitId) : portrait(scenario, unit);
        return (
          <button key={unit.id} type="button" className="regiment" data-side={unit.side} data-acted={unit.acted}
            data-campaign-regiment={badge?.regimentId}
            data-officer-id={badge?.officer?.officerId}
            data-officer-replacement={badge?.officer ? String(badge.officer.isReplacement) : undefined}
            data-honour={award?.honourId}
            aria-pressed={selectedId === unit.id} disabled={disabled}
            aria-label={`Select ${badge ? `${badge.company}${badge.officer ? `, ${badge.officer.displayName}` : ""}` : unit.name} at ${unit.hex}, ${unit.strength} Strength`} onClick={() => choose(unit.id)}>
            <img alt="" src={src} className={badge?.officer?.isReplacement ? "officer-replacement" : undefined} />
            <span>{badge ? badge.company : shortName(unit)}
              {badge?.officer && <small className="campaign-officer-line">{badge.officer.displayName}</small>}
              <small>{unit.id} &nbsp;·&nbsp; {unit.hex} &nbsp;·&nbsp; {unit.acted ? "Acted" : scenario.roles[unit.role].label}</small>
              {award && <small className="honour-pill">✦ {award.title}</small>}
              {badge && <small className="campaign-unit-tag">{badge.tag}</small>}
              {unitStatus(unit) && <small className="unit-status">{unitStatus(unit)}</small>}
            </span>
            <strong title="Strength">{unit.strength}</strong>
          </button>
        );
      })}
    </div>
  </section>;
}
