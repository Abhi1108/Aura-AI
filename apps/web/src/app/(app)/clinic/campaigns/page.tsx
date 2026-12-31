'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Target } from 'lucide-react';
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
  Spinner,
  StatusChip,
} from '@/components/common';
import { ApiClientError, apiClient } from '@/lib/api-client';

interface CampaignRow {
  id: number;
  name: string;
  channel: string;
  icpName: string | null;
  status: string;
  contactedCount: number;
  responseRate: string;
}

export default function ClinicCampaignsPage() {
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [channel, setChannel] = useState('whatsapp');
  const [icpName, setIcpName] = useState('');

  const query = useQuery({
    queryKey: ['campaigns'],
    queryFn: () => apiClient.get<CampaignRow[]>('/campaigns'),
    staleTime: 30_000,
  });

  const createMut = useMutation({
    mutationFn: () => apiClient.post('/campaigns', { name, channel, icpName: icpName || null }),
    onSuccess: () => {
      toast.success('Campaign created');
      setModalOpen(false);
      setName('');
      setIcpName('');
      void queryClient.invalidateQueries({ queryKey: ['campaigns'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to create campaign');
    },
  });

  const toggleStatusMut = useMutation({
    mutationFn: (c: CampaignRow) =>
      apiClient.patch(`/campaigns/${c.id}`, {
        status: c.status.toLowerCase() === 'active' ? 'Paused' : 'Active',
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['campaigns'] }),
  });

  const rows = query.data ?? [];

  return (
    <div className="clinic-os space-y-5">
      <PageHead
        title="Clinic Outreach Campaigns"
        subtitle="Manage multi-channel seasonal promotions, laser offers, and Skinnonest partner drives"
      >
        <button
          type="button"
          className="co-btn co-btn-primary"
          onClick={() => setModalOpen(true)}
        >
          <Plus className="h-4 w-4" />
          New Campaign
        </button>
      </PageHead>

      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Total Campaigns" value={rows.length} icon={Target} />
        <KpiCard
          label="Active Campaigns"
          value={rows.filter((c) => c.status.toLowerCase() === 'active').length}
        />
        <KpiCard
          label="Contacts Reached"
          value={rows.reduce((sum, c) => sum + (c.contactedCount || 0), 0).toLocaleString()}
        />
      </div>

      <Card flush>
        <CardHead title="Campaign Roster" />
        {query.isLoading ? (
          <Spinner label="Loading campaigns…" />
        ) : query.isError ? (
          <div className="p-4">
            <ErrorState
              title="Unable to load campaigns"
              error={query.error}
              onRetry={() => void query.refetch()}
            />
          </div>
        ) : (
          <DataTable
            rows={rows}
            rowKey={(c) => c.id}
            emptyState={<EmptyState title="No campaigns created yet" />}
            columns={[
              {
                key: 'name',
                header: 'Campaign',
                render: (c) => (
                  <div>
                    <div className="font-semibold text-[#181617]">{c.name}</div>
                    {c.icpName ? <div className="text-xs text-[#7D7579]">ICP: {c.icpName}</div> : null}
                  </div>
                ),
              },
              { key: 'channel', header: 'Channel', render: (c) => c.channel.toUpperCase() },
              { key: 'contacted', header: 'Contacted', render: (c) => c.contactedCount },
              { key: 'rate', header: 'Response Rate', render: (c) => c.responseRate },
              {
                key: 'status',
                header: 'Status',
                render: (c) => <StatusChip status={c.status} />,
              },
              {
                key: 'toggle',
                header: '',
                render: (c) => (
                  <button
                    type="button"
                    className="co-btn co-btn-sm"
                    onClick={() => toggleStatusMut.mutate(c)}
                  >
                    {c.status.toLowerCase() === 'active' ? 'Pause' : 'Resume'}
                  </button>
                ),
              },
            ]}
          />
        )}
      </Card>

      {modalOpen ? (
        <Modal title="Create Clinic Campaign" onClose={() => setModalOpen(false)} width={460}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMut.mutate();
            }}
            className="space-y-3"
          >
            <input
              required
              placeholder="Campaign Title"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            >
              <option value="whatsapp">WhatsApp</option>
              <option value="email">Email</option>
              <option value="voice">Voice / Sarvam AI</option>
            </select>
            <input
              placeholder="Target Audience / ICP (optional)"
              value={icpName}
              onChange={(e) => setIcpName(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="co-btn" onClick={() => setModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="co-btn co-btn-primary" disabled={createMut.isPending}>
                Launch Campaign
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
