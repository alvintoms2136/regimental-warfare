export const PUZZLES_STORAGE_KEY = "regimental-warfare/puzzles.v1";

export interface PuzzleCompletionRecord {
  readonly puzzleId: string;
  readonly solvedAt: string;
  readonly bestOrders: number;
}

function defaultStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is PuzzleCompletionRecord {
  if (!value || typeof value !== "object") return false;
  const rec = value as Record<string, unknown>;
  return (
    typeof rec.puzzleId === "string" &&
    rec.puzzleId.trim().length > 0 &&
    typeof rec.solvedAt === "string" &&
    rec.solvedAt.trim().length > 0 &&
    typeof rec.bestOrders === "number" &&
    Number.isInteger(rec.bestOrders) &&
    rec.bestOrders >= 1
  );
}

export function loadPuzzleCompletions(
  storage: Storage | null = defaultStorage(),
): Record<string, PuzzleCompletionRecord> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(PUZZLES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const clean: Record<string, PuzzleCompletionRecord> = {};
    for (const [key, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (isRecord(entry) && entry.puzzleId === key) {
        clean[key] = entry;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

/**
 * Lazily persists a tactical puzzle solve record. NEVER called on mount so
 * localStorage remains untouched until the player actually solves a drill.
 */
export function recordPuzzleSolve(
  puzzleId: string,
  orders: number,
  solvedAt: string,
  storage: Storage | null = defaultStorage(),
): { readonly updated: boolean; readonly record: PuzzleCompletionRecord; readonly persisted: boolean } {
  const all = loadPuzzleCompletions(storage);
  const existing = all[puzzleId];
  const safeOrders = Math.max(1, Math.floor(orders));
  const candidate: PuzzleCompletionRecord = {
    puzzleId,
    solvedAt,
    bestOrders: existing ? Math.min(existing.bestOrders, safeOrders) : safeOrders,
  };
  const updated = !existing || safeOrders < existing.bestOrders;
  if (existing && !updated) {
    return { updated: false, record: existing, persisted: true };
  }
  const next = { ...all, [puzzleId]: candidate };
  if (!storage) {
    return { updated: true, record: candidate, persisted: false };
  }
  try {
    storage.setItem(PUZZLES_STORAGE_KEY, JSON.stringify(next));
    return { updated: true, record: candidate, persisted: true };
  } catch {
    return { updated: true, record: candidate, persisted: false };
  }
}
