import campaignFixture from "../../fixtures/campaign.v1.json" with { type: "json" };
import officersFixture from "../../fixtures/campaign-officers.v1.json" with { type: "json" };
import type { CampaignMusterPlan } from "./campaign";
import type { CampaignRun } from "./campaignLog";

export type OfficerPortraitId =
  | "officer-west-guard"
  | "officer-east-guard"
  | "officer-wand-battery"
  | "officer-relief-guard"
  | "officer-field-commander"
  | "replacement-guard"
  | "replacement-battery";

export interface CompanyOfficer {
  readonly officerId: string;
  readonly regimentId: string;
  readonly replacesRegimentId: string | null;
  readonly rank: string;
  readonly name: string;
  readonly displayName: string;
  readonly shortName: string;
  readonly roleNote: string;
  readonly portraitId: OfficerPortraitId;
  readonly isReplacement: boolean;
}

export interface CampaignOfficerManifest {
  readonly schemaVersion: string;
  readonly officersVersion: string;
  readonly campaignId: string;
  readonly provisional: boolean;
  readonly startingOfficers: readonly {
    readonly officerId: string;
    readonly regimentId: string;
    readonly rank: string;
    readonly name: string;
    readonly displayName: string;
    readonly shortName: string;
    readonly roleNote: string;
    readonly portraitId: string;
  }[];
  readonly replacementOfficers: readonly {
    readonly officerId: string;
    readonly regimentId: string;
    readonly replacesRegimentId: string;
    readonly rank: string;
    readonly name: string;
    readonly displayName: string;
    readonly shortName: string;
    readonly roleNote: string;
    readonly portraitId: string;
  }[];
}

export interface CampaignOfficerBinding {
  readonly unitId: string;
  readonly regimentId: string;
  readonly status: "garrison" | "survivor" | "replacement" | "fresh";
  readonly officer: CompanyOfficer;
  readonly fallenOfficer: CompanyOfficer | null;
}

export interface CampaignOfficerRosterSnapshot {
  readonly officersVersion: string;
  readonly active: readonly CampaignOfficerBinding[];
  readonly fallen: readonly CompanyOfficer[];
}

const VALID_PORTRAIT_IDS = new Set<string>([
  "officer-west-guard",
  "officer-east-guard",
  "officer-wand-battery",
  "officer-relief-guard",
  "officer-field-commander",
  "replacement-guard",
  "replacement-battery",
]);

const RED_GORGE_REGIMENT_BY_UNIT: Readonly<Record<string, string>> = Object.freeze({
  G1: "west-guard",
  G2: "east-guard",
  WB: "wand-battery",
});

export const campaignOfficers: CampaignOfficerManifest = Object.freeze(officersFixture);

function buildOfficerIndex(manifest: CampaignOfficerManifest): ReadonlyMap<string, CompanyOfficer> {
  const index = new Map<string, CompanyOfficer>();
  for (const item of manifest.startingOfficers) {
    index.set(
      item.regimentId,
      Object.freeze({
        officerId: item.officerId,
        regimentId: item.regimentId,
        replacesRegimentId: null,
        rank: item.rank,
        name: item.name,
        displayName: item.displayName,
        shortName: item.shortName,
        roleNote: item.roleNote,
        portraitId: item.portraitId as OfficerPortraitId,
        isReplacement: false,
      }),
    );
  }
  for (const item of manifest.replacementOfficers) {
    index.set(
      item.regimentId,
      Object.freeze({
        officerId: item.officerId,
        regimentId: item.regimentId,
        replacesRegimentId: item.replacesRegimentId,
        rank: item.rank,
        name: item.name,
        displayName: item.displayName,
        shortName: item.shortName,
        roleNote: item.roleNote,
        portraitId: item.portraitId as OfficerPortraitId,
        isReplacement: true,
      }),
    );
  }
  return index;
}

const DEFAULT_OFFICER_INDEX = buildOfficerIndex(campaignOfficers);

export function validateOfficerManifest(
  manifest: CampaignOfficerManifest = campaignOfficers,
  plan: CampaignMusterPlan = campaignFixture,
): { readonly ok: true } | { readonly ok: false; readonly error: string } {
  if (manifest.schemaVersion !== "1.0.0" || manifest.officersVersion !== "1.0.0") {
    return { ok: false, error: "Unsupported officer manifest version" };
  }
  if (manifest.campaignId !== plan.campaignId) {
    return { ok: false, error: "Officer manifest campaignId does not match campaign plan" };
  }

  const seenOfficerIds = new Set<string>();
  const seenNames = new Set<string>();
  const startingByRegiment = new Map<string, CampaignOfficerManifest["startingOfficers"][number]>();
  const replacementByRegiment = new Map<string, CampaignOfficerManifest["replacementOfficers"][number]>();

  for (const item of manifest.startingOfficers) {
    if (!item.officerId.trim() || !item.name.trim() || !item.displayName.trim() || !item.shortName.trim()) {
      return { ok: false, error: `Starting officer for ${item.regimentId} is missing identity fields` };
    }
    if (!VALID_PORTRAIT_IDS.has(item.portraitId)) {
      return { ok: false, error: `Unknown portraitId ${item.portraitId} for ${item.officerId}` };
    }
    if (seenOfficerIds.has(item.officerId) || seenNames.has(item.name.toLowerCase())) {
      return { ok: false, error: `Duplicate officer identity ${item.officerId}` };
    }
    if (startingByRegiment.has(item.regimentId)) {
      return { ok: false, error: `Duplicate starting officer for ${item.regimentId}` };
    }
    seenOfficerIds.add(item.officerId);
    seenNames.add(item.name.toLowerCase());
    startingByRegiment.set(item.regimentId, item);
  }

  for (const item of manifest.replacementOfficers) {
    if (!item.officerId.trim() || !item.name.trim() || !item.displayName.trim() || !item.shortName.trim()) {
      return { ok: false, error: `Replacement officer for ${item.regimentId} is missing identity fields` };
    }
    if (!VALID_PORTRAIT_IDS.has(item.portraitId)) {
      return { ok: false, error: `Unknown portraitId ${item.portraitId} for ${item.officerId}` };
    }
    if (seenOfficerIds.has(item.officerId) || seenNames.has(item.name.toLowerCase())) {
      return { ok: false, error: `Duplicate or inherited officer identity ${item.officerId}` };
    }
    if (replacementByRegiment.has(item.regimentId)) {
      return { ok: false, error: `Duplicate replacement officer for ${item.regimentId}` };
    }
    const fallen = startingByRegiment.get(item.replacesRegimentId);
    if (!fallen) {
      return { ok: false, error: `Replacement ${item.regimentId} references unknown regiment ${item.replacesRegimentId}` };
    }
    if (item.portraitId === fallen.portraitId) {
      return { ok: false, error: `Replacement ${item.officerId} cannot inherit fallen portrait ${fallen.portraitId}` };
    }
    seenOfficerIds.add(item.officerId);
    seenNames.add(item.name.toLowerCase());
    replacementByRegiment.set(item.regimentId, item);
  }

  for (const reg of plan.regiments) {
    if (!startingByRegiment.has(reg.id)) {
      return { ok: false, error: `Missing starting officer for regiment ${reg.id}` };
    }
    if (reg.from !== null && !replacementByRegiment.has(`${reg.id}-replacement`)) {
      return { ok: false, error: `Missing replacement officer for regiment ${reg.id}` };
    }
  }

  return { ok: true };
}

export function resolveCompanyOfficer(
  regimentId: string,
  manifest: CampaignOfficerManifest = campaignOfficers,
): CompanyOfficer | null {
  const index = manifest === campaignOfficers ? DEFAULT_OFFICER_INDEX : buildOfficerIndex(manifest);
  return index.get(regimentId) ?? null;
}

export function resolveUnitOfficer(
  run: CampaignRun | null | undefined,
  unitId: string,
  manifest: CampaignOfficerManifest = campaignOfficers,
): CompanyOfficer | null {
  if (!run) return null;
  if (run.stage === "opening" || run.stage === "red_gorge" || run.stage === "muster" || run.stage === "deployment") {
    const regimentId = RED_GORGE_REGIMENT_BY_UNIT[unitId];
    return regimentId ? resolveCompanyOfficer(regimentId, manifest) : null;
  }
  const deployed = run.deployment?.companies.find((entry) => entry.unitId === unitId);
  return deployed ? resolveCompanyOfficer(deployed.regimentId, manifest) : null;
}

export function getCampaignOfficerRoster(
  run: CampaignRun,
  manifest: CampaignOfficerManifest = campaignOfficers,
): CampaignOfficerRosterSnapshot {
  const active: CampaignOfficerBinding[] = [];
  const fallen: CompanyOfficer[] = [];
  const fallenIds = new Set<string>();

  const recordFallen = (regimentId: string) => {
    const officer = resolveCompanyOfficer(regimentId, manifest);
    if (officer && !fallenIds.has(officer.officerId)) {
      fallenIds.add(officer.officerId);
      fallen.push(officer);
    }
  };

  if (run.stage === "opening" || run.stage === "red_gorge") {
    const aliveIds = new Set(run.redGorge.state.units.filter((u) => u.strength > 0).map((u) => u.id));
    for (const [unitId, regimentId] of Object.entries(RED_GORGE_REGIMENT_BY_UNIT)) {
      const officer = resolveCompanyOfficer(regimentId, manifest);
      if (!officer) continue;
      if (aliveIds.has(unitId)) {
        active.push(Object.freeze({ unitId, regimentId, status: "garrison", officer, fallenOfficer: null }));
      } else {
        recordFallen(regimentId);
      }
    }
  } else if (run.deployment) {
    const tfAlive = run.twinFords
      ? new Set(run.twinFords.state.units.filter((u) => u.strength > 0).map((u) => u.id))
      : null;
    for (const entry of run.deployment.companies) {
      const officer = resolveCompanyOfficer(entry.regimentId, manifest);
      if (!officer) continue;
      const fallenOfficer = entry.lostRegimentId ? resolveCompanyOfficer(entry.lostRegimentId, manifest) : null;
      if (entry.lostRegimentId) recordFallen(entry.lostRegimentId);
      if (tfAlive && !tfAlive.has(entry.unitId)) {
        recordFallen(entry.regimentId);
      } else {
        active.push(
          Object.freeze({
            unitId: entry.unitId,
            regimentId: entry.regimentId,
            status: entry.status,
            officer,
            fallenOfficer,
          }),
        );
      }
    }
  } else if (run.muster) {
    for (const entry of run.muster.roster) {
      const officer = resolveCompanyOfficer(entry.regimentId, manifest);
      if (!officer) continue;
      const fallenOfficer = entry.lostRegimentId ? resolveCompanyOfficer(entry.lostRegimentId, manifest) : null;
      if (entry.lostRegimentId) recordFallen(entry.lostRegimentId);
      active.push(
        Object.freeze({
          unitId: entry.unitId,
          regimentId: entry.regimentId,
          status: entry.status,
          officer,
          fallenOfficer,
        }),
      );
    }
  }

  return Object.freeze({
    officersVersion: manifest.officersVersion,
    active: Object.freeze(active),
    fallen: Object.freeze(fallen),
  });
}
