import { normalizeAllowedDevices, parseJobLengthMinutes, TARGET_DEVICE_OPTIONS } from '../../lib/formatters';

export const DEFAULT_MANUAL_PROOF_INSTRUCTIONS = 'Upload a screenshot showing task completion';
export const DEFAULT_AUTO_PROOF_INSTRUCTIONS =
  'Join the Telegram channel/group and tap Verify in Payvora for instant approval.';
export const DEFAULT_CPA_PROOF_INSTRUCTIONS =
  'Complete the partner offer via the tracking link for instant automatic S2S credit.';

export function getDeviceBadgeLabel(device: string): string {
  const normalized = device.trim().toLowerCase();
  return TARGET_DEVICE_OPTIONS.find((opt) => opt.value === normalized)?.badge ?? normalized;
}

export function isRestrictedDevices(raw: string[] | null | undefined): boolean {
  const normalized = normalizeAllowedDevices(raw);
  return !(normalized.length === 1 && normalized[0] === 'all');
}

export function formatJobLengthForInput(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '2';
  const parsed = parseJobLengthMinutes(raw);
  return parsed !== undefined ? String(parsed) : String(raw);
}
