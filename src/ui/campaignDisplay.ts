import type { ExpeditionChapter3Run } from "../engine/campaignRoutes";
import type { MusterEntry } from "../engine/campaign";
import type { CampaignEnding, CartFate, CrossingFlankOption, DeployedCompany } from "../engine/campaignConvoy";
import type { CompanyServiceRecord } from "../engine/campaignHistory";
import type { CampaignRun, CampaignStage } from "../engine/campaignLog";
import { resolveCompanyOfficer } from "../engine/campaignOfficers";
import type { CompanyOfficer } from "../engine/campaignOfficers";
import type { Outcome, Scenario } from "../engine/types";
import { commanderTitle } from "./battlefields";

const COMPANY_NAMES: Readonly<Record<string, string>> = {
  "west-guard": "West Guard",
  "west-guard-replacement": "West Guard (Replacement)",
  "east-guard": "East Guard",
  "east-guard-replacement": "East Guard (Replacement)",
  "wand-battery": "Wand Battery",
  "wand-battery-replacement": "Wand Battery (Replacement)",
  "relief-guard": "Relief Guard",
  "field-commander": "Field Commander",
  "field-commander-replacement": "Field Commander (Replacement)",
  "relief-guard-replacement": "Relief Guard (Replacement)",
  "highland-reserve-guard": "Highland Reserve Guard",
  "bastion-reserve-battery": "Bastion Reserve Battery",
};

const RED_GORGE_REGIMENTS: Readonly<Record<string, string>> = {
  G1: "west-guard",
  G2: "east-guard",
  WB: "wand-battery",
};

export function companyName(regimentId: string): string {
  return COMPANY_NAMES[regimentId] ?? regimentId;
}

export function companyOfficer(regimentId: string): CompanyOfficer | null {
  return resolveCompanyOfficer(regimentId);
}

export function companyWithOfficer(regimentId: string): string {
  const officer = resolveCompanyOfficer(regimentId);
  return officer ? `${companyName(regimentId)} (${officer.displayName})` : companyName(regimentId);
}

export function serviceTallyLine(record: CompanyServiceRecord | null | undefined): string {
  if (!record || record.battles.length === 0) return "No prior battles — fresh muster";
  const { damageDealt, enemiesRouted, capturePointsApplied, damageTaken, strikesMade } = record.totals;
  const parts: string[] = [];
  if (damageDealt > 0 || strikesMade > 0) parts.push(`${damageDealt} dmg dealt`);
  if (enemiesRouted > 0) parts.push(`${enemiesRouted} ${enemiesRouted === 1 ? "rout" : "routs"}`);
  if (capturePointsApplied > 0) parts.push(`${capturePointsApplied} CP pressed`);
  if (damageTaken > 0) parts.push(`${damageTaken} lost`);
  return parts.length > 0 ? parts.join(" · ") : "Held line without combat";
}

export function flankLabel(flank: CrossingFlankOption): string {
  return flank === "north" ? "North Ford (C3 → F3)" : "South Ford (C7 → F7)";
}

export function cartFateLabel(fate: CartFate, bonus: number): string {
  switch (fate) {
    case "sent_for_families":
      return "Sent ahead to rescue stranded families";
    case "spent_on_escort":
      return `Spent on escort (+${bonus} Strength restored)`;
    case "provisions_preserved":
      return "Escort already full — provisions preserved";
  }
}

export function campaignStageLabel(stage: CampaignStage): string {
  switch (stage) {
    case "opening":
      return "Before Red Gorge · Supply Decision";
    case "red_gorge":
      return "Battle 1 · Red Gorge";
    case "muster":
      return "Muster · Assign Escort";
    case "deployment":
      return "Before Crossing · Flank Deployment";
    case "twin_fords":
      return "Battle 2 · Twin Fords";
    case "complete":
      return "Expedition Record";
  }
}

export function outcomeLine(scenario: Scenario, outcome: Outcome): string {
  const objective = scenario.terrainTypes.tower.label;
  switch (outcome.reason) {
    case "tower_captured":
      return `The ${objective} fell.`;
    case "commander_broken":
      return `The ${commanderTitle(scenario)} was defeated.`;
    case "defenders_routed":
      return "All Defender regiments were defeated.";
    case "attackers_routed":
      return "All Attacker regiments were defeated.";
    case "hold_signal":
      return `Defenders held the ${objective} through Round ${scenario.rules.maxRounds}.`;
  }
}

export function endingHeadline(ending: CampaignEnding): string {
  switch (ending.endingId) {
    case "fort_taken_convoy_saved":
      return "East Fort Taken — Convoy Escaped";
    case "fort_taken_convoy_lost":
      return "East Fort Taken — Convoy Lost";
    case "fort_lost_convoy_saved":
      return "Assault Repulsed — Convoy Saved";
    case "fort_lost_convoy_lost":
      return "Assault Repulsed — Convoy Lost";
  }
}

export function endingNarrative(ending: CampaignEnding): string {
  const escort = companyName(ending.escortRegimentId);
  const route = ending.escortFlank === "north" ? "northern crossing (F3)" : "southern crossing (F7)";
  const familiesClause =
    ending.familiesFate === "escaped_with_convoy"
      ? "The stranded families you brought into the column reached safety alongside the convoy."
      : ending.familiesFate === "lost_with_convoy"
        ? "The stranded families travelling with the convoy were lost when the escort broke."
        : "The supply cart stayed with the column rather than going back for the stranded families.";
  switch (ending.endingId) {
    case "fort_taken_convoy_saved":
      return `We took the East Fort, and the convoy escaped. ${escort}, assigned to the ${route}, survived with ${ending.escortRemainingStrength} Strength. ${familiesClause}`;
    case "fort_taken_convoy_lost":
      return `We took the East Fort, yet ${escort}, assigned to the ${route}, broke before the convoy could escape. ${familiesClause}`;
    case "fort_lost_convoy_saved":
      return `The assault on the East Fort failed, yet ${escort} survived its assignment to the ${route} (${ending.escortRemainingStrength} Strength) and brought the convoy clear of the gorge. ${familiesClause}`;
    case "fort_lost_convoy_lost":
      return `The assault on the East Fort failed, and the convoy was lost when ${escort}, assigned to the ${route}, broke. ${familiesClause}`;
  }
}

export function musterStrengthNote(entry: MusterEntry | DeployedCompany): string {
  const cartBonus = "cartBonus" in entry ? entry.cartBonus : 0;
  const baseStr = entry.strength - cartBonus;
  const cartSuffix = cartBonus > 0 ? ` +${cartBonus} cart → ${entry.strength}` : "";
  if (entry.status === "fresh") return `Fresh at ${entry.strength}`;
  if (entry.status === "replacement") {
    const lost = entry.lostRegimentId ? companyName(entry.lostRegimentId) : "previous company";
    return `0 (Lost ${lost}) → ${baseStr}${cartSuffix}`;
  }
  if (entry.recovered > 0) {
    return `${entry.remainingStrength} → ${baseStr} (+${entry.recovered} recovered)${cartSuffix}`;
  }
  return `${entry.remainingStrength} → ${baseStr} (intact)${cartSuffix}`;
}

export interface UnitCampaignBadge {
  readonly regimentId: string;
  readonly company: string;
  readonly officer: CompanyOfficer | null;
  readonly fallenOfficer: CompanyOfficer | null;
  readonly isEscort: boolean;
  readonly tag: string;
  readonly detail: string;
}

export function unitCampaignBadge(run: CampaignRun | null | undefined, unitId: string,
  expedition?: ExpeditionChapter3Run | null,
): UnitCampaignBadge | null {
  if (!run) return null;
  if (expedition) {
    if (expedition.chapter4Muster && expedition.ashenCauseway) {
      const member = expedition.chapter4Muster.find((entry) => entry.unitId === unitId);
      if (!member) return null;
      const { regimentId } = member;
      const company = companyName(regimentId);
      const officer = companyOfficer(regimentId);
      const fallenOfficer = member.lostRegimentId ? resolveCompanyOfficer(member.lostRegimentId) : null;
      const tag = member.status === "replacement" ? "Causeway replacement" : "Ashen Causeway assault";
      const leader = officer?.displayName;
      return {
        regimentId,
        company,
        officer,
        fallenOfficer,
        isEscort: false,
        tag,
        detail: leader ? `${leader} leads ${company} · ${tag}` : `${company} · ${tag}`,
      };
    }
    const wave = expedition.waveEncounter;
    const slot = wave?.wave2State ? wave.wave2Roster : expedition.baseMuster;
    const member = slot.find(entry => entry.unitId === unitId);
    if (!member) return null;
    const { regimentId } = member;
    const reserve = wave?.reservePool.find(r => r.regimentId === regimentId);
    const company = reserve?.name ?? companyName(regimentId);
    const officer = reserve ? null : companyOfficer(regimentId);
    const tag = reserve ? "Reserve relief" : wave?.wave2State ? "Gate Keep garrison" : "Stone Gate assault";
    const leader = reserve?.officerName ?? officer?.displayName;
    return { regimentId, company, officer, fallenOfficer: null, isEscort: false, tag,
      detail: leader ? `${leader} leads ${company} · ${tag}` : `${company} · ${tag}` };
  }
  if (run.stage === "opening" || run.stage === "red_gorge" || run.stage === "muster" || run.stage === "deployment") {
    const regimentId = RED_GORGE_REGIMENTS[unitId];
    if (!regimentId) return null;
    const company = companyName(regimentId);
    const officer = resolveCompanyOfficer(regimentId);
    return {
      regimentId,
      company,
      officer,
      fallenOfficer: null,
      isEscort: false,
      tag: `${company} · Red Gorge garrison`,
      detail: `${officer ? `${officer.displayName} leads ` : ""}${company}, carrying surviving Strength forward to Twin Fords.`,
    };
  }
  const deployed = run.deployment?.companies.find((item) => item.unitId === unitId);
  if (!deployed) return null;
  const company = companyName(deployed.regimentId);
  const officer = resolveCompanyOfficer(deployed.regimentId);
  const fallenOfficer = deployed.lostRegimentId ? resolveCompanyOfficer(deployed.lostRegimentId) : null;
  const escortPrefix = deployed.isEscort ? "Convoy Escort · " : "";
  const cartNote = deployed.cartBonus > 0 ? ` (+${deployed.cartBonus} cart)` : "";
  if (deployed.status === "survivor") {
    const tag = deployed.recovered > 0 || deployed.cartBonus > 0
      ? `${escortPrefix}Survivor (${deployed.remainingStrength}→${deployed.strength})`
      : `${escortPrefix}Survivor (${deployed.strength} Str)`;
    const detail = `${officer ? `${officer.displayName} and ` : ""}${company} survived Red Gorge at ${deployed.remainingStrength} Strength` +
      (deployed.recovered > 0 ? `, recovered +${deployed.recovered}` : "") +
      `${cartNote}${deployed.isEscort ? `. Assigned as convoy escort on the ${deployed.assignedFlank} flank (${deployed.deployHex} → ${deployed.crossingHex}): must survive for the convoy to escape.` : "."}`;
    return { regimentId: deployed.regimentId, company, officer, fallenOfficer: null, isEscort: deployed.isEscort, tag, detail };
  }
  if (deployed.status === "replacement") {
    const lost = deployed.lostRegimentId ? companyName(deployed.lostRegimentId) : "fallen garrison";
    const fallenNote = fallenOfficer ? ` (${fallenOfficer.displayName})` : "";
    return {
      regimentId: deployed.regimentId,
      company,
      officer,
      fallenOfficer,
      isEscort: deployed.isEscort,
      tag: `${escortPrefix}Replaced ${lost}${cartNote}`,
      detail: `${officer ? `${officer.displayName} commands this replacement company, raised ` : "Raised "}at ${deployed.strength - deployed.cartBonus} Strength after ${lost}${fallenNote} fell at Red Gorge${cartNote}. Replacements inherit no fallen officer's record` +
        `${deployed.isEscort ? `. Assigned as convoy escort on the ${deployed.assignedFlank} flank (${deployed.deployHex} → ${deployed.crossingHex}): must survive for the convoy to escape.` : "."}`,
    };
  }
  return {
    regimentId: deployed.regimentId,
    company,
    officer,
    fallenOfficer: null,
    isEscort: false,
    tag: `${company} · Fresh arrival`,
    detail: `${officer ? `${officer.displayName} leads ` : ""}${company}, joining the relief column fresh at ${deployed.strength} Strength.`,
  };
}
