'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Copy,
  Cpu,
  KeyRound,
  Plus,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Card,
  CardHead,
  DataTable,
  EmptyState,
  ErrorState,
  KpiCard,
  Modal,
  PageHead,
  PillTabs,
  Spinner,
  StatusChip,
} from '@/components/common';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { datetimeLabel } from '@/lib/utils';

type AdminTab = 'users' | 'branches' | 'usage' | 'audit';
type RoleType = 'admin' | 'leader' | 'executive';

interface AdminUser {
  id: number;
  branchId: number | null;
  username: string | null;
  email: string;
  phone: string | null;
  firstName: string;
  lastName: string;
  role: RoleType;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

interface PendingInvite {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  role: RoleType;
  branchId: number | null;
  expiresAt: string;
}

interface AdminBranch {
  id: number;
  name: string;
  code: string;
  city: string | null;
  address: string | null;
  phone: string | null;
  isDefault: boolean;
  isActive: boolean;
}

interface UsageData {
  windowDays: number;
  quotas: {
    monthlyTokenLimit: number;
    monthlyVoiceMinuteLimit: number;
    monthlyMessageLimit: number;
    softAlertPercent: number;
    hardStopEnabled: boolean;
  };
  summary: {
    totalTokens: number;
    totalVoiceMinutes: number;
    estimatedCostUsd: number;
    totalRequests: number;
    tokensSavedByCache: number;
    cachedEntries: number;
  };
  byProvider: Array<{
    provider: string;
    channel: string;
    totalTokens: number;
    voiceSeconds: number;
    estimatedCostUsd: number;
    requests: number;
  }>;
  byUser: Array<{
    userId: number | null;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    totalTokens: number;
    voiceSeconds: number;
    requests: number;
  }>;
}

interface AuditLogRow {
  id: number;
  action: string;
  resourceType: string | null;
  resourceId: number | null;
  ipAddress: string | null;
  createdAt: string;
  actorEmail: string | null;
  actorFirstName: string | null;
  actorLastName: string | null;
}

export default function AdminPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<AdminTab>('users');
  const [auditPage, setAuditPage] = useState(1);

  // Modals
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [resetTarget, setResetTarget] = useState<AdminUser | null>(null);
  const [newInviteUrl, setNewInviteUrl] = useState<string | null>(null);

  // Form states
  const [userForm, setUserForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
    role: 'executive' as RoleType,
    branchId: '',
  });
  const [inviteForm, setInviteForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    role: 'executive' as RoleType,
    branchId: '',
  });
  const [branchForm, setBranchForm] = useState({
    name: '',
    code: '',
    city: '',
    phone: '',
    address: '',
  });
  const [resetPassword, setResetPassword] = useState('');

  const usersQuery = useQuery({
    queryKey: ['admin', 'users'],
    queryFn: () => apiClient.get<AdminUser[]>('/admin/users'),
    staleTime: 30_000,
  });

  const invitesQuery = useQuery({
    queryKey: ['admin', 'invites'],
    queryFn: () => apiClient.get<PendingInvite[]>('/admin/invites'),
    staleTime: 30_000,
  });

  const branchesQuery = useQuery({
    queryKey: ['admin', 'branches'],
    queryFn: () => apiClient.get<AdminBranch[]>('/branches'),
    staleTime: 60_000,
  });

  const usageQuery = useQuery({
    queryKey: ['admin', 'usage', 30],
    queryFn: () => apiClient.get<UsageData>('/admin/usage?days=30'),
    enabled: tab === 'usage',
    staleTime: 30_000,
  });

  const auditQuery = useQuery({
    queryKey: ['admin', 'audit-logs', auditPage],
    queryFn: () => apiClient.getWithMeta<AuditLogRow[]>(`/admin/audit-logs?page=${auditPage}&limit=25`),
    enabled: tab === 'audit',
    staleTime: 30_000,
  });

  const [quotaForm, setQuotaForm] = useState<{
    monthlyTokenLimit: number;
    monthlyVoiceMinuteLimit: number;
    monthlyMessageLimit: number;
    softAlertPercent: number;
    hardStopEnabled: boolean;
  } | null>(null);

  const activeQuotaForm = quotaForm ?? usageQuery.data?.quotas ?? null;

  const createUserMut = useMutation({
    mutationFn: () =>
      apiClient.post('/admin/users', {
        ...userForm,
        branchId: userForm.branchId ? Number(userForm.branchId) : null,
      }),
    onSuccess: () => {
      toast.success('Team member created');
      setCreateUserOpen(false);
      setUserForm({
        firstName: '',
        lastName: '',
        email: '',
        password: '',
        role: 'executive',
        branchId: '',
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create user');
    },
  });

  const updateUserMut = useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: Record<string, unknown> }) =>
      apiClient.patch(`/admin/users/${id}`, patch),
    onSuccess: () => {
      toast.success('User updated');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to update user');
    },
  });

  const resetPwdMut = useMutation({
    mutationFn: () =>
      apiClient.post(`/admin/users/${resetTarget!.id}/reset-password`, {
        newPassword: resetPassword,
      }),
    onSuccess: () => {
      toast.success('Password reset and active sessions revoked');
      setResetTarget(null);
      setResetPassword('');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to reset password');
    },
  });

  const createInviteMut = useMutation({
    mutationFn: () =>
      apiClient.post<{ token?: string; inviteToken?: string }>('/admin/invites', {
        ...inviteForm,
        branchId: inviteForm.branchId ? Number(inviteForm.branchId) : null,
      }),
    onSuccess: (data) => {
      const token = data.inviteToken || data.token || '';
      if (token && typeof window !== 'undefined') {
        setNewInviteUrl(`${window.location.origin}/invite/${token}`);
      }
      toast.success('Invitation created');
      setInviteOpen(false);
      setInviteForm({ firstName: '', lastName: '', email: '', role: 'executive', branchId: '' });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'invites'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to send invite');
    },
  });

  const createBranchMut = useMutation({
    mutationFn: () => apiClient.post('/admin/branches', branchForm),
    onSuccess: () => {
      toast.success('Branch added');
      setBranchModalOpen(false);
      setBranchForm({ name: '', code: '', city: '', phone: '', address: '' });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'branches'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create branch');
    },
  });

  const saveQuotasMut = useMutation({
    mutationFn: (payload: NonNullable<typeof activeQuotaForm>) =>
      apiClient.put('/admin/quotas', payload),
    onSuccess: () => {
      toast.success('AI & messaging guardrails updated');
      setQuotaForm(null);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'usage'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to save quotas');
    },
  });

  const branches = branchesQuery.data ?? [];
  const usersList = usersQuery.data ?? [];

  return (
    <div className="clinic-os space-y-5">
      <PageHead
        title="Administration & Governance"
        subtitle="Manage team roles, clinic branches, AI token & voice budgets, and security audit logs"
      >
        <button type="button" className="co-btn" onClick={() => setInviteOpen(true)}>
          <UserPlus className="h-4 w-4" />
          Invite Member
        </button>
        <button
          type="button"
          className="co-btn co-btn-primary"
          onClick={() => setCreateUserOpen(true)}
        >
          <Plus className="h-4 w-4" />
          Add User
        </button>
      </PageHead>

      {newInviteUrl ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#FBCFE8] bg-[#FDF2F8] px-4 py-3 text-xs text-[#831843]">
          <div className="min-w-0 flex-1">
            <span className="font-bold">One-time invite link generated: </span>
            <code className="break-all font-mono">{newInviteUrl}</code>
          </div>
          <button
            type="button"
            className="co-btn co-btn-sm"
            onClick={() => {
              void navigator.clipboard.writeText(newInviteUrl);
              toast.success('Copied invite URL');
            }}
          >
            <Copy className="h-3.5 w-3.5" />
            Copy
          </button>
        </div>
      ) : null}

      <PillTabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'users', label: 'Users & Invites', icon: <Users className="h-3.5 w-3.5" /> },
          { value: 'branches', label: 'Branches', icon: <Building2 className="h-3.5 w-3.5" /> },
          { value: 'usage', label: 'AI Usage & Quotas', icon: <Cpu className="h-3.5 w-3.5" /> },
          {
            value: 'audit',
            label: 'Security Audit Logs',
            icon: <ShieldCheck className="h-3.5 w-3.5" />,
          },
        ]}
      />

      {tab === 'users' ? (
        <div className="space-y-5">
          <Card flush>
            <CardHead title="Team Members" hint={`${usersList.length} accounts in organization`} />
            {usersQuery.isLoading ? (
              <Spinner label="Loading team accounts…" />
            ) : usersQuery.isError ? (
              <div className="p-4">
                <ErrorState
                  title="Unable to load team members"
                  error={usersQuery.error}
                  onRetry={() => void usersQuery.refetch()}
                />
              </div>
            ) : (
              <DataTable
                rows={usersList}
                rowKey={(u) => u.id}
                emptyState={<EmptyState title="No team members yet" />}
                columns={[
                  {
                    key: 'name',
                    header: 'Member',
                    render: (u) => (
                      <div>
                        <div className="font-semibold text-[#181617]">
                          {u.firstName} {u.lastName}
                        </div>
                        <div className="text-xs text-[#7D7579]">{u.email}</div>
                      </div>
                    ),
                  },
                  {
                    key: 'role',
                    header: 'Role',
                    render: (u) => (
                      <select
                        aria-label={`Role for ${u.firstName} ${u.lastName}`}
                        value={u.role}
                        onChange={(e) =>
                          updateUserMut.mutate({ id: u.id, patch: { role: e.target.value } })
                        }
                        className="co-select-compact min-w-[104px] font-semibold text-[#181617]"
                      >
                        <option value="admin">Admin</option>
                        <option value="leader">Leader</option>
                        <option value="executive">Executive</option>
                      </select>
                    ),
                  },
                  {
                    key: 'branch',
                    header: 'Branch',
                    render: (u) => (
                      <select
                        aria-label={`Branch for ${u.firstName} ${u.lastName}`}
                        value={u.branchId ?? ''}
                        onChange={(e) =>
                          updateUserMut.mutate({
                            id: u.id,
                            patch: { branchId: e.target.value ? Number(e.target.value) : null },
                          })
                        }
                        className="co-select-compact max-w-[200px] text-[#3F3A3C]"
                      >
                        <option value="">All Branches</option>
                        {branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    ),
                  },
                  {
                    key: 'status',
                    header: 'Status',
                    render: (u) => <StatusChip status={u.isActive ? 'active' : 'inactive'} />,
                  },
                  {
                    key: 'lastLogin',
                    header: 'Last Login',
                    render: (u) => (
                      <span className="whitespace-nowrap text-xs text-[#7D7579]">
                        {u.lastLoginAt ? datetimeLabel(u.lastLoginAt) : 'Never'}
                      </span>
                    ),
                  },
                  {
                    key: 'actions',
                    header: 'Actions',
                    render: (u) => (
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          className="co-btn co-btn-sm"
                          onClick={() => setResetTarget(u)}
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          Reset Pwd
                        </button>
                        <button
                          type="button"
                          className="co-btn co-btn-sm"
                          onClick={() =>
                            updateUserMut.mutate({ id: u.id, patch: { isActive: !u.isActive } })
                          }
                        >
                          {u.isActive ? 'Disable' : 'Enable'}
                        </button>
                      </div>
                    ),
                  },
                ]}
              />
            )}
          </Card>

          <Card flush>
            <CardHead title="Pending Invitations" />
            {invitesQuery.isLoading ? (
              <Spinner label="Loading pending invitations…" />
            ) : invitesQuery.isError ? (
              <div className="p-4">
                <ErrorState
                  title="Unable to load pending invitations"
                  error={invitesQuery.error}
                  onRetry={() => void invitesQuery.refetch()}
                />
              </div>
            ) : (
              <DataTable
                rows={invitesQuery.data ?? []}
                rowKey={(i) => i.id}
                emptyState={<EmptyState title="No pending invitations" />}
                columns={[
                  {
                    key: 'email',
                    header: 'Invitee',
                    render: (i) => (
                      <div>
                        <div className="font-semibold text-[#181617]">
                          {[i.firstName, i.lastName].filter(Boolean).join(' ') || i.email}
                        </div>
                        <div className="text-xs text-[#7D7579]">{i.email}</div>
                      </div>
                    ),
                  },
                  {
                    key: 'role',
                    header: 'Role',
                    render: (i) => <span className="text-xs font-semibold uppercase">{i.role}</span>,
                  },
                  {
                    key: 'expires',
                    header: 'Expires',
                    render: (i) => (
                      <span className="text-xs text-[#7D7579]">{datetimeLabel(i.expiresAt)}</span>
                    ),
                  },
                ]}
              />
            )}
          </Card>
        </div>
      ) : null}

      {tab === 'branches' ? (
        <Card flush>
          <CardHead title="Clinic Branches" hint="Locations scoped for clinic appointments and staff">
            <button
              type="button"
              className="co-btn co-btn-sm co-btn-primary"
              onClick={() => setBranchModalOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              New Branch
            </button>
          </CardHead>
          {branchesQuery.isLoading ? (
            <Spinner label="Loading branches…" />
          ) : branchesQuery.isError ? (
            <div className="p-4">
              <ErrorState
                title="Unable to load clinic branches"
                error={branchesQuery.error}
                onRetry={() => void branchesQuery.refetch()}
              />
            </div>
          ) : (
            <DataTable
              rows={branches}
              rowKey={(b) => b.id}
              emptyState={<EmptyState title="No clinic branches configured" />}
              columns={[
                {
                  key: 'name',
                  header: 'Branch',
                  render: (b) => (
                    <div>
                      <div className="font-semibold text-[#181617]">{b.name}</div>
                      <div className="text-xs text-[#7D7579]">Code: {b.code}</div>
                    </div>
                  ),
                },
                { key: 'city', header: 'City', render: (b) => b.city || '—' },
                { key: 'phone', header: 'Phone', render: (b) => b.phone || '—' },
                {
                  key: 'status',
                  header: 'Status',
                  render: (b) => <StatusChip status={b.isActive ? 'active' : 'inactive'} />,
                },
              ]}
            />
          )}
        </Card>
      ) : null}

      {tab === 'usage' ? (
        <div className="space-y-5">
          {usageQuery.isLoading ? (
            <Spinner label="Loading AI metering & cache telemetry…" />
          ) : usageQuery.isError || !usageQuery.data ? (
            <ErrorState
              title="Unable to load AI usage & quotas"
              error={usageQuery.error}
              onRetry={() => void usageQuery.refetch()}
            />
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard
                  label="AI Tokens (30d)"
                  value={usageQuery.data.summary.totalTokens.toLocaleString()}
                  foot={`Limit: ${usageQuery.data.quotas.monthlyTokenLimit.toLocaleString()}/mo`}
                  icon={Cpu}
                />
                <KpiCard
                  label="Tokens Saved via Cache"
                  value={usageQuery.data.summary.tokensSavedByCache.toLocaleString()}
                  foot={`${usageQuery.data.summary.cachedEntries} cached responses`}
                  icon={Sparkles}
                />
                <KpiCard
                  label="Voice Minutes (30d)"
                  value={usageQuery.data.summary.totalVoiceMinutes}
                  foot={`Limit: ${usageQuery.data.quotas.monthlyVoiceMinuteLimit} mins/mo`}
                />
                <KpiCard
                  label="Est. AI Spend (30d)"
                  value={`$${usageQuery.data.summary.estimatedCostUsd.toFixed(2)}`}
                  foot={`${usageQuery.data.summary.totalRequests} metered calls`}
                />
              </div>

              {activeQuotaForm ? (
                <Card>
                  <CardHead
                    title="AI Cost Guardrails & Monthly Quotas"
                    hint="Protect your clinic budget with soft alert thresholds and hard stops"
                  />
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#3F3A3C]">
                        Monthly Token Limit
                      </label>
                      <input
                        type="number"
                        value={activeQuotaForm.monthlyTokenLimit}
                        onChange={(e) =>
                          setQuotaForm({
                            ...activeQuotaForm,
                            monthlyTokenLimit: Number(e.target.value),
                          })
                        }
                        className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#3F3A3C]">
                        Monthly Voice Minutes
                      </label>
                      <input
                        type="number"
                        value={activeQuotaForm.monthlyVoiceMinuteLimit}
                        onChange={(e) =>
                          setQuotaForm({
                            ...activeQuotaForm,
                            monthlyVoiceMinuteLimit: Number(e.target.value),
                          })
                        }
                        className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#3F3A3C]">
                        Soft Alert (%)
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={99}
                        value={activeQuotaForm.softAlertPercent}
                        onChange={(e) =>
                          setQuotaForm({
                            ...activeQuotaForm,
                            softAlertPercent: Number(e.target.value),
                          })
                        }
                        className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="flex items-end">
                      <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#EDE7EA] px-3 py-2 text-xs font-semibold">
                        <input
                          type="checkbox"
                          checked={activeQuotaForm.hardStopEnabled}
                          onChange={(e) =>
                            setQuotaForm({
                              ...activeQuotaForm,
                              hardStopEnabled: e.target.checked,
                            })
                          }
                        />
                        Enforce Hard Stop at 100%
                      </label>
                    </div>
                  </div>
                  <div className="mt-4 flex justify-end">
                    <button
                      type="button"
                      className="co-btn co-btn-primary"
                      disabled={saveQuotasMut.isPending}
                      onClick={() => saveQuotasMut.mutate(activeQuotaForm)}
                    >
                      {saveQuotasMut.isPending ? 'Saving…' : 'Save Quotas'}
                    </button>
                  </div>
                </Card>
              ) : null}

              <Card flush>
                <CardHead title="Usage Breakdown by Provider & Channel" />
                <DataTable
                  rows={usageQuery.data.byProvider}
                  rowKey={(r) => `${r.provider}-${r.channel}`}
                  emptyState={<EmptyState title="No metered AI activity recorded yet" />}
                  columns={[
                    { key: 'provider', header: 'Provider', render: (r) => r.provider },
                    { key: 'channel', header: 'Channel', render: (r) => r.channel },
                    {
                      key: 'requests',
                      header: 'Requests',
                      render: (r) => r.requests.toLocaleString(),
                    },
                    {
                      key: 'tokens',
                      header: 'Tokens',
                      render: (r) => r.totalTokens.toLocaleString(),
                    },
                    {
                      key: 'cost',
                      header: 'Est. Cost',
                      render: (r) => `$${r.estimatedCostUsd.toFixed(4)}`,
                    },
                  ]}
                />
              </Card>
            </>
          )}
        </div>
      ) : null}

      {tab === 'audit' ? (
        <Card flush>
          <CardHead
            title="Security Audit Logs"
            hint="Immutable ledger of sign-ins, role updates, quota edits, and exports"
          >
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="co-btn co-btn-sm"
                disabled={auditPage <= 1}
                onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
              >
                Prev
              </button>
              <span className="text-xs text-[#7D7579]">Page {auditPage}</span>
              <button
                type="button"
                className="co-btn co-btn-sm"
                disabled={(auditQuery.data?.data.length ?? 0) < 25}
                onClick={() => setAuditPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          </CardHead>
          {auditQuery.isLoading ? (
            <Spinner label="Loading security audit trail…" />
          ) : auditQuery.isError ? (
            <div className="p-4">
              <ErrorState
                title="Unable to load security audit logs"
                error={auditQuery.error}
                onRetry={() => void auditQuery.refetch()}
              />
            </div>
          ) : (
            <DataTable
              rows={auditQuery.data?.data ?? []}
              rowKey={(a) => a.id}
              emptyState={<EmptyState title="No security audit entries found" />}
              columns={[
                {
                  key: 'time',
                  header: 'Timestamp',
                  render: (a) => (
                    <span className="text-xs text-[#5A5256]">{datetimeLabel(a.createdAt)}</span>
                  ),
                },
                {
                  key: 'actor',
                  header: 'Actor',
                  render: (a) => (
                    <span className="text-xs font-medium text-[#181617]">
                      {a.actorEmail || 'System'}
                    </span>
                  ),
                },
                {
                  key: 'action',
                  header: 'Action',
                  render: (a) => (
                    <code className="rounded bg-[#FAF7F5] px-2 py-0.5 text-xs text-[#A4285E]">
                      {a.action}
                    </code>
                  ),
                },
                {
                  key: 'resource',
                  header: 'Resource',
                  render: (a) => (
                    <span className="text-xs text-[#7D7579]">
                      {a.resourceType ? `${a.resourceType}#${a.resourceId ?? '—'}` : '—'}
                    </span>
                  ),
                },
                {
                  key: 'ip',
                  header: 'IP',
                  render: (a) => (
                    <span className="font-mono text-xs text-[#7D7579]">{a.ipAddress || '—'}</span>
                  ),
                },
              ]}
            />
          )}
        </Card>
      ) : null}

      {/* Create User Modal */}
      {createUserOpen ? (
        <Modal title="Add Team Member" onClose={() => setCreateUserOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createUserMut.mutate();
            }}
            className="space-y-3"
          >
            <div className="grid grid-cols-2 gap-3">
              <input
                required
                placeholder="First Name"
                value={userForm.firstName}
                onChange={(e) => setUserForm({ ...userForm, firstName: e.target.value })}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              />
              <input
                placeholder="Last Name"
                value={userForm.lastName}
                onChange={(e) => setUserForm({ ...userForm, lastName: e.target.value })}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              />
            </div>
            <input
              required
              type="email"
              placeholder="Email address"
              value={userForm.email}
              onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <input
              required
              type="password"
              minLength={8}
              placeholder="Temporary Password (min 8 chars)"
              value={userForm.password}
              onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                value={userForm.role}
                onChange={(e) => setUserForm({ ...userForm, role: e.target.value as RoleType })}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              >
                <option value="executive">Executive</option>
                <option value="leader">Leader</option>
                <option value="admin">Admin</option>
              </select>
              <select
                value={userForm.branchId}
                onChange={(e) => setUserForm({ ...userForm, branchId: e.target.value })}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              >
                <option value="">All Branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="co-btn" onClick={() => setCreateUserOpen(false)}>
                Cancel
              </button>
              <button
                type="submit"
                className="co-btn co-btn-primary"
                disabled={createUserMut.isPending}
              >
                {createUserMut.isPending ? 'Creating…' : 'Create User'}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {/* Invite User Modal */}
      {inviteOpen ? (
        <Modal title="Send Team Invite" onClose={() => setInviteOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createInviteMut.mutate();
            }}
            className="space-y-3"
          >
            <div className="grid grid-cols-2 gap-3">
              <input
                placeholder="First Name"
                value={inviteForm.firstName}
                onChange={(e) => setInviteForm({ ...inviteForm, firstName: e.target.value })}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              />
              <input
                placeholder="Last Name"
                value={inviteForm.lastName}
                onChange={(e) => setInviteForm({ ...inviteForm, lastName: e.target.value })}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              />
            </div>
            <input
              required
              type="email"
              placeholder="Email address"
              value={inviteForm.email}
              onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                value={inviteForm.role}
                onChange={(e) => setInviteForm({ ...inviteForm, role: e.target.value as RoleType })}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              >
                <option value="executive">Executive</option>
                <option value="leader">Leader</option>
                <option value="admin">Admin</option>
              </select>
              <select
                value={inviteForm.branchId}
                onChange={(e) => setInviteForm({ ...inviteForm, branchId: e.target.value })}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              >
                <option value="">All Branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="co-btn" onClick={() => setInviteOpen(false)}>
                Cancel
              </button>
              <button
                type="submit"
                className="co-btn co-btn-primary"
                disabled={createInviteMut.isPending}
              >
                {createInviteMut.isPending ? 'Generating…' : 'Create Invite Link'}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {/* Create Branch Modal */}
      {branchModalOpen ? (
        <Modal title="Add Clinic Branch" onClose={() => setBranchModalOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createBranchMut.mutate();
            }}
            className="space-y-3"
          >
            <input
              required
              placeholder="Branch Name (e.g. Vadodara Alkapuri)"
              value={branchForm.name}
              onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                required
                placeholder="Branch Code (e.g. alkapuri)"
                value={branchForm.code}
                onChange={(e) => setBranchForm({ ...branchForm, code: e.target.value })}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              />
              <input
                placeholder="City"
                value={branchForm.city}
                onChange={(e) => setBranchForm({ ...branchForm, city: e.target.value })}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              />
            </div>
            <input
              placeholder="Phone"
              value={branchForm.phone}
              onChange={(e) => setBranchForm({ ...branchForm, phone: e.target.value })}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <input
              placeholder="Address"
              value={branchForm.address}
              onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="co-btn" onClick={() => setBranchModalOpen(false)}>
                Cancel
              </button>
              <button
                type="submit"
                className="co-btn co-btn-primary"
                disabled={createBranchMut.isPending}
              >
                {createBranchMut.isPending ? 'Saving…' : 'Add Branch'}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {/* Reset Password Modal */}
      {resetTarget ? (
        <Modal
          title={`Reset Password — ${resetTarget.firstName} ${resetTarget.lastName}`}
          onClose={() => {
            setResetTarget(null);
            setResetPassword('');
          }}
          width={440}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              resetPwdMut.mutate();
            }}
            className="space-y-4"
          >
            <p className="text-xs text-[#7D7579]">
              Setting a new password immediately signs out active sessions for{' '}
              <strong>{resetTarget.email}</strong>.
            </p>
            <input
              required
              minLength={8}
              type="password"
              placeholder="New Password (min 8 characters)"
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="co-btn"
                onClick={() => {
                  setResetTarget(null);
                  setResetPassword('');
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="co-btn co-btn-primary"
                disabled={resetPwdMut.isPending}
              >
                {resetPwdMut.isPending ? 'Updating…' : 'Reset Password'}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
