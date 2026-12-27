import campaignFixture from "../../fixtures/campaign.v1.json" with { type: "json" };
import honoursFixture from "../../fixtures/campaign-honours.v1.json" with { type: "json" };
import type { CampaignMusterPlan } from "./campaign";
import { deriveCampaignServiceHistory, selectHighlightDeeds } from "./campaignHistory";
import type { CampaignBattleKey, CampaignServiceHistory, ExpeditionHistoryInput } from "./campaignHistory";
import type { CampaignRun } from "./campaignLog";
import { campaignOfficers, resolveCompanyOfficer } from "./campaignOfficers";
import type { CampaignOfficerManifest, CompanyOfficer } from "./campaignOfficers";

export interface CampaignHonoursSpec {
  readonly schemaVersion: string;
  readonly honoursVersion: string;
  readonly campaignId: string;
  readonly provisional: boolean;
  readonly distinction: {
    readonly id: string;
    readonly title: string;
    readonly shortLabel: string;
    readonly cosmeticOnly: boolean;
    readonly combatBonus: boolean;
    readonly conditionText: string;
    readonly minDamageDealt: number;
    readonly minEnemiesRouted: number;
    readonly requireBattle: CampaignBattleKey;
    readonly requireSurvived: boolean;
    readonly allowReplacements: boolean;
  };
  readonly chapter3Distinction?: {
    readonly id: string;
    readonly title: string;
    readonly shortLabel: string;
    readonly cosmeticOnly: boolean;
    readonly combatBonus: boolean;
    readonly conditionText: string;
    readonly requireBattle: CampaignBattleKey;
    readonly requireSurvived: boolean;
    readonly allowReplacements: boolean;
  };
  readonly chapter4Distinction?: {
    readonly id: string;
    readonly title: string;
    readonly shortLabel: string;
    readonly cosmeticOnly: boolean;
    readonly combatBonus: boolean;
    readonly conditionText: string;
    readonly requireBattle: CampaignBattleKey;
    readonly requireSurvived: boolean;
    readonly allowReplacements: boolean;
  };
}

export interface FallenCompanyRecord {
  readonly id: string;
  readonly regimentId: string;
  readonly officer: CompanyOfficer | null;
  readonly battle: CampaignBattleKey;
  readonly round: number;
  readonly eventIndex: number;
  readonly felledByUnitId: string | null;
  readonly felledByName: string | null;
  readonly damageDealt: number;
  readonly enemiesRouted: number;
  readonly capturePointsApplied: number;
  readonly standoutDeed: string | null;
  readonly replacedByRegimentId: string | null;
  readonly replacedByOfficer: CompanyOfficer | null;
}

export interface BattleHonourAward {
  readonly honourId: string;
  readonly title: string;
  readonly shortLabel: string;
  readonly regimentId: string;
  readonly officer: CompanyOfficer | null;
  readonly cosmeticOnly: true;
  readonly combatBonus: false;
  readonly conditionText: string;
  readonly earnedReason: string;
  readonly anchorEventIndex: number;
}

export interface CampaignMemorialSnapshot {
  readonly honoursVersion: string;
  readonly distinction: {
    readonly id: string;
    readonly title: string;
    readonly shortLabel: string;
    readonly cosmeticOnly: true;
    readonly combatBonus: false;
    readonly conditionText: string;
  };
  readonly chapter3Distinction?: {
    readonly id: string;
    readonly title: string;
    readonly shortLabel: string;
    readonly cosmeticOnly: true;
    readonly combatBonus: false;
    readonly conditionText: string;
  };
  readonly chapter4Distinction?: {
    readonly id: string;
    readonly title: string;
    readonly shortLabel: string;
    readonly cosmeticOnly: true;
    readonly combatBonus: false;
    readonly conditionText: string;
  };
  readonly fallen: readonly FallenCompanyRecord[];
  readonly awards: readonly BattleHonourAward[];
  readonly awardsByRegiment: Readonly<Record<string, BattleHonourAward>>;
  readonly allAwardsByRegiment: Readonly<Record<string, readonly BattleHonourAward[]>>;
}

export const campaignHonours: CampaignHonoursSpec = Object.freeze({
  ...honoursFixture,
  distinction: Object.freeze({
    ...honoursFixture.distinction,
    requireBattle: honoursFixture.distinction.requireBattle as CampaignBattleKey,
  }),
  chapter3Distinction: Object.freeze({
    ...honoursFixture.chapter3Distinction,
    requireBattle: honoursFixture.chapter3Distinction.requireBattle as CampaignBattleKey,
  }),
  chapter4Distinction: Object.freeze({
    ...honoursFixture.chapter4Distinction,
    requireBattle: honoursFixture.chapter4Distinction.requireBattle as CampaignBattleKey,
  }),
});

export function validateHonoursSpec(
  spec: CampaignHonoursSpec = campaignHonours,
  plan: CampaignMusterPlan = campaignFixture,
): { readonly ok: true } | { readonly ok: false; readonly error: string } {
  if (spec.schemaVersion !== "1.0.0" || spec.honoursVersion !== "1.0.0") {
    return { ok: false, error: "Unsupported honours specification version" };
  }
  if (spec.campaignId !== plan.campaignId) {
    return { ok: false, error: "Honours specification campaignId does not match campaign plan" };
  }
  const d = spec.distinction;
  if (!d.id.trim() || !d.title.trim() || !d.conditionText.trim()) {
    return { ok: false, error: "Distinction must define id, title, and visible condition text" };
  }
  if (!d.cosmeticOnly || d.combatBonus) {
    return { ok: false, error: "Combat bonuses are deferred; battle honours must remain cosmetic-only" };
  }
  if (d.allowReplacements) {
    return { ok: false, error: "Replacements may never inherit battle honours" };
  }
  if (!Number.isSafeInteger(d.minDamageDealt) || d.minDamageDealt < 1 ||
      !Number.isSafeInteger(d.minEnemiesRouted) || d.minEnemiesRouted < 1) {
    return { ok: false, error: "Distinction thresholds must be positive integers" };
  }
  const c3 = spec.chapter3Distinction;
  if (c3) {
    if (!c3.id.trim() || !c3.title.trim() || !c3.conditionText.trim()) {
      return { ok: false, error: "Chapter 3 distinction must define id, title, and visible condition text" };
    }
    if (!c3.cosmeticOnly || c3.combatBonus) {
      return { ok: false, error: "Chapter 3 battle honours must remain cosmetic-only" };
    }
  }
  const c4 = spec.chapter4Distinction;
  if (c4) {
    if (!c4.id.trim() || !c4.title.trim() || !c4.conditionText.trim()) {
      return { ok: false, error: "Chapter 4 distinction must define id, title, and visible condition text" };
    }
    if (!c4.cosmeticOnly || c4.combatBonus) {
      return { ok: false, error: "Chapter 4 battle honours must remain cosmetic-only" };
    }
    if (c4.allowReplacements) {
      return { ok: false, error: "Replacements may never inherit Watch Citadel battle honours" };
    }
  }
  return { ok: true };
}

export function deriveCampaignMemorialAndHonours(
  run: CampaignRun,
  history?: CampaignServiceHistory,
  spec: CampaignHonoursSpec = campaignHonours,
  manifest: CampaignOfficerManifest = campaignOfficers,
  expedition?: ExpeditionHistoryInput | null,
): CampaignMemorialSnapshot {
  const service = history ?? deriveCampaignServiceHistory(run, manifest, expedition);
  const d = spec.distinction;
  const c3 = spec.chapter3Distinction;
  const c4 = spec.chapter4Distinction;

  const fallen: FallenCompanyRecord[] = [];
  const awards: BattleHonourAward[] = [];
  const awardsByRegiment: Record<string, BattleHonourAward> = {};
  const allAwardsMutable: Record<string, BattleHonourAward[]> = {};
  const pushAward = (award: BattleHonourAward) => {
    awards.push(award);
    if (!awardsByRegiment[award.regimentId]) awardsByRegiment[award.regimentId] = award;
    (allAwardsMutable[award.regimentId] ??= []).push(award);
  };

  for (const record of service.orderedRecords) {
    // 1. Collect fallen companies from accepted battle events across all chapters
    for (const battle of record.battles) {
      if (battle.fellEventIndex === null || battle.fellRound === null) continue;
      const replacementEntry =
        battle.battle === "red_gorge"
          ? run.muster?.roster.find((entry) => entry.lostRegimentId === record.regimentId) ?? null
          : battle.battle === "twin_fords" && expedition
            ? expedition.baseMuster.find((entry) => entry.lostRegimentId === record.regimentId) ?? null
            : (battle.battle === "stone_gate" || battle.battle === "stone_gate_wave2") && expedition?.chapter4Muster
              ? expedition.chapter4Muster.find((entry) => entry.lostRegimentId === record.regimentId) ?? null
              : null;
      const replacedByRegimentId = replacementEntry?.regimentId ?? null;
      const replacedByOfficer = replacedByRegimentId ? resolveCompanyOfficer(replacedByRegimentId, manifest) : null;
      const notableDeeds = selectHighlightDeeds(record, 4).filter(
        (deed) => deed.kind === "enemy_routed" || deed.kind === "objective_capture" || deed.kind === "strike_dealt",
      );
      const standoutDeed = notableDeeds.at(-1)?.summary ?? null;
      fallen.push(
        Object.freeze({
          id: `${battle.battle}:${battle.fellEventIndex}:${record.regimentId}`,
          regimentId: record.regimentId,
          officer: record.officer,
          battle: battle.battle,
          round: battle.fellRound,
          eventIndex: battle.fellEventIndex,
          felledByUnitId: battle.felledByUnitId,
          felledByName: battle.felledByName,
          damageDealt: record.totals.damageDealt,
          enemiesRouted: record.totals.enemiesRouted,
          capturePointsApplied: record.totals.capturePointsApplied,
          standoutDeed,
          replacedByRegimentId,
          replacedByOfficer,
        }),
      );
    }

    // 2. Award cosmetic Red Gorge Honours strictly to qualifying non-replacement survivors
    if (!record.isReplacement) {
      const reqBattle = record.battles.find((b) => b.battle === d.requireBattle);
      if (reqBattle && reqBattle.completed && reqBattle.matchEndedEventIndex !== null && (!d.requireSurvived || reqBattle.survived)) {
        const metDamage = reqBattle.damageDealt >= d.minDamageDealt;
        const metRout = reqBattle.enemiesRouted >= d.minEnemiesRouted;
        if (metDamage || metRout) {
          const reasons: string[] = [];
          if (reqBattle.damageDealt > 0) reasons.push(`${reqBattle.damageDealt} Strength damage dealt`);
          if (reqBattle.enemiesRouted > 0) {
            reasons.push(`${reqBattle.enemiesRouted} enemy ${reqBattle.enemiesRouted === 1 ? "regiment" : "regiments"} routed`);
          }
          pushAward(
            Object.freeze({
              honourId: d.id,
              title: d.title,
              shortLabel: d.shortLabel,
              regimentId: record.regimentId,
              officer: record.officer,
              cosmeticOnly: true,
              combatBonus: false,
              conditionText: d.conditionText,
              earnedReason: `Survived Red Gorge with ${reasons.join(" and ")}.`,
              anchorEventIndex: reqBattle.matchEndedEventIndex,
            }),
          );
        }
      }
    }

    // 3. Award cosmetic Gate Keep Honours to companies that fought & survived Wave 2 hold victory
    if (c3 && (c3.allowReplacements || !record.isReplacement)) {
      const waveBattle = record.battles.find((b) => b.battle === c3.requireBattle);
      const blueHeldWave2 = Boolean(waveBattle?.completed && waveBattle.outcome?.winner === "defender");
      if (waveBattle && blueHeldWave2 && waveBattle.matchEndedEventIndex !== null && (!c3.requireSurvived || waveBattle.survived)) {
        pushAward(
          Object.freeze({
            honourId: c3.id,
            title: c3.title,
            shortLabel: c3.shortLabel,
            regimentId: record.regimentId,
            officer: record.officer,
            cosmeticOnly: true,
            combatBonus: false,
            conditionText: c3.conditionText,
            earnedReason: `Held the Gate Keep through the Stone Gate counter-wave (${waveBattle.endStrength} Strength remaining).`,
            anchorEventIndex: waveBattle.matchEndedEventIndex,
          }),
        );
      }
    }

    // 4. Award cosmetic Watch Citadel Honours strictly to non-replacement survivors of a victorious Ashen Causeway assault
    if (c4 && (c4.allowReplacements || !record.isReplacement)) {
      const acBattle = record.battles.find((b) => b.battle === c4.requireBattle);
      const blueTookCitadel = Boolean(acBattle?.completed && acBattle.outcome?.winner === "attacker");
      if (acBattle && blueTookCitadel && acBattle.matchEndedEventIndex !== null && (!c4.requireSurvived || acBattle.survived)) {
        pushAward(
          Object.freeze({
            honourId: c4.id,
            title: c4.title,
            shortLabel: c4.shortLabel,
            regimentId: record.regimentId,
            officer: record.officer,
            cosmeticOnly: true,
            combatBonus: false,
            conditionText: c4.conditionText,
            earnedReason: `Stormed The Ashen Causeway and took the Watch Citadel (${acBattle.endStrength} Strength remaining).`,
            anchorEventIndex: acBattle.matchEndedEventIndex,
          }),
        );
      }
    }
  }

  const allAwardsByRegiment: Record<string, readonly BattleHonourAward[]> = {};
  for (const [regId, list] of Object.entries(allAwardsMutable)) {
    allAwardsByRegiment[regId] = Object.freeze(list);
  }

  return Object.freeze({
    honoursVersion: spec.honoursVersion,
    distinction: Object.freeze({
      id: d.id,
      title: d.title,
      shortLabel: d.shortLabel,
      cosmeticOnly: true as const,
      combatBonus: false as const,
      conditionText: d.conditionText,
    }),
    ...(c3
      ? {
          chapter3Distinction: Object.freeze({
            id: c3.id,
            title: c3.title,
            shortLabel: c3.shortLabel,
            cosmeticOnly: true as const,
            combatBonus: false as const,
            conditionText: c3.conditionText,
          }),
        }
      : {}),
    ...(c4
      ? {
          chapter4Distinction: Object.freeze({
            id: c4.id,
            title: c4.title,
            shortLabel: c4.shortLabel,
            cosmeticOnly: true as const,
            combatBonus: false as const,
            conditionText: c4.conditionText,
          }),
        }
      : {}),
    fallen: Object.freeze(fallen),
    awards: Object.freeze(awards),
    awardsByRegiment: Object.freeze(awardsByRegiment),
    allAwardsByRegiment: Object.freeze(allAwardsByRegiment),
  });
}

export function honouredActiveUnitIds(
  run: CampaignRun | null | undefined,
  snapshot?: CampaignMemorialSnapshot,
  roster: readonly { unitId: string; regimentId: string }[] | undefined = run?.deployment?.companies,
  expedition?: ExpeditionHistoryInput | null,
): ReadonlySet<string> {
  if (!run || !run.deployment || (run.stage !== "twin_fords" && run.stage !== "complete")) {
    return new Set();
  }
  const memorial = snapshot ?? deriveCampaignMemorialAndHonours(run, undefined, campaignHonours, campaignOfficers, expedition);
  const unitIds = new Set<string>();
  for (const company of roster ?? []) {
    if (memorial.awardsByRegiment[company.regimentId]) {
      unitIds.add(company.unitId);
    }
  }
  return unitIds;
}
