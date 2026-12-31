'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  Card,
  CardHead,
  EmptyState,
  ErrorState,
  Modal,
  PageHead,
  PillTabs,
  Spinner,
  StatusChip,
} from '@/components/common';
import { ApiClientError, apiClient } from '@/lib/api-client';

interface PlaybookItem {
  id: number;
  title: string;
  channel: string;
  stage: string | null;
  body: string | null;
  active: boolean;
}

export default function ClinicPlaybooksPage() {
  const queryClient = useQueryClient();
  const [channelFilter, setChannelFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [channel, setChannel] = useState('whatsapp');
  const [stage, setStage] = useState('Lead In');
  const [body, setBody] = useState('');

  const playbooksQuery = useQuery({
    queryKey: ['playbooks', channelFilter],
    queryFn: () => {
      const qs = channelFilter === 'all' ? '' : `?channel=${encodeURIComponent(channelFilter)}`;
      return apiClient.get<PlaybookItem[]>(`/playbooks${qs}`);
    },
    staleTime: 60_000,
  });

  const createMut = useMutation({
    mutationFn: () => apiClient.post('/playbooks', { title, channel, stage, body, active: true }),
    onSuccess: () => {
      toast.success('Playbook created');
      setModalOpen(false);
      setTitle('');
      setBody('');
      void queryClient.invalidateQueries({ queryKey: ['playbooks'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to save playbook');
    },
  });

  const toggleMut = useMutation({
    mutationFn: (p: PlaybookItem) => apiClient.patch(`/playbooks/${p.id}`, { active: !p.active }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['playbooks'] }),
  });

  const deleteMut = useMutation({
    mutationFn: (id: number) => apiClient.delete(`/playbooks/${id}`),
    onSuccess: () => {
      toast.success('Playbook removed');
      void queryClient.invalidateQueries({ queryKey: ['playbooks'] });
    },
  });

  const items = playbooksQuery.data ?? [];

  return (
    <div className="clinic-os space-y-5">
      <PageHead
        title="Clinic Scripts & Playbooks"
        subtitle="Standardized objection-handling scripts and WhatsApp templates for counselors and AI agents"
      >
        <button
          type="button"
          className="co-btn co-btn-primary"
          onClick={() => setModalOpen(true)}
        >
          <Plus className="h-4 w-4" />
          New Playbook
        </button>
      </PageHead>

      <PillTabs
        value={channelFilter}
        onChange={setChannelFilter}
        items={[
          { value: 'all', label: 'All Channels' },
          { value: 'whatsapp', label: 'WhatsApp' },
          { value: 'call', label: 'Voice / Call' },
          { value: 'email', label: 'Email' },
        ]}
      />

      {playbooksQuery.isLoading ? (
        <Spinner label="Loading clinic playbooks…" />
      ) : playbooksQuery.isError ? (
        <ErrorState
          title="Unable to load clinic playbooks"
          error={playbooksQuery.error}
          onRetry={() => void playbooksQuery.refetch()}
        />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState title="No playbooks defined yet" />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((p) => (
            <Card key={p.id}>
              <CardHead title={p.title} hint={`${p.channel.toUpperCase()} · ${p.stage || 'Any stage'}`}>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="co-btn co-btn-sm"
                    onClick={() => toggleMut.mutate(p)}
                  >
                    <StatusChip status={p.active ? 'active' : 'inactive'} />
                  </button>
                  <button
                    type="button"
                    className="co-btn co-btn-sm"
                    onClick={() => deleteMut.mutate(p.id)}
                    aria-label="Delete playbook"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-red-600" />
                  </button>
                </div>
              </CardHead>
              <div className="flex items-start gap-2.5 text-sm leading-relaxed whitespace-pre-line text-[#3F3A3C]">
                <BookOpen className="mt-1 h-4 w-4 shrink-0 text-[#A4285E]" />
                <span>{p.body || 'No script content yet.'}</span>
              </div>
            </Card>
          ))}
        </div>
      )}

      {modalOpen ? (
        <Modal title="Create Clinic Playbook" onClose={() => setModalOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMut.mutate();
            }}
            className="space-y-3"
          >
            <input
              required
              placeholder="Playbook title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              >
                <option value="whatsapp">WhatsApp</option>
                <option value="call">Voice / Call</option>
                <option value="email">Email</option>
              </select>
              <input
                placeholder="Stage (e.g. Lead In)"
                value={stage}
                onChange={(e) => setStage(e.target.value)}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              />
            </div>
            <textarea
              rows={5}
              required
              placeholder="Write opening hook, consultation framing, and call-to-action…"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" className="co-btn" onClick={() => setModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="co-btn co-btn-primary" disabled={createMut.isPending}>
                Save Playbook
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
