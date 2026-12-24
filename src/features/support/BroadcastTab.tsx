import React, { useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Search,
  Send,
  User,
  Users,
} from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { adminApi } from '../../lib/adminApi';
import { formatNumber } from '../../lib/formatters';
import { Modal } from '../../components/ui/Modal';
import { EntityRefLink } from '../../components/ui/EntityRefLink';
import type {
  AppUser,
  BroadcastTarget,
  SendAdminBroadcastResponse,
} from '../../types/admin';

export function BroadcastTab() {
  const { pushToast } = useToast();

  const [broadcastTarget, setBroadcastTarget] = useState<BroadcastTarget>('all_users');
  const [broadcastUserId, setBroadcastUserId] = useState('');
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [broadcastSendTelegram, setBroadcastSendTelegram] = useState(true);
  const [broadcastError, setBroadcastError] = useState<string | null>(null);
  const [sendingBroadcast, setSendingBroadcast] = useState(false);
  const [confirmBroadcastOpen, setConfirmBroadcastOpen] = useState(false);
  const [lastBroadcastResult, setLastBroadcastResult] =
    useState<SendAdminBroadcastResponse | null>(null);

  const [userLookupQuery, setUserLookupQuery] = useState('');
  const [userLookupResults, setUserLookupResults] = useState<AppUser[]>([]);
  const [lookingUpUsers, setLookingUpUsers] = useState(false);

  function validateBroadcastForm(): string | null {
    const trimmedTitle = broadcastTitle.trim();
    const trimmedMessage = broadcastMessage.trim();
    const trimmedUserId = broadcastUserId.trim();

    if (trimmedTitle.length < 3 || trimmedTitle.length > 140) {
      return 'Broadcast title must be between 3 and 140 characters.';
    }
    if (trimmedMessage.length < 5 || trimmedMessage.length > 500) {
      return 'Broadcast message must be between 5 and 500 characters.';
    }
    if (broadcastTarget === 'specific_user') {
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          trimmedUserId,
        )
      ) {
        return 'Enter a valid User UUID for a targeted user broadcast.';
      }
    }
    return null;
  }

  async function executeBroadcastSend() {
    if (sendingBroadcast) return;
    const validationErr = validateBroadcastForm();
    if (validationErr) {
      setBroadcastError(validationErr);
      setConfirmBroadcastOpen(false);
      return;
    }

    setBroadcastError(null);
    setSendingBroadcast(true);
    try {
      const res = await adminApi.sendAdminBroadcast({
        target: broadcastTarget,
        userId: broadcastTarget === 'specific_user' ? broadcastUserId.trim() : undefined,
        title: broadcastTitle.trim(),
        message: broadcastMessage.trim(),
        sendTelegram: broadcastSendTelegram,
      });

      setLastBroadcastResult(res);
      setConfirmBroadcastOpen(false);
      setBroadcastTitle('');
      setBroadcastMessage('');
      if (broadcastTarget === 'specific_user') {
        setBroadcastUserId('');
      }
      pushToast({
        variant: 'success',
        title: 'Broadcast delivered',
        description: `Targeted ${formatNumber(res.totalTargeted)} recipient(s) · ${formatNumber(res.telegramDelivered)} Telegram deliveries.`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to deliver broadcast.';
      setBroadcastError(message);
      setConfirmBroadcastOpen(false);
      pushToast({
        variant: 'error',
        title: 'Broadcast failed',
        description: message,
      });
    } finally {
      setSendingBroadcast(false);
    }
  }

  function handleBroadcastSubmit(e: React.FormEvent) {
    e.preventDefault();
    const validationErr = validateBroadcastForm();
    if (validationErr) {
      setBroadcastError(validationErr);
      return;
    }
    setBroadcastError(null);

    if (broadcastTarget === 'all_users' || broadcastTarget === 'all_advertisers') {
      setConfirmBroadcastOpen(true);
      return;
    }

    void executeBroadcastSend();
  }

  async function handleLookupUsers(e: React.FormEvent) {
    e.preventDefault();
    const q = userLookupQuery.trim();
    if (!q || lookingUpUsers) return;
    setLookingUpUsers(true);
    try {
      const res = await adminApi.getUsers({
        page: 1,
        limit: 5,
        search: q,
        status: 'all',
      });
      setUserLookupResults(res.users ?? []);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'User lookup failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLookingUpUsers(false);
    }
  }

  return (
    <>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Broadcast Composer Card */}
        <form
          onSubmit={handleBroadcastSubmit}
          className="fintech-card space-y-5 rounded-xl p-6 lg:col-span-7"
        >
          <div className="flex items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-100">Compose Announcement</h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Stores in-app notifications and optionally dispatches Telegram messages.
              </p>
            </div>
            <span className="rounded border border-blue-500/30 bg-blue-500/10 px-2.5 py-1 font-mono text-[11px] font-medium text-sky-300">
              Admin Broadcast
            </span>
          </div>

          <div>
            <label className="mb-2 block text-xs font-medium text-slate-300">
              Audience Target
            </label>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {[
                {
                  id: 'all_users' as const,
                  label: 'All Users',
                  desc: 'Every active worker account',
                  icon: Users,
                },
                {
                  id: 'specific_user' as const,
                  label: 'Specific User',
                  desc: 'Single user by UUID',
                  icon: User,
                },
                {
                  id: 'all_advertisers' as const,
                  label: 'All Advertisers',
                  desc: 'Every Advertiser Bot partner',
                  icon: Bot,
                },
              ].map((opt) => {
                const Icon = opt.icon;
                const active = broadcastTarget === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setBroadcastTarget(opt.id);
                      if (broadcastError) setBroadcastError(null);
                    }}
                    className={`rounded-lg border p-3 text-left transition-colors ${
                      active
                        ? 'border-blue-500 bg-blue-600/15 text-slate-100'
                        : 'border-slate-800 bg-[#060913] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <Icon className={`h-3.5 w-3.5 ${active ? 'text-sky-400' : 'text-slate-500'}`} />
                      <span>{opt.label}</span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {broadcastTarget === 'specific_user' ? (
            <div className="space-y-2 rounded-lg border border-slate-800 bg-[#060913] p-3.5">
              <label
                htmlFor="broadcast-user-uuid"
                className="block text-xs font-medium text-slate-300"
              >
                Target User UUID <span className="text-red-400">*</span>
              </label>
              <input
                id="broadcast-user-uuid"
                type="text"
                required
                value={broadcastUserId}
                onChange={(e) => {
                  setBroadcastUserId(e.target.value);
                  if (broadcastError) setBroadcastError(null);
                }}
                placeholder="00000000-0000-0000-0000-000000000000"
                className="h-10 w-full rounded-lg border border-slate-800 bg-[#0B1120] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
              />
              <p className="text-[11px] text-slate-500">
                Paste the user&apos;s UUID directly or search by @username / Telegram ID on the
                right to auto-fill.
              </p>
            </div>
          ) : null}

          <div>
            <div className="mb-1 flex items-center justify-between text-xs">
              <label htmlFor="broadcast-title" className="font-medium text-slate-300">
                Announcement Title <span className="text-red-400">*</span>
              </label>
              <span className="font-mono text-[11px] text-slate-500">
                {broadcastTitle.trim().length} / 140
              </span>
            </div>
            <input
              id="broadcast-title"
              type="text"
              required
              minLength={3}
              maxLength={140}
              value={broadcastTitle}
              onChange={(e) => {
                setBroadcastTitle(e.target.value);
                if (broadcastError) setBroadcastError(null);
              }}
              placeholder="e.g. Weekend 2x Task Rewards Live!"
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-xs">
              <label htmlFor="broadcast-message" className="font-medium text-slate-300">
                Message Body <span className="text-red-400">*</span>
              </label>
              <span className="font-mono text-[11px] text-slate-500">
                {broadcastMessage.trim().length} / 500
              </span>
            </div>
            <textarea
              id="broadcast-message"
              required
              rows={5}
              minLength={5}
              maxLength={500}
              value={broadcastMessage}
              onChange={(e) => {
                setBroadcastMessage(e.target.value);
                if (broadcastError) setBroadcastError(null);
              }}
              placeholder="Write a clear announcement (5–500 characters)..."
              className="w-full rounded-lg border border-slate-800 bg-[#060913] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-[#060913] px-4 py-3 text-xs">
            <div>
              <p className="font-medium text-slate-200">Deliver via Telegram Bot</p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Also send direct push notification through the Payvora Telegram Bot.
              </p>
            </div>
            <input
              type="checkbox"
              checked={broadcastSendTelegram}
              onChange={(e) => setBroadcastSendTelegram(e.target.checked)}
              className="h-4 w-4 accent-blue-600"
            />
          </label>

          {broadcastError ? (
            <div className="rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-300">
              {broadcastError}
            </div>
          ) : null}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={sendingBroadcast}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-5 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>
                {sendingBroadcast
                  ? 'Sending Broadcast...'
                  : broadcastTarget === 'specific_user'
                    ? 'Send Targeted Message'
                    : 'Review & Broadcast'}
              </span>
            </button>
          </div>
        </form>

        {/* Right Column: Delivery Summary + User UUID Lookup */}
        <div className="space-y-6 lg:col-span-5">
          {lastBroadcastResult ? (
            <div className="fintech-card rounded-xl border-emerald-500/30 p-5">
              <div className="flex items-center gap-2 text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                <h3 className="text-sm font-semibold">Latest Broadcast Delivery Summary</h3>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-3 text-center">
                <div className="rounded-lg border border-slate-800 bg-[#060913] p-3">
                  <p className="text-[11px] text-slate-400">Targeted</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-100">
                    {formatNumber(lastBroadcastResult.totalTargeted)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#060913] p-3">
                  <p className="text-[11px] text-slate-400">Stored In-App</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-sky-300">
                    {formatNumber(lastBroadcastResult.notificationsStored)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#060913] p-3">
                  <p className="text-[11px] text-slate-400">Telegram Sent</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-300">
                    {formatNumber(lastBroadcastResult.telegramDelivered)}
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          <div className="fintech-card rounded-xl p-5">
            <h3 className="text-sm font-semibold text-slate-100">Quick User UUID Lookup</h3>
            <p className="mt-1 text-xs text-slate-400">
              Search by @username or Telegram ID when targeting a specific user.
            </p>

            <form onSubmit={(e) => void handleLookupUsers(e)} className="mt-3 flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={userLookupQuery}
                  onChange={(e) => setUserLookupQuery(e.target.value)}
                  placeholder="@username or Telegram ID..."
                  className="h-9 w-full rounded-lg border border-slate-800 bg-[#060913] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={lookingUpUsers}
                className="h-9 rounded-lg border border-slate-700 bg-slate-800/80 px-3 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
              >
                {lookingUpUsers ? '...' : 'Find'}
              </button>
            </form>

            {userLookupResults.length > 0 ? (
              <div className="mt-3 divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-[#060913]">
                {userLookupResults.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <EntityRefLink
                        type="user"
                        id={u.id}
                        label={u.username ? `@${u.username}` : u.first_name || 'Telegram User'}
                        hideTypePrefix
                      />
                      <p className="mt-0.5 truncate font-mono text-[10px] text-slate-400">{u.id}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setBroadcastTarget('specific_user');
                        setBroadcastUserId(u.id);
                        setBroadcastError(null);
                      }}
                      className="shrink-0 rounded border border-blue-500/35 bg-blue-500/10 px-2.5 py-1 text-[11px] font-medium text-blue-300 hover:bg-blue-500/20"
                    >
                      Select
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Broadcast Mass-Send Confirmation Modal */}
      <Modal
        open={confirmBroadcastOpen}
        title="Confirm Mass Broadcast"
        subtitle={
          broadcastTarget === 'all_users'
            ? 'Recipients: All Active Users'
            : 'Recipients: All Advertisers'
        }
        onClose={() => {
          if (!sendingBroadcast) setConfirmBroadcastOpen(false);
        }}
        busy={sendingBroadcast}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-100">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <p className="font-semibold">
                  Send this announcement to{' '}
                  {broadcastTarget === 'all_users' ? 'every user' : 'every advertiser'}?
                </p>
                <p className="mt-1 text-amber-200/80">
                  {broadcastSendTelegram
                    ? 'Notifications will be saved in-app and pushed via Telegram Bot.'
                    : 'Notifications will be saved in-app only (Telegram push disabled).'}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#060913] p-3.5 text-xs">
            <p className="font-semibold text-slate-100">{broadcastTitle.trim()}</p>
            <p className="mt-1.5 whitespace-pre-wrap break-words text-slate-300">
              {broadcastMessage.trim()}
            </p>
          </div>

          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={sendingBroadcast}
              onClick={() => setConfirmBroadcastOpen(false)}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={sendingBroadcast}
              onClick={() => void executeBroadcastSend()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{sendingBroadcast ? 'Broadcasting...' : 'Confirm & Send Now'}</span>
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
