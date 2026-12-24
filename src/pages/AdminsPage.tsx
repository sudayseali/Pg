import React, { useCallback, useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useUrlState } from '../hooks/useUrlState';
import { adminApi } from '../lib/adminApi';
import { canModifyAdmin, hasPermission, ROLE_LABELS } from '../lib/rbac';
import { formatDateTime, isRejectedTelegramEmail } from '../lib/formatters';
import { AccessDenied } from '../components/ui/AccessDenied';
import { EntityRefLink } from '../components/ui/EntityRefLink';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Modal } from '../components/ui/Modal';
import { TableSkeleton } from '../components/ui/Skeletons';
import type { AdminRole, AdminTeamMember } from '../types/admin';

const ROLES: AdminRole[] = [
  'super_admin',
  'admin',
  'finance_admin',
  'finance',
  'moderator',
  'support',
];

const CREATE_ADMIN_ROLES: AdminRole[] = [
  'super_admin',
  'admin',
  'finance_admin',
  'moderator',
  'support',
];

const ADMIN_STATUSES = ['active', 'suspended'] as const;

export function AdminsPage() {
  const { admin } = useAuth();
  const { pushToast } = useToast();
  const { id: urlId, setId, clearId } = useUrlState();

  const permitted = hasPermission(admin?.role, 'manage_admins');
  const [admins, setAdmins] = useState<AdminTeamMember[]>([]);
  const [loading, setLoading] = useState(true);

  // Edit role/status modal
  const [target, setTarget] = useState<AdminTeamMember | null>(null);
  const [nextRole, setNextRole] = useState<AdminRole>('admin');
  const [nextStatus, setNextStatus] = useState<'active' | 'suspended'>('active');
  const [saving, setSaving] = useState(false);

  // Create admin modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createEmail, setCreateEmail] = useState('');
  const [createFullName, setCreateFullName] = useState('');
  const [createRole, setCreateRole] = useState<AdminRole>('support');
  const [createPassword, setCreatePassword] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const loadAdmins = useCallback(async () => {
    if (!permitted) return;
    setLoading(true);
    try {
      const res = await adminApi.getAdmins();
      setAdmins(res.admins ?? []);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to load admin team',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [permitted, pushToast]);

  useEffect(() => {
    void loadAdmins();
  }, [loadAdmins]);

  useEffect(() => {
    if (!urlId || admins.length === 0) return;
    const match = admins.find((m) => m.id === urlId);
    if (match && target?.id !== match.id) {
      setTarget(match);
      setNextRole(match.role);
      setNextStatus(match.status === 'suspended' ? 'suspended' : 'active');
    }
  }, [admins, target?.id, urlId]);

  if (!permitted) {
    return <AccessDenied role={admin?.role} required="Admin Team Management" />;
  }

  async function handleCreateAdmin(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    setCreateError(null);

    const trimmedEmail = createEmail.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setCreateError('Please enter a valid administrator email address.');
      return;
    }

    if (isRejectedTelegramEmail(trimmedEmail)) {
      setCreateError('Administrator emails cannot use the @telegram.local domain.');
      return;
    }

    const trimmedPassword = createPassword.trim();
    if (trimmedPassword.length > 0 && trimmedPassword.length < 8) {
      setCreateError('Temporary password must be at least 8 characters (or leave blank).');
      return;
    }

    setCreating(true);
    try {
      const res = await adminApi.createAdmin({
        email: trimmedEmail,
        fullName: createFullName.trim() || undefined,
        role: createRole,
        password: trimmedPassword || undefined,
      });
      pushToast({
        variant: 'success',
        title: 'Administrator added',
        description:
          res.message || `${trimmedEmail} added as ${ROLE_LABELS[createRole] ?? createRole}.`,
      });
      setCreateOpen(false);
      setCreateEmail('');
      setCreateFullName('');
      setCreateRole('support');
      setCreatePassword('');
      await loadAdmins();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to create administrator.';
      setCreateError(message);
      pushToast({
        variant: 'error',
        title: 'Failed to add administrator',
        description: message,
      });
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveRole() {
    if (!target || saving) return;
    const guard = canModifyAdmin(admin, target, nextRole, nextStatus);
    if (!guard.allowed) {
      pushToast({
        variant: 'error',
        title: 'Action blocked',
        description: guard.reason,
      });
      return;
    }

    setSaving(true);
    try {
      await adminApi.updateAdminRole({
        targetAdminId: target.id,
        role: nextRole,
        status: nextStatus,
      });
      pushToast({
        variant: 'success',
        title: 'Administrator updated',
        description: `${target.email} is now ${ROLE_LABELS[nextRole]} (${nextStatus}).`,
      });
      setTarget(null);
      clearId();
      await loadAdmins();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Update failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  }

  const guardCheck = target ? canModifyAdmin(admin, target, nextRole, nextStatus) : { allowed: true };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-100">Admin Team & Roles</h1>
          <p className="mt-1 text-sm text-slate-400">
            Super Admin governance over <span className="font-mono">public.admin_users</span> roles
            and active standing.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setCreateError(null);
            setCreateOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 whitespace-nowrap"
        >
          <UserPlus className="h-3.5 w-3.5" />
          <span>Add Admin</span>
        </button>
      </div>

      <div className="fintech-card overflow-hidden rounded-xl">
        {loading ? (
          <TableSkeleton rows={5} cols={5} />
        ) : admins.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-400">
            No administrator accounts found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800/80 bg-[#060913] text-xs font-medium text-slate-400">
                <tr>
                  <th className="px-5 py-3">Administrator</th>
                  <th className="px-5 py-3">Role</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Last Login</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {admins.map((member) => {
                  const isMe =
                    (admin?.id && admin.id === member.id) ||
                    admin?.email.toLowerCase() === member.email.toLowerCase();
                  return (
                    <tr key={member.id} className="hover:bg-slate-800/30">
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-slate-100">
                          {member.full_name || member.email}
                          {isMe ? (
                            <span className="ml-2 text-xs text-blue-400">(You)</span>
                          ) : null}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2">
                          <p className="text-xs text-slate-400">{member.email}</p>
                          <EntityRefLink type="admin" id={member.id} hideTypePrefix />
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-xs font-medium text-slate-200">
                        {ROLE_LABELS[member.role] ?? member.role}
                      </td>
                      <td className="px-5 py-3.5">
                        <StatusBadge status={member.status} />
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-slate-400">
                        {formatDateTime(member.last_login_at || member.created_at)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setTarget(member);
                            setNextRole(member.role);
                            setNextStatus(member.status === 'suspended' ? 'suspended' : 'active');
                            setId(member.id);
                          }}
                          className="rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                        >
                          Edit Role
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Admin Modal */}
      <Modal
        open={createOpen}
        title="Add Administrator"
        subtitle="Provision a new Payvora Admin Console operator."
        onClose={() => {
          if (!creating) {
            setCreateOpen(false);
            setCreateError(null);
          }
        }}
        busy={creating}
      >
        <form onSubmit={(e) => void handleCreateAdmin(e)} className="space-y-4">
          <div>
            <label htmlFor="create-adm-email" className="mb-1 block text-xs font-medium text-slate-300">
              Email Address <span className="text-red-400">*</span>
            </label>
            <input
              id="create-adm-email"
              required
              type="email"
              value={createEmail}
              onChange={(e) => {
                setCreateEmail(e.target.value);
                if (createError) setCreateError(null);
              }}
              placeholder="operator@payvora.io"
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="create-adm-name" className="mb-1 block text-xs font-medium text-slate-300">
              Full Name
            </label>
            <input
              id="create-adm-name"
              type="text"
              value={createFullName}
              onChange={(e) => setCreateFullName(e.target.value)}
              placeholder="Operations Specialist"
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="create-adm-role" className="mb-1 block text-xs font-medium text-slate-300">
              Role
            </label>
            <select
              id="create-adm-role"
              value={createRole}
              onChange={(e) => setCreateRole(e.target.value as AdminRole)}
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            >
              {CREATE_ADMIN_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="create-adm-password"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              Temporary Password (Optional, min 8 chars)
            </label>
            <input
              id="create-adm-password"
              type="password"
              minLength={8}
              value={createPassword}
              onChange={(e) => {
                setCreatePassword(e.target.value);
                if (createError) setCreateError(null);
              }}
              placeholder="Leave blank if Auth account already exists"
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {createError ? (
            <div className="rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-300">
              {createError}
            </div>
          ) : null}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={creating}
              onClick={() => {
                setCreateOpen(false);
                setCreateError(null);
              }}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {creating ? 'Creating...' : 'Create Admin'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Role / Status Modal */}
      <Modal
        open={Boolean(target)}
        title="Modify Administrator Role"
        subtitle={target?.email}
        onClose={() => {
          setTarget(null);
          clearId();
        }}
        busy={saving}
      >
        <div className="space-y-4">
          <div>
            <label htmlFor="adm-role" className="mb-1 block text-xs font-medium text-slate-300">
              Assigned Role
            </label>
            <select
              id="adm-role"
              value={nextRole}
              onChange={(e) => setNextRole(e.target.value as AdminRole)}
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="adm-status" className="mb-1 block text-xs font-medium text-slate-300">
              Account Status
            </label>
            <select
              id="adm-status"
              value={nextStatus}
              onChange={(e) => setNextStatus(e.target.value as 'active' | 'suspended')}
              className="h-10 w-full rounded-lg border border-slate-800 bg-[#060913] px-3 text-sm text-slate-100"
            >
              {ADMIN_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st === 'active' ? 'Active' : 'Suspended'}
                </option>
              ))}
            </select>
          </div>

          {!guardCheck.allowed ? (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
              {guardCheck.reason}
            </div>
          ) : null}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setTarget(null);
                clearId();
              }}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || !guardCheck.allowed}
              onClick={() => void handleSaveRole()}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {saving ? 'Updating...' : 'Save Changes'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
