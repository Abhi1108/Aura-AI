'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BellOff,
  ExternalLink,
  HeartPulse,
  Layers,
  ListPlus,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Avatar,
  Card,
  ConfirmDialog,
  EmptyState,
  FilterBar,
  KpiCard,
  PageHead,
  PillTabs,
  Spinner,
} from '@/components/common';
import { useAuthUser } from '@/contexts/AuthContext';
import { useBranch } from '@/contexts/BranchContext';
import { apiClient } from '@/lib/api-client';
import { dateLabel, money } from '@/lib/utils';
import { ContactListsPanel, SaveToListModal } from './_components/ContactListsPanel';
import { CreateLeadModal } from './_components/CreateLeadModal';
import {
  LEAD_PIPELINE_STAGES,
  STAGE_DOT_COLORS,
  contactDisplayName,
  formatPhoneDisplay,
  getStageChipStyle,
  isPatientContact,
  isPlaceholderEmail,
  type ContactDto,
  type ContactType,
  type OrgUserOption,
} from './_components/types';

type LeadsViewTab = 'contacts' | 'lists';

const PAGE_SIZE = 25;

export default function LeadsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const authUser = useAuthUser();
  const { branches, selectedBranchId, selectedBranch, setSelectedBranch } = useBranch();

  const isAdmin = authUser?.role === 'admin';
  const canDelete = authUser?.role === 'admin' || authUser?.role === 'leader';

  const [viewTab, setViewTab] = useState<LeadsViewTab>('contacts');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<ContactType | 'all'>('all');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showSaveListModal, setShowSaveListModal] = useState(false);
  const [convertTarget, setConvertTarget] = useState<ContactDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ContactDto | null>(null);
  const [bulkOwnerId, setBulkOwnerId] = useState<string>('');
  const [bulkStage, setBulkStage] = useState<string>('');

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(1);
    setSelectedIds([]);
  }, [stageFilter, typeFilter, selectedBranchId]);

  const contactsQuery = useQuery({
    queryKey: [
      'contacts',
      'directory',
      {
        page,
        limit: PAGE_SIZE,
        search: debouncedSearch,
        pipelineStage: stageFilter === 'all' ? '' : stageFilter,
        contactType: typeFilter === 'all' ? '' : typeFilter,
        branchId: selectedBranchId ?? '',
      },
    ],
    staleTime: 30_000,
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_SIZE),
      });
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (stageFilter !== 'all') params.set('pipelineStage', stageFilter);
      if (typeFilter !== 'all') params.set('contactType', typeFilter);
      if (selectedBranchId) params.set('branchId', String(selectedBranchId));
      return apiClient.getWithMeta<ContactDto[]>(`/contacts?${params.toString()}`);
    },
  });

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', 'for-leads'],
    enabled: isAdmin,
    staleTime: 60_000,
    queryFn: () => apiClient.get<OrgUserOption[]>('/admin/users'),
  });

  const branchNameById = useMemo(
    () => new Map(branches.map((b) => [b.id, b.name])),
    [branches],
  );

  const userNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const u of usersQuery.data ?? []) {
      const name = [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.email;
      map.set(u.id, name);
    }
    if (authUser) {
      const selfName =
        [authUser.firstName, authUser.lastName].filter(Boolean).join(' ').trim() || authUser.email;
      map.set(authUser.id, selfName);
    }
    return map;
  }, [usersQuery.data, authUser]);

  const contacts = contactsQuery.data?.data ?? [];
  const total = contactsQuery.data?.meta?.total ?? contacts.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const bulkUpdateMutation = useMutation({
    mutationFn: (updates: {
      pipelineStage?: string;
      assignedUserId?: number | null;
      doNotCall?: boolean;
    }) =>
      apiClient.post<{ updatedCount: number; ids: number[] }>('/contacts/bulk-update', {
        ids: selectedIds,
        updates,
      }),
    onSuccess: (res) => {
      toast.success(`Updated ${res.updatedCount} contact(s)`);
      setSelectedIds([]);
      setBulkStage('');
      setBulkOwnerId('');
      void queryClient.invalidateQueries({ queryKey: ['contacts'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Bulk update failed');
    },
  });

  const inlineStageMutation = useMutation({
    mutationFn: ({ id, pipelineStage }: { id: number; pipelineStage: string }) =>
      apiClient.patch<ContactDto>(`/contacts/${id}`, { pipelineStage }),
    onSuccess: () => {
      toast.success('Pipeline stage updated');
      void queryClient.invalidateQueries({ queryKey: ['contacts'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to update stage');
    },
  });

  const convertMutation = useMutation({
    mutationFn: (contact: ContactDto) =>
      apiClient.post<ContactDto>(`/contacts/${contact.id}/convert-to-patient`, {
        contactType: 'patient',
        pipelineStage: 'Stage 1: Discover',
      }),
    onSuccess: (updated) => {
      toast.success(`${contactDisplayName(updated)} converted to Clinic Patient`);
      setConvertTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['contacts'] });
      void queryClient.invalidateQueries({ queryKey: ['clinic'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Conversion failed');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiClient.delete(`/contacts/${id}`),
    onSuccess: () => {
      toast.success('Contact deleted');
      setDeleteTarget(null);
      setSelectedIds((prev) => prev.filter((x) => x !== deleteTarget?.id));
      void queryClient.invalidateQueries({ queryKey: ['contacts'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Could not delete contact');
    },
  });

  const pageIds = contacts.map((c) => c.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));

  const toggleSelectPage = () => {
    if (allPageSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedIds((prev) => [...new Set([...prev, ...pageIds])]);
    }
  };

  const toggleRow = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const dncOnPage = contacts.filter((c) => c.doNotCall).length;
  const patientsOnPage = contacts.filter((c) => isPatientContact(c)).length;
  const pipelineValueOnPage = contacts.reduce(
    (sum, c) => sum + (Number(c.dealValue) || 0),
    0,
  );

  return (
    <div className="clinic-os">
      <PageHead
        title="Leads & Pipeline"
        subtitle={
          selectedBranch
            ? `${selectedBranch} · Unified Aura CRM contacts, pipeline stages & DND registry`
            : 'All Branches · Unified Aura CRM contacts, pipeline stages & DND registry'
        }
      >
        <button
          type="button"
          className="co-btn co-btn-sm"
          onClick={() => void contactsQuery.refetch()}
          disabled={contactsQuery.isFetching}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${contactsQuery.isFetching ? 'animate-spin' : ''}`} />
          Refresh
        </button>
        <button
          type="button"
          className="co-btn co-btn-primary co-btn-sm"
          onClick={() => setShowCreateModal(true)}
        >
          <Plus className="h-4 w-4" />
          Add Lead
        </button>
      </PageHead>

      <div className="co-kpis co-rise-1">
        <KpiCard
          label="Matching Contacts"
          value={total.toLocaleString()}
          foot={selectedBranch ? `Filtered to ${selectedBranch}` : 'Across all clinic branches'}
          icon={Users}
        />
        <KpiCard
          label="Patients (Page)"
          value={patientsOnPage}
          foot="Converted clinic patients on current page"
          icon={HeartPulse}
        />
        <KpiCard
          label="Pipeline Value (Page)"
          value={money(pipelineValueOnPage)}
          foot="Estimated deal value on current page"
          icon={Layers}
        />
        <KpiCard
          label="DND / DNC (Page)"
          value={dncOnPage}
          foot="Contacts blocked from voice outreach"
          icon={BellOff}
          color="#B91C1C"
          bg="#FEE2E2"
          border="#FECACA"
        />
      </div>

      <PillTabs
        value={viewTab}
        onChange={setViewTab}
        items={[
          {
            value: 'contacts',
            label: 'All Contacts',
            icon: <Users className="h-3.5 w-3.5" />,
            badge: total,
          },
          {
            value: 'lists',
            label: 'Contact Lists',
            icon: <ListPlus className="h-3.5 w-3.5" />,
          },
        ]}
      />

      {viewTab === 'lists' ? (
        <ContactListsPanel />
      ) : (
        <Card flush rise="co-rise-2">
          <div className="space-y-3 border-b border-[#F3D9E5] p-4">
            <FilterBar
              search={search}
              onSearchChange={setSearch}
              placeholder="Search name, phone, email, company, concern…"
            >
              <select
                aria-label="Filter by contact type"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as ContactType | 'all')}
                className="co-input w-auto min-w-[140px]"
                style={{ width: 'auto' }}
              >
                <option value="all">All Types</option>
                <option value="lead">Leads Only</option>
                <option value="patient">Patients Only</option>
                <option value="both">Both (Lead &amp; Patient)</option>
              </select>

              <select
                aria-label="Filter by branch"
                value={selectedBranch}
                onChange={(e) => setSelectedBranch(e.target.value)}
                className="co-input w-auto min-w-[170px]"
                style={{ width: 'auto' }}
              >
                <option value="">All Branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.name}>
                    {b.name}
                  </option>
                ))}
              </select>

              {(search || stageFilter !== 'all' || typeFilter !== 'all' || selectedBranch) && (
                <button
                  type="button"
                  className="co-btn co-btn-sm"
                  onClick={() => {
                    setSearch('');
                    setDebouncedSearch('');
                    setStageFilter('all');
                    setTypeFilter('all');
                    setSelectedBranch('');
                  }}
                >
                  Clear filters
                </button>
              )}
            </FilterBar>

            <div className="co-pill-tabs" role="tablist" aria-label="Pipeline Stage Filter">
              {(['all', ...LEAD_PIPELINE_STAGES] as const).map((stage) => {
                const active = stageFilter === stage;
                const dot = STAGE_DOT_COLORS[stage] ?? '#9CA3AF';
                return (
                  <button
                    key={stage}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStageFilter(stage)}
                    className={`co-pill-tab ${active ? 'active' : ''}`}
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ background: active ? '#FFFFFF' : dot }}
                    />
                    <span>{stage === 'all' ? 'All Stages' : stage}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {selectedIds.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2.5 border-b border-[#F3D9E5] bg-[#FDF3F8] px-4 py-2.5">
              <span className="text-xs font-bold text-[#A4285E]">
                {selectedIds.length} selected
              </span>

              <select
                aria-label="Bulk update stage"
                value={bulkStage}
                onChange={(e) => {
                  const next = e.target.value;
                  setBulkStage(next);
                  if (next) bulkUpdateMutation.mutate({ pipelineStage: next });
                }}
                disabled={bulkUpdateMutation.isPending}
                className="co-input h-8 text-xs"
                style={{ width: 'auto', height: 32 }}
              >
                <option value="">Move to Stage…</option>
                {LEAD_PIPELINE_STAGES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <select
                aria-label="Bulk assign owner"
                value={bulkOwnerId}
                onChange={(e) => {
                  const val = e.target.value;
                  setBulkOwnerId(val);
                  if (!val) return;
                  if (val === 'unassign') {
                    bulkUpdateMutation.mutate({ assignedUserId: null });
                  } else {
                    bulkUpdateMutation.mutate({ assignedUserId: Number(val) });
                  }
                }}
                disabled={bulkUpdateMutation.isPending}
                className="co-input h-8 text-xs"
                style={{ width: 'auto', height: 32 }}
              >
                <option value="">Assign Owner…</option>
                {authUser ? (
                  <option value={String(authUser.id)}>Assign to Me</option>
                ) : null}
                {(usersQuery.data ?? [])
                  .filter((u) => u.id !== authUser?.id)
                  .map((u) => (
                    <option key={u.id} value={String(u.id)}>
                      {[u.firstName, u.lastName].filter(Boolean).join(' ') || u.email}
                    </option>
                  ))}
                <option value="unassign">— Unassign —</option>
              </select>

              <button
                type="button"
                className="co-btn co-btn-sm"
                disabled={bulkUpdateMutation.isPending}
                onClick={() => bulkUpdateMutation.mutate({ doNotCall: true })}
              >
                <BellOff className="h-3.5 w-3.5 text-red-600" />
                Mark DND
              </button>

              <button
                type="button"
                className="co-btn co-btn-sm"
                onClick={() => setShowSaveListModal(true)}
              >
                <ListPlus className="h-3.5 w-3.5 text-[#A4285E]" />
                Save to List
              </button>

              <button
                type="button"
                className="ml-auto text-xs font-semibold text-slate-500 hover:text-slate-800"
                onClick={() => setSelectedIds([])}
              >
                Clear
              </button>
            </div>
          ) : null}

          {contactsQuery.isLoading ? (
            <div className="p-6">
              <Spinner label="Loading leads & contacts…" />
            </div>
          ) : contactsQuery.isError ? (
            <div className="p-6">
              <EmptyState title="Could not load contacts">
                <p className="co-sm co-mut mt-1">
                  {contactsQuery.error instanceof Error
                    ? contactsQuery.error.message
                    : 'Failed to fetch contacts'}
                </p>
                <button
                  type="button"
                  className="co-btn co-btn-primary co-btn-sm mt-3"
                  onClick={() => void contactsQuery.refetch()}
                >
                  Retry
                </button>
              </EmptyState>
            </div>
          ) : contacts.length === 0 ? (
            <div className="p-6">
              <EmptyState title="No contacts match your filters">
                <p className="co-sm co-mut mt-1">
                  Try clearing search or stage filters, or add a new lead.
                </p>
                <button
                  type="button"
                  className="co-btn co-btn-primary co-btn-sm mt-3"
                  onClick={() => setShowCreateModal(true)}
                >
                  <Plus className="h-3.5 w-3.5" /> Add Lead
                </button>
              </EmptyState>
            </div>
          ) : (
            <>
              <div className="co-table-wrap">
                <table className="co-table co-table-wide">
                  <thead>
                    <tr>
                      <th style={{ width: 42 }}>
                        <input
                          type="checkbox"
                          checked={allPageSelected}
                          onChange={toggleSelectPage}
                          aria-label="Select all contacts on page"
                          className="h-4 w-4 cursor-pointer rounded accent-[#A4285E]"
                        />
                      </th>
                      <th>Contact</th>
                      <th>Phone / WhatsApp</th>
                      <th>Pipeline Stage</th>
                      <th>Type</th>
                      <th>Concern / Company</th>
                      <th>Branch &amp; Owner</th>
                      <th>Consent / DND</th>
                      <th>Added</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {contacts.map((lead) => {
                      const fullName = contactDisplayName(lead);
                      const cleanEmail = !isPlaceholderEmail(lead.email) ? lead.email : null;
                      const displayPhone = formatPhoneDisplay(lead.phone || lead.whatsapp);
                      const stageStyle = getStageChipStyle(lead.pipelineStage);
                      const branchLabel = lead.branchId
                        ? branchNameById.get(lead.branchId) ?? `Branch #${lead.branchId}`
                        : 'Unassigned';
                      const ownerLabel = lead.assignedUserId
                        ? userNameById.get(lead.assignedUserId) ?? `Rep #${lead.assignedUserId}`
                        : 'Unassigned';
                      const converted = isPatientContact(lead);

                      return (
                        <tr
                          key={lead.id}
                          className="cursor-pointer"
                          onClick={() => router.push(`/leads/${lead.id}`)}
                        >
                          <td onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(lead.id)}
                              onChange={() => toggleRow(lead.id)}
                              aria-label={`Select ${fullName}`}
                              className="h-4 w-4 cursor-pointer rounded accent-[#A4285E]"
                            />
                          </td>

                          <td>
                            <div className="co-row" style={{ flexWrap: 'nowrap' }}>
                              <Avatar first={lead.firstName} last={lead.lastName} />
                              <div className="min-w-0">
                                <div className="co-strong truncate hover:text-[#A4285E]">
                                  {fullName}
                                </div>
                                <div className="co-xs co-mut truncate">
                                  {cleanEmail || lead.source || 'No email'}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td>
                            <div className="font-mono text-xs text-slate-800">
                              {displayPhone || '—'}
                            </div>
                          </td>

                          <td onClick={(e) => e.stopPropagation()}>
                            <select
                              aria-label={`Stage for ${fullName}`}
                              value={
                                LEAD_PIPELINE_STAGES.includes(
                                  lead.pipelineStage as (typeof LEAD_PIPELINE_STAGES)[number],
                                )
                                  ? lead.pipelineStage
                                  : ''
                              }
                              onChange={(e) => {
                                if (e.target.value) {
                                  inlineStageMutation.mutate({
                                    id: lead.id,
                                    pipelineStage: e.target.value,
                                  });
                                }
                              }}
                              className="co-select-compact"
                              style={{
                                width: 'auto',
                                height: 28,
                                borderRadius: 9999,
                                padding: '0 26px 0 11px',
                                fontSize: 11.5,
                                fontWeight: 600,
                                backgroundColor: stageStyle.bg,
                                color: stageStyle.color,
                                borderColor: stageStyle.border,
                              }}
                            >
                              {!LEAD_PIPELINE_STAGES.includes(
                                lead.pipelineStage as (typeof LEAD_PIPELINE_STAGES)[number],
                              ) ? (
                                <option value="">{lead.pipelineStage}</option>
                              ) : null}
                              {LEAD_PIPELINE_STAGES.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td>
                            <span
                              className={`co-chip capitalize ${
                                converted ? 'co-c-p' : 'co-c-n'
                              }`}
                            >
                              {lead.contactType}
                            </span>
                          </td>

                          <td>
                            <div className="max-w-[180px] truncate text-xs font-medium text-slate-800">
                              {lead.concern || lead.company || '—'}
                            </div>
                            {Number(lead.dealValue) > 0 ? (
                              <div className="text-[11px] text-slate-500">
                                {money(lead.dealValue)}
                              </div>
                            ) : null}
                          </td>

                          <td>
                            <div className="text-xs font-medium text-slate-800">{branchLabel}</div>
                            <div className="flex items-center gap-1 text-[11px] text-slate-500">
                              <UserCheck className="h-3 w-3" />
                              <span className="truncate">{ownerLabel}</span>
                            </div>
                          </td>

                          <td>
                            {lead.doNotCall ? (
                              <span className="co-chip co-c-r">
                                <BellOff className="h-3 w-3" /> DND / DNC
                              </span>
                            ) : (
                              <span className="co-chip co-c-g">
                                <ShieldCheck className="h-3 w-3" /> Reachable
                              </span>
                            )}
                          </td>

                          <td className="co-xs co-mut whitespace-nowrap">
                            {dateLabel(lead.createdAt)}
                          </td>

                          <td onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                disabled={converted}
                                onClick={() => setConvertTarget(lead)}
                                title={
                                  converted
                                    ? 'Already converted to Patient'
                                    : 'Convert to Clinic Patient'
                                }
                                className={`co-btn co-btn-sm co-btn-ghost ${
                                  converted
                                    ? 'opacity-45 cursor-not-allowed text-emerald-700'
                                    : 'text-[#A4285E]'
                                }`}
                                style={{ padding: '0 8px' }}
                              >
                                <HeartPulse className="h-3.5 w-3.5" />
                                {converted ? 'Patient' : 'Convert'}
                              </button>
                              <Link
                                href={`/leads/${lead.id}`}
                                className="co-btn co-btn-sm co-btn-ghost"
                                style={{ padding: '0 8px' }}
                                title="Open Lead Detail"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </Link>
                              {canDelete ? (
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(lead)}
                                  className="co-btn co-btn-sm co-btn-ghost text-red-600"
                                  style={{ padding: '0 8px' }}
                                  title="Delete Contact"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F3D9E5] px-4 py-3 text-xs text-slate-500">
                <span>
                  Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} of{' '}
                  {total.toLocaleString()} contacts
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    className="co-btn co-btn-sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Prev
                  </button>
                  <span className="px-2 font-semibold text-slate-700">
                    Page {page} of {totalPages}
                  </span>
                  <button
                    type="button"
                    className="co-btn co-btn-sm"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </Card>
      )}

      <CreateLeadModal open={showCreateModal} onClose={() => setShowCreateModal(false)} />

      {showSaveListModal ? (
        <SaveToListModal
          selectedIds={selectedIds}
          onClose={() => setShowSaveListModal(false)}
          onSuccess={() => setSelectedIds([])}
        />
      ) : null}

      {convertTarget ? (
        <ConfirmDialog
          title="Convert Lead to Patient"
          description={`Convert ${contactDisplayName(convertTarget)} into a registered clinic patient? They will move into Stage 1: Discover and appear in the Clinic Patients directory.`}
          confirmLabel="Convert to Patient"
          loading={convertMutation.isPending}
          onConfirm={() => convertMutation.mutate(convertTarget)}
          onCancel={() => setConvertTarget(null)}
        />
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          title="Delete Contact"
          description={`Permanently delete ${contactDisplayName(deleteTarget)} and their associated notes, packages, and history?`}
          confirmLabel="Delete Contact"
          loading={deleteMutation.isPending}
          onConfirm={() => deleteMutation.mutate(deleteTarget.id)}
          onCancel={() => setDeleteTarget(null)}
        />
      ) : null}
    </div>
  );
}
