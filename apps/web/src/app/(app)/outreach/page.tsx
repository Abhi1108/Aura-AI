'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail, Send, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  Card,
  CardHead,
  DataTable,
  EmptyState,
  ErrorState,
  PageHead,
  Spinner,
  StatusChip,
} from '@/components/common';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { datetimeLabel } from '@/lib/utils';

interface OutreachEmailRow {
  id: number;
  recipientEmail: string | null;
  toName: string | null;
  subject: string;
  status: string;
  sentAt: string | null;
  createdAt: string;
}

export default function OutreachPage() {
  const queryClient = useQueryClient();
  const [toName, setToName] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [treatment, setTreatment] = useState('');
  const [goal, setGoal] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');

  const emailsQuery = useQuery({
    queryKey: ['outreach', 'emails'],
    queryFn: () => apiClient.get<OutreachEmailRow[]>('/outreach/emails?limit=50'),
    staleTime: 30_000,
  });

  const composeMut = useMutation({
    mutationFn: () =>
      apiClient.post<{
        subject: string;
        body: string;
        ai: { cached: boolean; tokensUsed: number };
      }>('/outreach/compose', {
        toName: toName.trim() || undefined,
        recipientEmail: recipientEmail.trim() || undefined,
        treatment: treatment.trim() || undefined,
        goal: goal.trim() || undefined,
      }),
    onSuccess: (res) => {
      setSubject(res.subject);
      setBody(res.body);
      toast.success(
        res.ai.cached
          ? 'Draft generated from Aura AI cache'
          : `Draft generated (${res.ai.tokensUsed} tokens)`,
      );
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to compose email');
    },
  });

  const sendMut = useMutation({
    mutationFn: () =>
      apiClient.post('/outreach/send', {
        toName: toName.trim() || undefined,
        recipientEmail: recipientEmail.trim(),
        subject: subject.trim(),
        body: body.trim(),
      }),
    onSuccess: () => {
      toast.success('Email logged with one-click unsubscribe protection');
      setSubject('');
      setBody('');
      void queryClient.invalidateQueries({ queryKey: ['outreach', 'emails'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to send outreach email');
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: number) => apiClient.delete(`/outreach/emails/${id}`),
    onSuccess: () => {
      toast.success('Email removed');
      void queryClient.invalidateQueries({ queryKey: ['outreach', 'emails'] });
    },
  });

  return (
    <div className="clinic-os space-y-5">
      <PageHead
        title="AI Email Outreach"
        subtitle="Generate consent-safe patient & partner outreach with automatic unsubscribe links"
      />

      <div className="grid gap-5 lg:grid-cols-[1.05fr_1fr]">
        <Card>
          <CardHead
            title="AI Email Composer"
            hint="Uses Aura AI gateway with quota protection and DND checks"
          >
            <Sparkles className="h-4 w-4 text-[#A4285E]" />
          </CardHead>

          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <input
                placeholder="Recipient Name"
                value={toName}
                onChange={(e) => setToName(e.target.value)}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              />
              <input
                type="email"
                placeholder="Recipient Email"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <input
                placeholder="Treatment / Topic (e.g. HydraFacial)"
                value={treatment}
                onChange={(e) => setTreatment(e.target.value)}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              />
              <input
                placeholder="Goal (e.g. Book skin consult)"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                className="co-btn"
                disabled={composeMut.isPending}
                onClick={() => composeMut.mutate()}
              >
                <Sparkles className="h-3.5 w-3.5 text-[#A4285E]" />
                {composeMut.isPending ? 'Composing…' : 'Draft with Aura AI'}
              </button>
            </div>

            <input
              placeholder="Email Subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm font-semibold"
            />
            <textarea
              rows={7}
              placeholder="Write or refine your personalized email…"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />

            <div className="flex justify-end">
              <button
                type="button"
                className="co-btn co-btn-primary"
                disabled={
                  sendMut.isPending ||
                  !recipientEmail.trim() ||
                  !subject.trim() ||
                  !body.trim()
                }
                onClick={() => sendMut.mutate()}
              >
                <Send className="h-4 w-4" />
                {sendMut.isPending ? 'Sending…' : 'Send Outreach Email'}
              </button>
            </div>
          </div>
        </Card>

        <Card flush>
          <CardHead title="Sent & Drafted Emails">
            <Mail className="h-4 w-4 text-[#A4285E]" />
          </CardHead>
          {emailsQuery.isLoading ? (
            <Spinner label="Loading outreach history…" />
          ) : emailsQuery.isError ? (
            <div className="p-4">
              <ErrorState
                title="Unable to load outreach emails"
                error={emailsQuery.error}
                onRetry={() => void emailsQuery.refetch()}
              />
            </div>
          ) : (
            <DataTable
              rows={emailsQuery.data ?? []}
              rowKey={(e) => e.id}
              emptyState={<EmptyState title="No outreach emails yet" />}
              columns={[
                {
                  key: 'recipient',
                  header: 'Recipient',
                  render: (e) => (
                    <div>
                      <div className="font-semibold text-[#181617]">
                        {e.toName || e.recipientEmail || 'Contact'}
                      </div>
                      <div className="text-xs text-[#7D7579]">{e.subject}</div>
                    </div>
                  ),
                },
                {
                  key: 'status',
                  header: 'Status',
                  render: (e) => <StatusChip status={e.status} />,
                },
                {
                  key: 'date',
                  header: 'Date',
                  render: (e) => (
                    <span className="text-xs text-[#7D7579]">
                      {datetimeLabel(e.sentAt || e.createdAt)}
                    </span>
                  ),
                },
                {
                  key: 'del',
                  header: '',
                  render: (e) => (
                    <button
                      type="button"
                      className="co-btn co-btn-sm"
                      onClick={() => deleteMut.mutate(e.id)}
                      aria-label="Delete email"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-red-600" />
                    </button>
                  ),
                },
              ]}
            />
          )}
        </Card>
      </div>
    </div>
  );
}
