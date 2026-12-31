'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
  Card,
  CardHead,
  DataTable,
  EmptyState,
  ErrorState,
  Modal,
  PageHead,
  Spinner,
  StatusChip,
} from '@/components/common';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { datetimeLabel, money } from '@/lib/utils';

interface ProposalRow {
  id: number;
  contactId: number;
  title: string;
  investment: number;
  roiEstimate: number;
  status: string;
  services: string[] | null;
  createdAt: string;
}

interface ContactOption {
  id: number;
  firstName: string;
  lastName: string;
  company: string | null;
}

export default function ProposalsPage() {
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [contactId, setContactId] = useState('');
  const [title, setTitle] = useState('');
  const [investment, setInvestment] = useState(25000);
  const [roiEstimate, setRoiEstimate] = useState(0);
  const [servicesText, setServicesText] = useState('');
  const [body, setBody] = useState('');

  const proposalsQuery = useQuery({
    queryKey: ['proposals'],
    queryFn: () => apiClient.get<ProposalRow[]>('/proposals'),
    staleTime: 30_000,
  });

  const contactsQuery = useQuery({
    queryKey: ['contacts', 'picker'],
    queryFn: () => apiClient.get<ContactOption[]>('/contacts?limit=100'),
    staleTime: 60_000,
  });

  const createMut = useMutation({
    mutationFn: () =>
      apiClient.post('/proposals', {
        contactId: Number(contactId),
        title,
        investment,
        roiEstimate,
        services: servicesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        body: body || null,
      }),
    onSuccess: () => {
      toast.success('Proposal created');
      setModalOpen(false);
      setTitle('');
      setBody('');
      void queryClient.invalidateQueries({ queryKey: ['proposals'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to create proposal');
    },
  });

  const updateStatusMut = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) =>
      apiClient.patch(`/proposals/${id}`, { status }),
    onSuccess: () => {
      toast.success('Proposal status updated');
      void queryClient.invalidateQueries({ queryKey: ['proposals'] });
    },
  });

  const contactsMap = new Map(
    (contactsQuery.data ?? []).map((c) => [c.id, `${c.firstName} ${c.lastName}`.trim()]),
  );

  return (
    <div className="clinic-os space-y-5">
      <PageHead
        title="Treatment & Partnership Proposals"
        subtitle="Build custom skin, laser, and Skinnonest partner quotes linked to Aura contacts"
      >
        <button
          type="button"
          className="co-btn co-btn-primary"
          onClick={() => setModalOpen(true)}
        >
          <Plus className="h-4 w-4" />
          New Proposal
        </button>
      </PageHead>

      <Card flush>
        <CardHead title="Proposals">
          <FileText className="h-4 w-4 text-[#A4285E]" />
        </CardHead>
        {proposalsQuery.isLoading ? (
          <Spinner label="Loading proposals…" />
        ) : proposalsQuery.isError ? (
          <div className="p-4">
            <ErrorState
              title="Unable to load proposals"
              error={proposalsQuery.error}
              onRetry={() => void proposalsQuery.refetch()}
            />
          </div>
        ) : (
          <DataTable
            rows={proposalsQuery.data ?? []}
            rowKey={(p) => p.id}
            emptyState={<EmptyState title="No proposals created yet" />}
            columns={[
              {
                key: 'title',
                header: 'Proposal',
                render: (p) => (
                  <div>
                    <div className="font-semibold text-[#181617]">{p.title}</div>
                    <div className="text-xs text-[#7D7579]">
                      {contactsMap.get(p.contactId) || `Contact #${p.contactId}`}
                    </div>
                  </div>
                ),
              },
              {
                key: 'investment',
                header: 'Amount',
                render: (p) => <span className="font-semibold">{money(p.investment)}</span>,
              },
              {
                key: 'status',
                header: 'Status',
                render: (p) => <StatusChip status={p.status} />,
              },
              {
                key: 'created',
                header: 'Created',
                render: (p) => (
                  <span className="text-xs text-[#7D7579]">{datetimeLabel(p.createdAt)}</span>
                ),
              },
              {
                key: 'action',
                header: '',
                render: (p) => (
                  <select
                    aria-label={`Status for ${p.title}`}
                    value={p.status}
                    onChange={(e) => updateStatusMut.mutate({ id: p.id, status: e.target.value })}
                    className="co-select-compact text-[#181617]"
                  >
                    <option value="Draft">Draft</option>
                    <option value="Sent">Sent</option>
                    <option value="Accepted">Accepted</option>
                    <option value="Declined">Declined</option>
                  </select>
                ),
              },
            ]}
          />
        )}
      </Card>

      {modalOpen ? (
        <Modal title="Create Proposal" onClose={() => setModalOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMut.mutate();
            }}
            className="space-y-3"
          >
            <select
              required
              value={contactId}
              onChange={(e) => setContactId(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            >
              <option value="">Select Patient / Contact…</option>
              {(contactsQuery.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.firstName} {c.lastName}
                  {c.company ? ` (${c.company})` : ''}
                </option>
              ))}
            </select>
            <input
              required
              placeholder="Proposal Title (e.g. Full Body Laser 6-Session Package)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                min={0}
                placeholder="Investment (INR)"
                value={investment}
                onChange={(e) => setInvestment(Number(e.target.value))}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              />
              <input
                type="number"
                min={0}
                placeholder="Est. Value / ROI"
                value={roiEstimate}
                onChange={(e) => setRoiEstimate(Number(e.target.value))}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              />
            </div>
            <input
              placeholder="Services (comma separated)"
              value={servicesText}
              onChange={(e) => setServicesText(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <textarea
              rows={4}
              placeholder="Terms, sessions included, and validity notes…"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="co-btn" onClick={() => setModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="co-btn co-btn-primary" disabled={createMut.isPending}>
                Save Proposal
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
