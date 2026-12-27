import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CHALLENGE_MAP_CODES,
  challengeForMatch,
  dailyChallengeForDate,
  decodeChallengeCode,
  encodeChallengeCode,
  formatLocalDateKey,
  isBetterChallengeResult,
  isValidDateKey,
  resolveChallengeScenario,
  summarizeChallengeOutcome,
} from "../../src/engine/challenge";
import type { ChallengeResultSummary } from "../../src/engine/challenge";
import { applyCommand } from "../../src/engine/game";
import { createGameState, redGorge, stoneGate, twinFords } from "../../src/engine/scenario";
import { redGorgeResonance } from "../../src/engine/resonance";
import { stoneGateResonance } from "../../src/engine/campaignResonanceChapter";

describe("CARD-45 Daily Tactical Challenge & Shareable Challenge Codes", () => {
  it("stays strictly pure under src/engine/ with zero React, DOM, UI, or AI imports", () => {
    const source = readFileSync(resolve(process.cwd(), "src/engine/challenge.ts"), "utf8");
    expect(source).not.toMatch(/from\s+["']react|from\s+["']\.\.\/ui|from\s+["']\.\.\/ai|localStorage|document\.|window\./);
  });

  it("deterministically generates identical daily challenges for the same calendar date and diversifies across dates", () => {
    const dayA1 = dailyChallengeForDate("2026-12-25");
    const dayA2 = dailyChallengeForDate("2026-12-25");
    expect(dayA1.ok).toBe(true);
    expect(dayA2.ok).toBe(true);
    if (!dayA1.ok || !dayA2.ok) return;
    expect(dayA1.challenge).toEqual(dayA2.challenge);
    expect(dayA1.challenge.code.startsWith("RWE1-")).toBe(true);

    // Round-trip the generated daily code
    const decoded = decodeChallengeCode(dayA1.challenge.code, "2026-12-25");
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.challenge).toEqual(dayA1.challenge);
    }

    // 45 consecutive calendar days hit multiple battlefields and both difficulties
    const maps = new Set<string>();
    const difficulties = new Set<boolean>();
    for (let day = 1; day <= 31; day++) {
      const res = dailyChallengeForDate(formatLocalDateKey(2026, 12, day));
      expect(res.ok).toBe(true);
      if (res.ok) {
        maps.add(res.challenge.mapCode);
        difficulties.add(res.challenge.veteran);
      }
    }
    expect(maps.size).toBeGreaterThanOrEqual(4);
    expect(difficulties.size).toBe(2);

    // Reject impossible calendar dates cleanly
    expect(isValidDateKey("2026-02-29")).toBe(false);
    expect(isValidDateKey("2024-02-29")).toBe(true);
    expect(dailyChallengeForDate("2026-02-31").ok).toBe(false);
    expect(dailyChallengeForDate("2026-13-01").ok).toBe(false);
    expect(dailyChallengeForDate("not-a-date").ok).toBe(false);
  });

  it("round-trips every mapCode, difficulty, and edge seed and rejects malformed or checksum-tampered codes", () => {
    const edgeSeeds = [0, 1, 1337, 0xdeadbeef, 0xffffffff];
    for (const mapCode of CHALLENGE_MAP_CODES) {
      for (const veteran of [false, true]) {
        for (const seed of edgeSeeds) {
          const code = encodeChallengeCode({ mapCode, veteran, seed });
          const decoded = decodeChallengeCode(`  ${code.toLowerCase()}  `);
          expect(decoded.ok).toBe(true);
          if (!decoded.ok) continue;
          expect(decoded.challenge.code).toBe(code);
          expect(decoded.challenge.mapCode).toBe(mapCode);
          expect(decoded.challenge.veteran).toBe(veteran);
          expect(decoded.challenge.seed).toBe(seed);
          const resolved = resolveChallengeScenario(decoded.challenge);
          expect(resolved.scenarioId).toBe(decoded.challenge.scenarioId);
        }
      }
    }

    // Verify challengeForMatch maps all 5 supported scenarios
    for (const scenario of [redGorge, redGorgeResonance, twinFords, stoneGate, stoneGateResonance]) {
      const ch = challengeForMatch(scenario, 1337, true);
      expect(ch).not.toBeNull();
      expect(resolveChallengeScenario(ch!)).toBe(scenario);
    }

    // Strict invalid rejections
    const valid = encodeChallengeCode({ mapCode: "RG", veteran: false, seed: 1337 });
    const tamperedCrc = valid.slice(0, -1) + (valid.endsWith("0") ? "1" : "0");
    for (const bad of [
      "",
      "   ",
      "RWE2-RG-S-00000539-00",
      "RWE1-NOPE-S-00000539-00",
      "RWE1-RG-X-00000539-00",
      "RWE1-RG-S-ZZZZZZZZ-00",
      "RWE1-RG-S-00000539",
      tamperedCrc,
    ]) {
      const res = decodeChallengeCode(bad);
      expect(res.ok).toBe(false);
    }
  });

  it("ranks personal bests cleanly (win > loss, faster win > slower, more survivors > fewer) and summarizes match outcomes", () => {
    const base: ChallengeResultSummary = {
      code: "RWE1-RG-S-00000539-00",
      dateKey: "2026-12-25",
      won: true,
      reason: "commander_broken",
      rounds: 4,
      survivingUnits: 2,
      totalStartingUnits: 3,
      survivingStrength: 15,
      completedAt: "2026-12-25",
    };

    expect(isBetterChallengeResult(base, null)).toBe(true);
    expect(isBetterChallengeResult({ ...base, won: false, rounds: 5 }, base)).toBe(false);
    expect(isBetterChallengeResult(base, { ...base, won: false, rounds: 5 })).toBe(true);
    expect(isBetterChallengeResult({ ...base, rounds: 3, survivingUnits: 1 }, base)).toBe(true);
    expect(isBetterChallengeResult({ ...base, rounds: 4, survivingUnits: 3 }, base)).toBe(true);
    expect(isBetterChallengeResult({ ...base, rounds: 4, survivingUnits: 2, survivingStrength: 18 }, base)).toBe(true);
    expect(isBetterChallengeResult({ ...base, rounds: 4, survivingUnits: 2, survivingStrength: 15 }, base)).toBe(false);

    // Summarize a finished Red Gorge match (hold_signal = Defender solo win)
    let state = createGameState(redGorge, 1337);
    while (!state.outcome) {
      const next = applyCommand(redGorge, state, { type: "end_turn" });
      if (!next.ok) throw new Error(next.error);
      state = next.state;
    }
    const ch = challengeForMatch(redGorge, 1337, false, "2026-12-25")!;
    const summary = summarizeChallengeOutcome(redGorge, state, ch, "2026-12-25");
    expect(summary).not.toBeNull();
    expect(summary!.won).toBe(true);
    expect(summary!.reason).toBe("hold_signal");
    expect(summary!.survivingUnits).toBe(3);
    expect(summary!.survivingStrength).toBe(30);
  });
});
