import { isBetterChallengeResult } from "../engine/challenge";
import type { ChallengeResultSummary } from "../engine/challenge";
import type { Outcome } from "../engine/types";

export const CHALLENGE_BESTS_STORAGE_KEY = "regimental-warfare/challenge-bests.v1";

const VALID_REASONS: ReadonlySet<Outcome["reason"]> = new Set([
  "tower_captured",
  "commander_broken",
  "defenders_routed",
  "attackers_routed",
  "hold_signal",
]);

function isChallengeResultSummary(value: unknown): value is ChallengeResultSummary {
  if (!value || typeof value !== "object") return false;
  const rec = value as Record<string, unknown>;
  return (
    typeof rec.code === "string" &&
    rec.code.startsWith("RWE1-") &&
    (rec.dateKey === null || typeof rec.dateKey === "string") &&
    typeof rec.won === "boolean" &&
    typeof rec.reason === "string" &&
    VALID_REASONS.has(rec.reason as Outcome["reason"]) &&
    typeof rec.rounds === "number" &&
    Number.isInteger(rec.rounds) &&
    rec.rounds >= 1 &&
    typeof rec.survivingUnits === "number" &&
    Number.isInteger(rec.survivingUnits) &&
    rec.survivingUnits >= 0 &&
    typeof rec.totalStartingUnits === "number" &&
    Number.isInteger(rec.totalStartingUnits) &&
    rec.totalStartingUnits >= 1 &&
    typeof rec.survivingStrength === "number" &&
    Number.isInteger(rec.survivingStrength) &&
    rec.survivingStrength >= 0 &&
    typeof rec.completedAt === "string"
  );
}

function defaultStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadChallengeBests(storage: Storage | null = defaultStorage()): Record<string, ChallengeResultSummary> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(CHALLENGE_BESTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const clean: Record<string, ChallengeResultSummary> = {};
    for (const [key, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (isChallengeResultSummary(entry) && entry.code === key) {
        clean[key] = entry;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function getChallengeBest(
  code: string,
  storage: Storage | null = defaultStorage(),
): ChallengeResultSummary | null {
  return loadChallengeBests(storage)[code] ?? null;
}

export function recordChallengeCompletion(
  summary: ChallengeResultSummary,
  storage: Storage | null = defaultStorage(),
): { readonly updated: boolean; readonly best: ChallengeResultSummary; readonly persisted: boolean } {
  const all = loadChallengeBests(storage);
  const existing = all[summary.code] ?? null;
  if (!isBetterChallengeResult(summary, existing)) {
    return { updated: false, best: existing!, persisted: true };
  }
  const next = { ...all, [summary.code]: summary };
  if (!storage) {
    return { updated: true, best: summary, persisted: false };
  }
  try {
    storage.setItem(CHALLENGE_BESTS_STORAGE_KEY, JSON.stringify(next));
    return { updated: true, best: summary, persisted: true };
  } catch {
    return { updated: true, best: summary, persisted: false };
  }
}

export function formatChallengeBest(best: ChallengeResultSummary): string {
  const verdict = best.won ? "Victory" : "Defeat";
  return `${verdict} · Round ${best.rounds} · ${best.survivingUnits}/${best.totalStartingUnits} survivors (${best.survivingStrength} Str)`;
}
