import { ashenCauseway, redGorge, stoneGate, twinFords } from "./scenario";
import { redGorgeResonance, twinFordsResonanceV2 } from "./resonance";
import { stoneGateResonance } from "./campaignResonanceChapter";
import type { GameState, Outcome, Scenario } from "./types";

export const CHALLENGE_CODE_PREFIX = "RWE1";

export type ChallengeMapCode = "RG" | "RGR" | "TF" | "TFR2" | "SG" | "SGR" | "AC";
export type ChallengeDifficultyCode = "S" | "V";

export interface TacticalChallenge {
  readonly version: 1;
  readonly code: string;
  readonly mapCode: ChallengeMapCode;
  readonly scenarioId: string;
  readonly variantId: string | null;
  readonly veteran: boolean;
  readonly seed: number;
  readonly dateKey: string | null;
  readonly title: string;
}

export interface ChallengeResultSummary {
  readonly code: string;
  readonly dateKey: string | null;
  readonly won: boolean;
  readonly reason: Outcome["reason"];
  readonly rounds: number;
  readonly survivingUnits: number;
  readonly totalStartingUnits: number;
  readonly survivingStrength: number;
  readonly completedAt: string;
}

const MAP_CATALOG: Readonly<
  Record<ChallengeMapCode, { readonly scenario: Scenario; readonly title: string }>
> = Object.freeze({
  RG: Object.freeze({ scenario: redGorge, title: "The Red Gorge Redoubt" }),
  RGR: Object.freeze({ scenario: redGorgeResonance, title: "The Red Gorge Redoubt · Resonance" }),
  TF: Object.freeze({ scenario: twinFords, title: "Twin Fords" }),
  TFR2: Object.freeze({ scenario: twinFordsResonanceV2, title: "Twin Fords · Resonance Codex v2" }),
  SG: Object.freeze({ scenario: stoneGate, title: "The Stone Gate" }),
  SGR: Object.freeze({ scenario: stoneGateResonance, title: "The Stone Gate · Resonance" }),
  AC: Object.freeze({ scenario: ashenCauseway, title: "The Ashen Causeway" }),
});

export const CHALLENGE_MAP_CODES: readonly ChallengeMapCode[] = Object.freeze([
  "RG",
  "RGR",
  "TF",
  "TFR2",
  "SG",
  "SGR",
  "AC",
]);

function fnv1a32(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function mix32(value: number): number {
  let x = value >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
}

function checksumHex(payload: string): string {
  const byte = fnv1a32(`rwe-challenge-crc:${payload}`) & 0xff;
  return byte.toString(16).toUpperCase().padStart(2, "0");
}

function isValidUint32(seed: number): boolean {
  return Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff;
}

export function formatLocalDateKey(year: number, month1To12: number, day: number): string {
  const y = String(year).padStart(4, "0");
  const m = String(month1To12).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isValidDateKey(dateKey: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export function mapCodeForScenario(scenario: Scenario): ChallengeMapCode | null {
  for (const code of CHALLENGE_MAP_CODES) {
    const entry = MAP_CATALOG[code].scenario;
    if (
      entry.scenarioId === scenario.scenarioId &&
      (entry.resonance?.variantId ?? null) === (scenario.resonance?.variantId ?? null)
    ) {
      return code;
    }
  }
  return null;
}

export function resolveChallengeScenario(challenge: Pick<TacticalChallenge, "mapCode">): Scenario {
  return MAP_CATALOG[challenge.mapCode].scenario;
}

export function encodeChallengeCode(input: {
  readonly mapCode: ChallengeMapCode;
  readonly veteran: boolean;
  readonly seed: number;
}): string {
  if (!(input.mapCode in MAP_CATALOG)) {
    throw new Error(`Unsupported challenge map code: ${String(input.mapCode)}`);
  }
  if (!isValidUint32(input.seed)) {
    throw new Error(`Challenge seed must be a 32-bit unsigned integer: ${String(input.seed)}`);
  }
  const diff: ChallengeDifficultyCode = input.veteran ? "V" : "S";
  const seedHex = (input.seed >>> 0).toString(16).toUpperCase().padStart(8, "0");
  const payload = `${CHALLENGE_CODE_PREFIX}-${input.mapCode}-${diff}-${seedHex}`;
  return `${payload}-${checksumHex(payload)}`;
}

export function challengeForMatch(
  scenario: Scenario,
  seed: number,
  veteran: boolean,
  dateKey: string | null = null,
): TacticalChallenge | null {
  const mapCode = mapCodeForScenario(scenario);
  if (!mapCode || !isValidUint32(seed)) return null;
  const code = encodeChallengeCode({ mapCode, veteran, seed });
  return Object.freeze({
    version: 1,
    code,
    mapCode,
    scenarioId: scenario.scenarioId,
    variantId: scenario.resonance?.variantId ?? null,
    veteran,
    seed: seed >>> 0,
    dateKey,
    title: MAP_CATALOG[mapCode].title,
  });
}

export function decodeChallengeCode(
  raw: string,
  dateKey: string | null = null,
): { readonly ok: true; readonly challenge: TacticalChallenge } | { readonly ok: false; readonly error: string } {
  const cleaned = raw.trim().toUpperCase();
  if (!cleaned) {
    return { ok: false, error: "Enter a challenge code (for example RWE1-RG-S-00000539-XX)." };
  }
  const parts = cleaned.split("-");
  if (parts.length !== 5) {
    return { ok: false, error: "Challenge code must have 5 hyphen-separated parts (RWE1-MAP-DIFF-SEED-CRC)." };
  }
  const [prefix, mapRaw, diffRaw, seedRaw, crcRaw] = parts;
  if (prefix !== CHALLENGE_CODE_PREFIX) {
    return { ok: false, error: `Unsupported challenge code version "${prefix}". Expected ${CHALLENGE_CODE_PREFIX}.` };
  }
  if (!mapRaw || !(mapRaw in MAP_CATALOG)) {
    return { ok: false, error: `Unknown battlefield code "${mapRaw ?? ""}".` };
  }
  if (diffRaw !== "S" && diffRaw !== "V") {
    return { ok: false, error: `Difficulty flag must be S (Standard) or V (Veteran), got "${diffRaw ?? ""}".` };
  }
  if (!seedRaw || !/^[0-9A-F]{1,8}$/.test(seedRaw)) {
    return { ok: false, error: "Challenge seed must be 1 to 8 hexadecimal characters." };
  }
  if (!crcRaw || !/^[0-9A-F]{2}$/.test(crcRaw)) {
    return { ok: false, error: "Challenge checksum must be 2 hexadecimal characters." };
  }

  const seed = parseInt(seedRaw, 16) >>> 0;
  const canonicalSeedHex = seed.toString(16).toUpperCase().padStart(8, "0");
  const canonicalPayload = `${prefix}-${mapRaw}-${diffRaw}-${canonicalSeedHex}`;
  const rawPayload = `${prefix}-${mapRaw}-${diffRaw}-${seedRaw}`;
  const expectedCrc = checksumHex(canonicalPayload);
  const rawCrc = checksumHex(rawPayload);
  if (crcRaw !== expectedCrc && crcRaw !== rawCrc) {
    return { ok: false, error: "Challenge code checksum failed. Double-check for a typo." };
  }

  const mapCode = mapRaw as ChallengeMapCode;
  const veteran = diffRaw === "V";
  const scenario = MAP_CATALOG[mapCode].scenario;
  const canonicalCode = `${canonicalPayload}-${expectedCrc}`;

  return {
    ok: true,
    challenge: Object.freeze({
      version: 1,
      code: canonicalCode,
      mapCode,
      scenarioId: scenario.scenarioId,
      variantId: scenario.resonance?.variantId ?? null,
      veteran,
      seed,
      dateKey,
      title: MAP_CATALOG[mapCode].title,
    }),
  };
}

export function dailyChallengeForDate(
  dateKey: string,
): { readonly ok: true; readonly challenge: TacticalChallenge } | { readonly ok: false; readonly error: string } {
  if (!isValidDateKey(dateKey)) {
    return { ok: false, error: `Invalid calendar date "${dateKey}". Expected YYYY-MM-DD.` };
  }
  const h1 = mix32(fnv1a32(`regimental-warfare-daily-v1:seed:${dateKey}`));
  const h2 = mix32(fnv1a32(`regimental-warfare-daily-v1:mode:${dateKey}`));
  const seed = h1 === 0 ? 1 : h1;
  const mapCode = CHALLENGE_MAP_CODES[h2 % CHALLENGE_MAP_CODES.length]!;
  // ~40% Veteran, ~60% Standard across the calendar
  const veteran = ((h2 >>> 8) % 5) < 2;
  const scenario = MAP_CATALOG[mapCode].scenario;
  const code = encodeChallengeCode({ mapCode, veteran, seed });

  return {
    ok: true,
    challenge: Object.freeze({
      version: 1,
      code,
      mapCode,
      scenarioId: scenario.scenarioId,
      variantId: scenario.resonance?.variantId ?? null,
      veteran,
      seed,
      dateKey,
      title: MAP_CATALOG[mapCode].title,
    }),
  };
}

export function summarizeChallengeOutcome(
  scenario: Scenario,
  state: GameState,
  challenge: TacticalChallenge,
  completedAt: string,
): ChallengeResultSummary | null {
  if (!state.outcome) return null;
  const playerSide = scenario.soloSide;
  const startingUnits = scenario.startingUnits.filter((unit) => unit.side === playerSide);
  const survivors = state.units.filter((unit) => unit.side === playerSide);
  const survivingStrength = survivors.reduce((sum, unit) => sum + unit.strength, 0);
  return Object.freeze({
    code: challenge.code,
    dateKey: challenge.dateKey,
    won: state.outcome.winner === playerSide,
    reason: state.outcome.reason,
    rounds: state.round,
    survivingUnits: survivors.length,
    totalStartingUnits: startingUnits.length,
    survivingStrength,
    completedAt,
  });
}

export function isBetterChallengeResult(
  candidate: ChallengeResultSummary,
  existing: ChallengeResultSummary | null | undefined,
): boolean {
  if (!existing) return true;
  if (candidate.won !== existing.won) return candidate.won;
  if (candidate.won) {
    if (candidate.rounds !== existing.rounds) return candidate.rounds < existing.rounds;
    if (candidate.survivingUnits !== existing.survivingUnits) return candidate.survivingUnits > existing.survivingUnits;
    return candidate.survivingStrength > existing.survivingStrength;
  }
  if (candidate.rounds !== existing.rounds) return candidate.rounds > existing.rounds;
  if (candidate.survivingUnits !== existing.survivingUnits) return candidate.survivingUnits > existing.survivingUnits;
  return candidate.survivingStrength > existing.survivingStrength;
}
