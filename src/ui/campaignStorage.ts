import { exportCampaignSave, importCampaignSave } from "../engine/campaignLog";
import type { CampaignRun, CampaignSaveFile } from "../engine/campaignLog";

export const CAMPAIGN_STORAGE_KEY = "regimental-warfare/campaign-gorge-to-fords.v1/save";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface CampaignExportPayload {
  readonly filename: string;
  readonly mimeType: "application/json";
  readonly json: string;
}

export type CampaignSaveOutcome =
  | { readonly ok: true; readonly payload: CampaignExportPayload }
  | { readonly ok: false; readonly error: string; readonly fallbackExport?: CampaignExportPayload };

export type CampaignLoadOutcome =
  | { readonly ok: true; readonly run: CampaignRun; readonly save: CampaignSaveFile }
  | { readonly ok: false; readonly reason: "empty" | "invalid" | "storage_error"; readonly error: string };

export type CampaignImportOutcome =
  | {
      readonly ok: true;
      readonly run: CampaignRun;
      readonly save: CampaignSaveFile;
      readonly persisted: boolean;
      readonly storageError?: string;
      readonly fallbackExport?: CampaignExportPayload;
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

export function createCampaignExportPayload(run: CampaignRun): CampaignExportPayload {
  return {
    filename: `${run.campaignId}-seed-${run.seed}-campaign.json`,
    mimeType: "application/json",
    json: exportCampaignSave(run),
  };
}

export function saveCampaignCheckpoint(
  run: CampaignRun,
  storage?: StorageLike | null,
): CampaignSaveOutcome {
  const payload = createCampaignExportPayload(run);
  // Validate the serialized run before replacing any existing browser save slot.
  const verified = importCampaignSave(payload.json);
  if (!verified.ok) {
    return { ok: false, error: `Could not validate campaign checkpoint: ${verified.error}` };
  }
  const target = resolveStorage(storage);
  if (!target) {
    return {
      ok: false,
      error: "Browser storage is unavailable. Export the campaign JSON file to keep your progress.",
      fallbackExport: payload,
    };
  }
  try {
    target.setItem(CAMPAIGN_STORAGE_KEY, payload.json);
    return { ok: true, payload };
  } catch {
    return {
      ok: false,
      error: "Browser storage could not save this campaign. Export the campaign JSON file to keep your progress.",
      fallbackExport: payload,
    };
  }
}

export function loadCampaignCheckpoint(storage?: StorageLike | null): CampaignLoadOutcome {
  const target = resolveStorage(storage);
  if (!target) {
    return { ok: false, reason: "storage_error", error: "Browser storage is unavailable." };
  }
  let raw: string | null;
  try {
    raw = target.getItem(CAMPAIGN_STORAGE_KEY);
  } catch {
    return { ok: false, reason: "storage_error", error: "This browser could not read the campaign save." };
  }
  if (raw === null) {
    return { ok: false, reason: "empty", error: "No saved campaign in this browser." };
  }
  const restored = importCampaignSave(raw);
  if (!restored.ok) {
    return { ok: false, reason: "invalid", error: restored.error };
  }
  return { ok: true, run: restored.run, save: restored.save };
}

export function importCampaignIntoStorage(
  json: string,
  storage?: StorageLike | null,
): CampaignImportOutcome {
  // Always validate before touching storage so invalid imports preserve good progress.
  const restored = importCampaignSave(json);
  if (!restored.ok) return restored;
  const saved = saveCampaignCheckpoint(restored.run, storage);
  if (!saved.ok) {
    return {
      ok: true,
      run: restored.run,
      save: restored.save,
      persisted: false,
      storageError: saved.error,
      fallbackExport: saved.fallbackExport,
    };
  }
  return {
    ok: true,
    run: restored.run,
    save: restored.save,
    persisted: true,
  };
}

export function clearCampaignCheckpoint(storage?: StorageLike | null): boolean {
  const target = resolveStorage(storage);
  if (!target) return false;
  try {
    target.removeItem(CAMPAIGN_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
