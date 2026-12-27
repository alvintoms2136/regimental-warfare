import type { ExpeditionChapter3Run } from "../engine/campaignRoutes";
import { deriveCampaignServiceHistory, selectHighlightDeeds } from "../engine/campaignHistory";
import type { CampaignRun } from "../engine/campaignLog";
import { deriveCampaignMemorialAndHonours } from "../engine/campaignMemorial";
import type { Scenario, Unit } from "../engine/types";
import { briefing } from "./battlefields";
import { serviceTallyLine, unitCampaignBadge } from "./campaignDisplay";
import { OrdersPortrait } from "./Regiments";

export function describeCombat(scenario: Scenario) {
  const { matchupTwice: factors, armorMitigationPct, terrainStarMitigationPct, maxMitigationPct } = scenario.rules.combat;
  return {
    mitigation: `Damage falls by ${armorMitigationPct}% per Armor point and ${terrainStarMitigationPct}% per Cover star, up to ${maxMitigationPct}% total.`,
    matchup: {
      infantry: `Deals ${factors.infantry_vs_heavy! / 2}× damage to heavy armor.`,
      heavy: `Deals ${factors.heavy_vs_infantry! / 2}× damage to infantry. Cannot cross ridges. Vulnerable to batteries.`,
      battery: `Deals ${factors.battery_vs_heavy! / 2}× damage to heavy armor. Move or fire. Cannot counterattack.`,
    },
  };
}

export function Inspector({
  scenario,
  unit,
  close,
  campaignRun,
  expedition,
}: {
  scenario: Scenario;
  unit: Unit;
  close: () => void;
  campaignRun?: CampaignRun | null;
  expedition?: ExpeditionChapter3Run | null;
}) {
  const role = scenario.roles[unit.role];
  const terrain = scenario.terrainTypes[scenario.cellsById[unit.hex]!.terrain];
  const { target } = briefing(scenario);
  const { matchup, mitigation } = describeCombat(scenario);
  const badge = unitCampaignBadge(campaignRun, unit.id, expedition);
  const serviceHistory = campaignRun ? deriveCampaignServiceHistory(campaignRun, undefined, expedition) : null;
  const serviceRecord = serviceHistory && badge ? serviceHistory.recordsByRegiment[badge.regimentId] ?? null : null;
  const memorial = campaignRun && serviceHistory ? deriveCampaignMemorialAndHonours(campaignRun, serviceHistory, undefined, undefined, expedition) : null;
  const honourAwards = memorial && badge ? memorial.allAwardsByRegiment[badge.regimentId] ?? [] : [];
  const highlightDeeds = selectHighlightDeeds(serviceRecord, 4);
  return <div data-testid="inspector">
    <OrdersPortrait scenario={scenario} unit={unit} campaignRun={campaignRun} expedition={expedition} />
    {badge?.officer && (
      <p
        className="inspector-officer-note"
        data-testid="inspector-officer"
        data-officer-id={badge.officer.officerId}
        data-officer-replacement={String(badge.officer.isReplacement)}
      >
        <strong>{badge.officer.displayName}</strong> — {badge.officer.roleNote}
        {badge.fallenOfficer && (
          <span> Does not inherit {badge.fallenOfficer.displayName}&rsquo;s identity, honours, or service record.</span>
        )}
      </p>
    )}
    {badge && memorial && (
      <div
        className={`inspector-honour-box${honourAwards.length > 0 ? " is-awarded" : ""}`}
        data-testid="inspector-honour"
        data-honour-awarded={String(honourAwards.length > 0)}
      >
        {honourAwards.length > 0 ? (
          <>
            {honourAwards.map((award) => (
              <div key={award.honourId}>
                <strong>✦ {award.title}</strong> <span className="cosmetic-tag">Cosmetic · No combat bonus</span>
                <small>{award.earnedReason}</small>
              </div>
            ))}
          </>
        ) : (
          <>
            <strong>Battle Honours: None</strong> <span className="cosmetic-tag">Cosmetic · No combat bonus</span>
            <small>
              {badge.officer?.isReplacement
                ? "Replacements never inherit battle honours from fallen companies."
                : `Condition: ${memorial.distinction.conditionText}`}
            </small>
          </>
        )}
      </div>
    )}
    {badge && <p className="campaign-inspect-note" data-testid="campaign-unit-history">{badge.detail}</p>}
    {serviceRecord && (
      <div className="service-history-box" data-testid="inspector-service-history" data-regiment-id={serviceRecord.regimentId}>
        <div className="eyebrow">Service Record</div>
        <p className="service-tally">{serviceTallyLine(serviceRecord)}</p>
        {highlightDeeds.length > 0 ? (
          <ul className="service-deed-list">
            {highlightDeeds.map((deed) => (
              <li key={deed.id} data-battle={deed.battle} data-event-index={deed.eventIndex} data-deed-kind={deed.kind}>
                {deed.summary}
              </li>
            ))}
          </ul>
        ) : (
          <p className="service-empty">No combat deeds recorded for this company yet.</p>
        )}
      </div>
    )}
    <dl className="order-details">
      <div><dt>Strength</dt><dd>{unit.strength} / {unit.maxStrength}</dd></div>
      <div><dt>Armor</dt><dd>{role.armor}</dd></div>
      <div><dt>Move</dt><dd>{role.move}</dd></div>
      <div><dt>Range</dt><dd>{role.minRange}{role.maxRange !== role.minRange && `–${role.maxRange}`}</dd></div>
      <div><dt>{unit.hex} · {terrain.label}</dt><dd>{terrain.defenseStars} cover</dd></div>
    </dl>
    <p className="field-help">{unit.role === "infantry" && (unit.side === "attacker"
      ? `Attacking infantry can capture the ${target}. `
      : "Defending infantry holds crossings and blocks capture. ")}{matchup[unit.role]} {unit.isCommander && "Adjacent allies gain an extra hit. Losing the Commander ends the battle."}</p>
    <p className="field-help">{mitigation}</p>
    <p className="field-help">{unit.acted && "Already acted. "}Ranges assume a fresh turn and the current positions.</p>
    <button className="action-button" onClick={close}>Close inspection</button>
  </div>;
}
