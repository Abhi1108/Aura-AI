'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, Plus, Trash2, Zap } from 'lucide-react';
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

interface AutomationRow {
  id: number;
  name: string;
  trigger: string;
  description: string | null;
  active: boolean;
  steps: unknown[];
}

export default function AgentHubPage() {
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState('new_lead_meta_ad');
  const [description, setDescription] = useState('');

  const automationsQuery = useQuery({
    queryKey: ['automations'],
    queryFn: () => apiClient.get<AutomationRow[]>('/automations'),
    staleTime: 30_000,
  });

  const createMut = useMutation({
    mutationFn: () =>
      apiClient.post('/automations', {
        name,
        trigger,
        description: description || null,
        active: true,
        steps: [{ type: 'send_message', channel: 'whatsapp', delayMinutes: 0 }],
      }),
    onSuccess: () => {
      toast.success('Automation workflow created');
      setModalOpen(false);
      setName('');
      setDescription('');
      void queryClient.invalidateQueries({ queryKey: ['automations'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to save workflow');
    },
  });

  const toggleMut = useMutation({
    mutationFn: (row: AutomationRow) =>
      apiClient.patch(`/automations/${row.id}`, { active: !row.active }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['automations'] }),
  });

  const triggerMut = useMutation({
    mutationFn: (id: number) => apiClient.post(`/automations/${id}/trigger`, {}),
    onSuccess: () => toast.success('Automation queued in @aura/worker'),
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to trigger automation');
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: number) => apiClient.delete(`/automations/${id}`),
    onSuccess: () => {
      toast.success('Workflow removed');
      void queryClient.invalidateQueries({ queryKey: ['automations'] });
    },
  });

  return (
    <div className="clinic-os space-y-5">
      <PageHead
        title="Automation Workflows & Agent Hub"
        subtitle="Configure durable MySQL-backed worker automations across WhatsApp, email, and follow-ups"
      >
        <button
          type="button"
          className="co-btn co-btn-primary"
          onClick={() => setModalOpen(true)}
        >
          <Plus className="h-4 w-4" />
          New Workflow
        </button>
      </PageHead>

      <Card flush>
        <CardHead title="Clinic Automation Rules">
          <Zap className="h-4 w-4 text-[#A4285E]" />
        </CardHead>
        {automationsQuery.isLoading ? (
          <Spinner label="Loading automation rules…" />
        ) : automationsQuery.isError ? (
          <div className="p-4">
            <ErrorState
              title="Unable to load automation workflows"
              error={automationsQuery.error}
              onRetry={() => void automationsQuery.refetch()}
            />
          </div>
        ) : (
          <DataTable
            rows={automationsQuery.data ?? []}
            rowKey={(a) => a.id}
            emptyState={<EmptyState title="No automation workflows configured yet" />}
            columns={[
              {
                key: 'name',
                header: 'Workflow',
                render: (a) => (
                  <div>
                    <div className="font-semibold text-[#181617]">{a.name}</div>
                    <div className="text-xs text-[#7D7579]">{a.description || a.trigger}</div>
                  </div>
                ),
              },
              { key: 'trigger', header: 'Trigger', render: (a) => a.trigger },
              {
                key: 'steps',
                header: 'Steps',
                render: (a) => `${Array.isArray(a.steps) ? a.steps.length : 0} step(s)`,
              },
              {
                key: 'status',
                header: 'Status',
                render: (a) => (
                  <button type="button" onClick={() => toggleMut.mutate(a)}>
                    <StatusChip status={a.active ? 'active' : 'inactive'} />
                  </button>
                ),
              },
              {
                key: 'actions',
                header: '',
                render: (a) => (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="co-btn co-btn-sm"
                      onClick={() => triggerMut.mutate(a.id)}
                    >
                      <Play className="h-3.5 w-3.5 text-[#A4285E]" />
                      Run Now
                    </button>
                    <button
                      type="button"
                      className="co-btn co-btn-sm"
                      onClick={() => deleteMut.mutate(a.id)}
                      aria-label="Delete workflow"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-red-600" />
                    </button>
                  </div>
                ),
              },
            ]}
          />
        )}
      </Card>

      {modalOpen ? (
        <Modal title="Create Automation Workflow" onClose={() => setModalOpen(false)} width={480}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMut.mutate();
            }}
            className="space-y-3"
          >
            <input
              required
              placeholder="Workflow Name (e.g. Meta Lead Welcome Sequence)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <select
              value={trigger}
              onChange={(e) => setTrigger(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            >
              <option value="new_lead_meta_ad">New Meta Lead</option>
              <option value="appointment_booked">Appointment Booked</option>
              <option value="appointment_no_show">Appointment No-Show</option>
              <option value="package_completed">Package Completed</option>
            </select>
            <textarea
              rows={3}
              placeholder="Description (optional)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="co-btn" onClick={() => setModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="co-btn co-btn-primary" disabled={createMut.isPending}>
                Create Workflow
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
