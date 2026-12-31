'use client';

import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pause, PhoneOutgoing, Play, Plus, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import {
  Card,
  CardHead,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  KpiCard,
  Modal,
  PageHead,
  Spinner,
  StatusChip,
} from '@/components/common';
import { useAuth } from '@/contexts/AuthContext';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { datetimeLabel } from '@/lib/utils';

interface BulkCampaign {
  id: number;
  name: string;
  enabled: boolean;
  status: string;
  maxAttempts: number;
  retryDelayMin: number;
  gapSeconds: number;
  total: number;
  createdAt: string;
}

interface BulkContactRow {
  id: number;
  name: string | null;
  phoneE164: string | null;
  phone10: string | null;
  status: string;
  attempts: number;
  lastSummary: string | null;
  lastAttemptAt: string | null;
}

export default function BulkCallingPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const isManager = user?.role === 'admin' || user?.role === 'leader';

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BulkCampaign | null>(null);

  const [name, setName] = useState('');
  const [maxAttempts, setMaxAttempts] = useState(2);
  const [gapSeconds, setGapSeconds] = useState(20);
  const [contactsText, setContactsText] = useState('');

  const campaignsQuery = useQuery({
    queryKey: ['bulk-calling', 'list'],
    queryFn: () => apiClient.get<BulkCampaign[]>('/bulk-calling?limit=50'),
    staleTime: 30_000,
  });

  useEffect(() => {
    const first = campaignsQuery.data?.[0];
    if (selectedId === null && first) {
      setSelectedId(first.id);
    }
  }, [campaignsQuery.data, selectedId]);

  const contactsQuery = useQuery({
    queryKey: ['bulk-calling', 'contacts', selectedId],
    queryFn: () => apiClient.get<BulkContactRow[]>(`/bulk-calling/${selectedId}/contacts?limit=100`),
    enabled: selectedId !== null,
    staleTime: 30_000,
  });

  const createMut = useMutation({
    mutationFn: () => {
      const parsed = contactsText
        .split(/\n+/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [rawPhone, rawName] = line.split(',').map((s) => s.trim());
          return {
            phone: rawPhone,
            name: rawName || 'Lead',
          };
        });
      if (parsed.length === 0) {
        throw new Error('Add at least one phone number');
      }
      return apiClient.post<{
        campaign: BulkCampaign;
        skippedDndCount: number;
        callableCount: number;
      }>('/bulk-calling', {
        name: name.trim(),
        maxAttempts,
        gapSeconds,
        contacts: parsed,
      });
    },
    onSuccess: (res) => {
      toast.success(
        `Campaign created: ${res.callableCount} callable, ${res.skippedDndCount} suppressed by DND`,
      );
      setCreateOpen(false);
      setName('');
      setContactsText('');
      setSelectedId(res.campaign.id);
      void queryClient.invalidateQueries({ queryKey: ['bulk-calling'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to create campaign');
    },
  });

  const toggleMut = useMutation({
    mutationFn: ({ id, enabled }: { id: number; enabled: boolean }) =>
      apiClient.post(`/bulk-calling/${id}/toggle`, { enabled }),
    onSuccess: (_, vars) => {
      toast.success(vars.enabled ? 'Bulk campaign started' : 'Bulk campaign paused');
      void queryClient.invalidateQueries({ queryKey: ['bulk-calling'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to toggle campaign');
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: number) => apiClient.delete(`/bulk-calling/${id}`),
    onSuccess: () => {
      toast.success('Campaign deleted');
      setDeleteTarget(null);
      setSelectedId(null);
      void queryClient.invalidateQueries({ queryKey: ['bulk-calling'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to delete campaign');
    },
  });

  const campaigns = campaignsQuery.data ?? [];
  const activeCampaign = campaigns.find((c) => c.id === selectedId) ?? null;
  const contactsRows = contactsQuery.data ?? [];

  return (
    <div className="clinic-os space-y-5">
      <PageHead
        title="Bulk AI Calling Campaigns"
        subtitle="Automated Sarvam voice outreach queues with pre-enrollment DND & consent screening"
      >
        <button
          type="button"
          className="co-btn co-btn-primary"
          onClick={() => setCreateOpen(true)}
        >
          <Plus className="h-4 w-4" />
          New Campaign
        </button>
      </PageHead>

      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Total Campaigns" value={campaigns.length} icon={PhoneOutgoing} />
        <KpiCard
          label="Active Queues"
          value={campaigns.filter((c) => c.enabled).length}
          icon={Play}
        />
        <KpiCard
          label="Total Enrolled Contacts"
          value={campaigns.reduce((s, c) => s + (c.total || 0), 0)}
          icon={Users}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
        <Card flush>
          <CardHead title="Campaigns" />
          {campaignsQuery.isLoading ? (
            <Spinner label="Loading bulk campaigns…" />
          ) : campaignsQuery.isError ? (
            <div className="p-4">
              <ErrorState
                title="Unable to load bulk campaigns"
                error={campaignsQuery.error}
                onRetry={() => void campaignsQuery.refetch()}
              />
            </div>
          ) : campaigns.length === 0 ? (
            <EmptyState title="No bulk calling campaigns created yet" />
          ) : (
            <div className="divide-y divide-[#F5EFF2]">
              {campaigns.map((camp) => (
                <div
                  key={camp.id}
                  onClick={() => setSelectedId(camp.id)}
                  className={`cursor-pointer px-4 py-3.5 transition-colors ${
                    camp.id === selectedId ? 'bg-[#FDF3F8]' : 'hover:bg-[#FAF7F5]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="truncate text-sm font-bold text-[#181617]">{camp.name}</div>
                    <StatusChip status={camp.enabled ? 'active' : camp.status} />
                  </div>
                  <div className="mt-1 text-xs text-[#7D7579]">
                    {camp.total} contacts · Max {camp.maxAttempts} attempts · {camp.gapSeconds}s gap
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card flush>
          {!activeCampaign ? (
            <div className="p-6">
              <EmptyState title="Select a bulk campaign to view enrolled contacts & status" />
            </div>
          ) : (
            <>
              <CardHead
                title={activeCampaign.name}
                hint={`Created ${datetimeLabel(activeCampaign.createdAt)}`}
              >
                {isManager ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className={`co-btn co-btn-sm ${
                        activeCampaign.enabled ? '' : 'co-btn-primary'
                      }`}
                      disabled={toggleMut.isPending}
                      onClick={() =>
                        toggleMut.mutate({
                          id: activeCampaign.id,
                          enabled: !activeCampaign.enabled,
                        })
                      }
                    >
                      {activeCampaign.enabled ? (
                        <>
                          <Pause className="h-3.5 w-3.5" /> Pause
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" /> Start
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      className="co-btn co-btn-sm"
                      onClick={() => setDeleteTarget(activeCampaign)}
                      aria-label="Delete campaign"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-red-600" />
                    </button>
                  </div>
                ) : null}
              </CardHead>

              {contactsQuery.isLoading ? (
                <Spinner label="Loading enrolled contacts…" />
              ) : contactsQuery.isError ? (
                <div className="p-4">
                  <ErrorState
                    title="Unable to load campaign contacts"
                    error={contactsQuery.error}
                    onRetry={() => void contactsQuery.refetch()}
                  />
                </div>
              ) : (
                <DataTable
                  rows={contactsRows}
                  rowKey={(r) => r.id}
                  emptyState={<EmptyState title="No contacts in this campaign" />}
                  columns={[
                    {
                      key: 'name',
                      header: 'Contact',
                      render: (r) => (
                        <div>
                          <div className="font-semibold text-[#181617]">{r.name || 'Lead'}</div>
                          <div className="text-xs text-[#7D7579]">
                            {r.phoneE164 || r.phone10 || '—'}
                          </div>
                        </div>
                      ),
                    },
                    {
                      key: 'attempts',
                      header: 'Attempts',
                      render: (r) => r.attempts,
                    },
                    {
                      key: 'status',
                      header: 'Status',
                      render: (r) => <StatusChip status={r.status} />,
                    },
                    {
                      key: 'summary',
                      header: 'Notes',
                      render: (r) => (
                        <span className="line-clamp-1 text-xs text-[#5A5256]">
                          {r.lastSummary || '—'}
                        </span>
                      ),
                    },
                  ]}
                />
              )}
            </>
          )}
        </Card>
      </div>

      {createOpen ? (
        <Modal title="Create Bulk Calling Campaign" onClose={() => setCreateOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMut.mutate();
            }}
            className="space-y-4"
          >
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#3F3A3C]">
                Campaign Name
              </label>
              <input
                required
                placeholder="Laser Hair Follow-up Batch"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#3F3A3C]">
                  Max Attempts
                </label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={maxAttempts}
                  onChange={(e) => setMaxAttempts(Number(e.target.value))}
                  className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#3F3A3C]">
                  Pacing Gap (seconds)
                </label>
                <input
                  type="number"
                  min={5}
                  max={3600}
                  value={gapSeconds}
                  onChange={(e) => setGapSeconds(Number(e.target.value))}
                  className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#3F3A3C]">
                Contacts (one per line: <code>phone, name</code>)
              </label>
              <textarea
                rows={5}
                required
                placeholder={'+919876543210, Riya Patel\n+919876500001, Ananya Shah'}
                value={contactsText}
                onChange={(e) => setContactsText(e.target.value)}
                className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 font-mono text-xs"
              />
              <p className="mt-1 text-[11px] text-[#7D7579]">
                Contacts with active Do-Not-Disturb or Voice Opt-Out are automatically skipped at
                enrollment.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="co-btn" onClick={() => setCreateOpen(false)}>
                Cancel
              </button>
              <button
                type="submit"
                className="co-btn co-btn-primary"
                disabled={createMut.isPending}
              >
                {createMut.isPending ? 'Creating…' : 'Create Campaign'}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          title={`Delete "${deleteTarget.name}"?`}
          description="This permanently removes the campaign and its call attempt history."
          confirmLabel="Delete Campaign"
          loading={deleteMut.isPending}
          onConfirm={() => deleteMut.mutate(deleteTarget.id)}
          onCancel={() => setDeleteTarget(null)}
        />
      ) : null}
    </div>
  );
}
