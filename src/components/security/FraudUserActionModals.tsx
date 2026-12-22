import React, { useEffect, useState } from 'react';
import { ShieldCheck, Snowflake } from 'lucide-react';
import { Modal } from '../ui/Modal';

export interface WhitelistModalTarget {
  userId: string;
  label: string;
  whitelisted: boolean;
}

export interface FreezeWithdrawalsModalTarget {
  userId: string;
  label: string;
  frozen: boolean;
  currentReason?: string | null;
}

export function FraudUserActionModals({
  whitelistTarget,
  freezeTarget,
  busy,
  onCloseWhitelist,
  onCloseFreeze,
  onConfirmWhitelist,
  onConfirmFreeze,
}: {
  whitelistTarget: WhitelistModalTarget | null;
  freezeTarget: FreezeWithdrawalsModalTarget | null;
  busy: boolean;
  onCloseWhitelist: () => void;
  onCloseFreeze: () => void;
  onConfirmWhitelist: (target: WhitelistModalTarget, note: string) => Promise<void>;
  onConfirmFreeze: (target: FreezeWithdrawalsModalTarget, reason: string) => Promise<void>;
}) {
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);

  useEffect(() => {
    if (whitelistTarget) {
      setNote('');
    }
  }, [whitelistTarget]);

  useEffect(() => {
    if (freezeTarget) {
      setReason(
        freezeTarget.frozen
          ? ''
          : freezeTarget.currentReason
            ? `Manual payout review cleared (${freezeTarget.currentReason})`
            : 'Verified account — unfreezing withdrawals',
      );
      setReasonError(null);
    }
  }, [freezeTarget]);

  async function handleWhitelistSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!whitelistTarget || busy) return;
    await onConfirmWhitelist(whitelistTarget, note.trim());
  }

  async function handleFreezeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!freezeTarget || busy) return;
    const trimmed = reason.trim();
    if (trimmed.length < 3) {
      setReasonError('Provide an audit reason of at least 3 characters.');
      return;
    }
    setReasonError(null);
    await onConfirmFreeze(freezeTarget, trimmed);
  }

  return (
    <>
      <Modal
        open={Boolean(whitelistTarget)}
        title={whitelistTarget?.whitelisted ? 'Whitelist / Mark User Safe' : 'Remove Fraud Whitelist'}
        subtitle={whitelistTarget?.label}
        onClose={() => {
          if (!busy) onCloseWhitelist();
        }}
        busy={busy}
        maxWidthClass="max-w-md"
      >
        {whitelistTarget ? (
          <form onSubmit={(e) => void handleWhitelistSubmit(e)} className="space-y-4">
            <div
              className={`rounded-lg border p-3 text-xs leading-relaxed ${
                whitelistTarget.whitelisted
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
              }`}
            >
              {whitelistTarget.whitelisted
                ? 'Marking this user safe sets fraud_whitelisted = true and automatically clears active offer cooldowns and withdrawal freezes.'
                : 'Removing fraud whitelist re-enables automated VPN, country-hopping, and risk-score checks for this account.'}
            </div>

            <div>
              <label
                htmlFor="fraud-whitelist-note"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Admin Note (Optional)
              </label>
              <textarea
                id="fraud-whitelist-note"
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={
                  whitelistTarget.whitelisted
                    ? 'Verified residential user / travel confirmed'
                    : 'Re-enabling automated risk checks'
                }
                className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={onCloseWhitelist}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                  whitelistTarget.whitelisted
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-amber-600 hover:bg-amber-500'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>
                  {busy
                    ? 'Saving...'
                    : whitelistTarget.whitelisted
                      ? 'Confirm Whitelist'
                      : 'Remove Whitelist'}
                </span>
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(freezeTarget)}
        title={freezeTarget?.frozen ? 'Freeze User Withdrawals' : 'Unfreeze User Withdrawals'}
        subtitle={freezeTarget?.label}
        onClose={() => {
          if (!busy) onCloseFreeze();
        }}
        busy={busy}
        maxWidthClass="max-w-md"
      >
        {freezeTarget ? (
          <form onSubmit={(e) => void handleFreezeSubmit(e)} className="space-y-4">
            <div
              className={`rounded-lg border p-3 text-xs leading-relaxed ${
                freezeTarget.frozen
                  ? 'border-red-500/30 bg-red-500/10 text-red-200'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              }`}
            >
              {freezeTarget.frozen
                ? 'This blocks new withdrawal requests from this user until manually unfrozen or whitelisted.'
                : 'This restores withdrawal eligibility for this user account.'}
            </div>

            <div>
              <label
                htmlFor="fraud-freeze-reason"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Audit Reason <span className="text-red-400">*</span>
              </label>
              <textarea
                id="fraud-freeze-reason"
                required
                rows={3}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  if (reasonError) setReasonError(null);
                }}
                placeholder="Explain why payouts are being frozen or unfrozen (min 3 characters)..."
                className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
              {reasonError ? <p className="mt-1.5 text-xs text-red-400">{reasonError}</p> : null}
            </div>

            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={onCloseFreeze}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
                  freezeTarget.frozen
                    ? 'bg-red-600 hover:bg-red-500'
                    : 'bg-emerald-600 hover:bg-emerald-500'
                }`}
              >
                <Snowflake className="h-3.5 w-3.5" />
                <span>
                  {busy
                    ? 'Updating...'
                    : freezeTarget.frozen
                      ? 'Confirm Freeze Withdrawals'
                      : 'Confirm Unfreeze'}
                </span>
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </>
  );
}
