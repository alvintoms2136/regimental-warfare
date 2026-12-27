import type { OfficerPortraitId } from "../engine/campaignOfficers";
import batteryGeneric from "./art/battery-portrait.webp";
import guardGeneric from "./art/guard-portrait.webp";
import officerEastGuard from "./art/officer-east-guard.webp";
import officerFieldCommander from "./art/officer-field-commander.webp";
import officerReliefGuard from "./art/officer-relief-guard.webp";
import officerWandBattery from "./art/officer-wand-battery.webp";
import officerWestGuard from "./art/officer-west-guard.webp";

const OFFICER_PORTRAIT_URLS: Readonly<Record<OfficerPortraitId, string>> = {
  "officer-west-guard": officerWestGuard,
  "officer-east-guard": officerEastGuard,
  "officer-wand-battery": officerWandBattery,
  "officer-relief-guard": officerReliefGuard,
  "officer-field-commander": officerFieldCommander,
  "replacement-guard": guardGeneric,
  "replacement-battery": batteryGeneric,
};

export function officerPortraitUrl(portraitId: OfficerPortraitId): string {
  return OFFICER_PORTRAIT_URLS[portraitId];
}
