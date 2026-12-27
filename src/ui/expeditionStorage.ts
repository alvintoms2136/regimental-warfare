import { exportExpeditionSave, importExpeditionSave } from "../engine/campaignRoutes";
import type { ExpeditionChapter3Run, ExpeditionSaveFile } from "../engine/campaignRoutes";
import type { StorageLike } from "./campaignStorage";

export const EXPEDITION_STORAGE_KEY = "regimental-warfare/expedition-stone-gate.v1/save";

export interface ExpeditionExportPayload {
  readonly filename: string;
  readonly mimeType: "application/json";
  readonly json: string;
}

export type ExpeditionSaveOutcome =
  | { readonly ok: true; readonly payload: ExpeditionExportPayload }
  | { readonly ok: false; readonly error: string; readonly fallbackExport?: ExpeditionExportPayload };

export type ExpeditionLoadOutcome =
  | { readonly ok: true; readonly expedition: ExpeditionChapter3Run; readonly save: ExpeditionSaveFile }
  | { readonly ok: false; readonly reason: "empty" | "invalid" | "storage_error"; readonly error: string };

export type ExpeditionImportOutcome =
  | {
      readonly ok: true;
      readonly expedition: ExpeditionChapter3Run;
      readonly save: ExpeditionSaveFile;
      readonly persisted: boolean;
      readonly storageError?: string;
      readonly fallbackExport?: ExpeditionExportPayload;
    }
  | { readonly ok: false; readonly error: string };

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function createExpeditionExportPayload(expedition: ExpeditionChapter3Run): ExpeditionExportPayload {
  const prefix = expedition.ashenCauseway ? "ashen-causeway" : "stone-gate";
  return {
    filename: `${prefix}-seed-${expedition.seed}-expedition.json`,
    mimeType: "application/json",
    json: exportExpeditionSave(expedition),
  };
}

export function saveExpeditionCheckpoint(
  expedition: ExpeditionChapter3Run,
  storage?: StorageLike | null,
): ExpeditionSaveOutcome {
  const payload = createExpeditionExportPayload(expedition);
  const verified = importExpeditionSave(payload.json);
  if (!verified.ok) {
    return { ok: false, error: `Could not validate Chapter 3 checkpoint: ${verified.error}` };
  }
  const target = resolveStorage(storage);
  if (!target) {
    return {
      ok: false,
      error: "Browser storage is unavailable. Export the Chapter 3 JSON file to keep your progress.",
      fallbackExport: payload,
    };
  }
  try {
    target.setItem(EXPEDITION_STORAGE_KEY, payload.json);
    return { ok: true, payload };
  } catch {
    return {
      ok: false,
      error: "Browser storage could not save Chapter 3. Export the Chapter 3 JSON file to keep your progress.",
      fallbackExport: payload,
    };
  }
}

export function loadExpeditionCheckpoint(storage?: StorageLike | null): ExpeditionLoadOutcome {
  const target = resolveStorage(storage);
  if (!target) {
    return { ok: false, reason: "storage_error", error: "Browser storage is unavailable." };
  }
  let raw: string | null;
  try {
    raw = target.getItem(EXPEDITION_STORAGE_KEY);
  } catch {
    return { ok: false, reason: "storage_error", error: "This browser could not read the Chapter 3 save." };
  }
  if (raw === null) {
    return { ok: false, reason: "empty", error: "No saved Chapter 3 expedition in this browser." };
  }
  const restored = importExpeditionSave(raw);
  if (!restored.ok) {
    return { ok: false, reason: "invalid", error: restored.error };
  }
  return { ok: true, expedition: restored.expedition, save: restored.save };
}

export function importExpeditionIntoStorage(
  json: string,
  storage?: StorageLike | null,
): ExpeditionImportOutcome {
  const restored = importExpeditionSave(json);
  if (!restored.ok) return restored;
  const saved = saveExpeditionCheckpoint(restored.expedition, storage);
  if (!saved.ok) {
    return {
      ok: true,
      expedition: restored.expedition,
      save: restored.save,
      persisted: false,
      storageError: saved.error,
      fallbackExport: saved.fallbackExport,
    };
  }
  return {
    ok: true,
    expedition: restored.expedition,
    save: restored.save,
    persisted: true,
  };
}

export function clearExpeditionCheckpoint(storage?: StorageLike | null): boolean {
  const target = resolveStorage(storage);
  if (!target) return false;
  try {
    target.removeItem(EXPEDITION_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
