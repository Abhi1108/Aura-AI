'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Clock, Headphones, PhoneCall, Search, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import {
  Card,
  CardHead,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  KpiCard,
  PageHead,
  PillTabs,
  Spinner,
  StatusChip,
} from '@/components/common';
import { useBranch } from '@/contexts/BranchContext';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { datetimeLabel } from '@/lib/utils';

interface CallRecord {
  id: number;
  contactId: number | null;
  provider: string;
  direction: string;
  fromPhone: string | null;
  toPhone: string | null;
  leadName: string | null;
  agentName: string | null;
  bookingType: string | null;
  status: string;
  outcome: string | null;
  sentiment: string | null;
  startedAt: string;
  durationSecs: number;
  recordingUrl: string | null;
  transcriptSummary: string | null;
  transcript: unknown[] | null;
}

function formatDuration(secs: number): string {
  const s = Number(secs) || 0;
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return mins > 0 ? `${mins}m ${rem}s` : `${rem}s`;
}

export default function ClinicCallReviewPage() {
  const queryClient = useQueryClient();
  const { selectedBranchId } = useBranch();
  const [providerTab, setProviderTab] = useState<'all' | 'sarvam'>('all');
  const [search, setSearch] = useState('');
  const [selectedCallId, setSelectedCallId] = useState<number | null>(null);

  const callsQuery = useQuery({
    queryKey: ['call-review', 'list', selectedBranchId, providerTab, search],
    queryFn: () => {
      const params = new URLSearchParams({ limit: '50' });
      if (selectedBranchId) params.set('branchId', String(selectedBranchId));
      if (providerTab !== 'all') params.set('provider', providerTab);
      if (search.trim()) params.set('search', search.trim());
      return apiClient.get<CallRecord[]>(`/call-review?${params.toString()}`);
    },
    staleTime: 30_000,
  });

  const detailQuery = useQuery({
    queryKey: ['call-review', 'detail', selectedCallId],
    queryFn: () => apiClient.get<CallRecord>(`/call-review/${selectedCallId}`),
    enabled: selectedCallId !== null,
    staleTime: 30_000,
  });

  const analyzeMut = useMutation({
    mutationFn: (id: number) => apiClient.post(`/call-review/${id}/transcribe`, { provider: 'gemini' }),
    onSuccess: () => {
      toast.success('AI transcript analysis completed');
      void queryClient.invalidateQueries({ queryKey: ['call-review'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to analyze call');
    },
  });

  const rows = callsQuery.data ?? [];
  const completedCount = rows.filter((r) => r.status === 'completed').length;
  const avgDuration =
    rows.length > 0
      ? Math.round(rows.reduce((sum, r) => sum + (r.durationSecs || 0), 0) / rows.length)
      : 0;

  return (
    <div className="clinic-os space-y-5">
      <PageHead
        title="Call Review & AI QA"
        subtitle="Inspect call recordings, executive notes, AI sentiment scoring, and metered summaries"
      >
        <Link href="/clinic/dialer" className="co-btn co-btn-primary">
          <PhoneCall className="h-4 w-4" />
          Open Browser Dialer
        </Link>
      </PageHead>

      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Recorded Calls" value={rows.length} icon={Headphones} />
        <KpiCard label="Completed Sessions" value={completedCount} icon={Bot} />
        <KpiCard label="Avg Call Duration" value={formatDuration(avgDuration)} icon={Clock} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <PillTabs
          value={providerTab}
          onChange={setProviderTab}
          items={[
            { value: 'all', label: 'All Calls' },
            { value: 'sarvam', label: 'Sarvam AI Calls' },
          ]}
        />
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#9A9296]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search patient, phone, outcome…"
            className="w-full rounded-xl border border-[#EDE7EA] bg-white py-2 pr-3 pl-9 text-xs outline-none focus:border-[#A4285E]"
          />
        </div>
      </div>

      <Card flush>
        <CardHead title="Call History" hint="Click any call to inspect transcript & recording" />
        {callsQuery.isLoading ? (
          <Spinner label="Loading call logs…" />
        ) : callsQuery.isError ? (
          <div className="p-4">
            <ErrorState
              title="Unable to load call logs"
              error={callsQuery.error}
              onRetry={() => void callsQuery.refetch()}
            />
          </div>
        ) : (
          <DataTable
            rows={rows}
            rowKey={(c) => c.id}
            onRowClick={(c) => setSelectedCallId(c.id)}
            emptyState={<EmptyState title="No call records match this filter" />}
            columns={[
              {
                key: 'lead',
                header: 'Patient / Lead',
                render: (c) => (
                  <div>
                    <div className="font-semibold text-[#181617]">
                      {c.leadName || c.toPhone || 'Unknown'}
                    </div>
                    <div className="text-xs text-[#7D7579]">{c.toPhone || c.fromPhone || '—'}</div>
                  </div>
                ),
              },
              {
                key: 'provider',
                header: 'Provider',
                render: (c) => (
                  <span className="rounded-lg bg-[#FAF7F5] px-2 py-1 text-xs font-semibold uppercase text-[#A4285E]">
                    {c.provider}
                  </span>
                ),
              },
              {
                key: 'duration',
                header: 'Duration',
                render: (c) => formatDuration(c.durationSecs),
              },
              {
                key: 'outcome',
                header: 'Outcome',
                render: (c) => c.outcome || '—',
              },
              {
                key: 'status',
                header: 'Status',
                render: (c) => <StatusChip status={c.status} />,
              },
              {
                key: 'started',
                header: 'Started At',
                render: (c) => (
                  <span className="text-xs text-[#7D7579]">{datetimeLabel(c.startedAt)}</span>
                ),
              },
            ]}
          />
        )}
      </Card>

      {selectedCallId !== null ? (
        <Drawer
          title={detailQuery.data?.leadName || `Call #${selectedCallId}`}
          subtitle={
            detailQuery.data
              ? `${detailQuery.data.provider.toUpperCase()} · ${datetimeLabel(detailQuery.data.startedAt)}`
              : undefined
          }
          onClose={() => setSelectedCallId(null)}
        >
          {detailQuery.isLoading ? (
            <Spinner label="Loading call details…" />
          ) : detailQuery.isError || !detailQuery.data ? (
            <ErrorState
              title="Unable to load call details"
              error={detailQuery.error}
              onRetry={() => void detailQuery.refetch()}
            />
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <StatusChip status={detailQuery.data.status} />
                  {detailQuery.data.sentiment ? (
                    <span className="rounded-full bg-[#FDF3F8] px-2.5 py-0.5 text-xs font-semibold text-[#A4285E]">
                      Sentiment: {detailQuery.data.sentiment}
                    </span>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="co-btn co-btn-sm co-btn-primary"
                  disabled={analyzeMut.isPending}
                  onClick={() => analyzeMut.mutate(detailQuery.data!.id)}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {analyzeMut.isPending ? 'Analyzing…' : 'AI Summarize'}
                </button>
              </div>

              {detailQuery.data.recordingUrl ? (
                <div className="rounded-2xl border border-[#EDE7EA] bg-[#FAF7F5] p-3">
                  <div className="mb-1.5 text-xs font-semibold text-[#3F3A3C]">Call Recording</div>
                  <audio controls src={detailQuery.data.recordingUrl} className="w-full" />
                </div>
              ) : null}

              <div className="rounded-2xl border border-[#EDE7EA] bg-white p-4">
                <div className="mb-1 text-xs font-bold uppercase tracking-wider text-[#A4285E]">
                  Summary &amp; Notes
                </div>
                <p className="text-sm leading-relaxed whitespace-pre-line text-[#3F3A3C]">
                  {detailQuery.data.transcriptSummary || 'No summary generated yet.'}
                </p>
              </div>

              {Array.isArray(detailQuery.data.transcript) && detailQuery.data.transcript.length > 0 ? (
                <div className="rounded-2xl border border-[#EDE7EA] bg-[#FAF7F5] p-4">
                  <div className="mb-2 text-xs font-bold uppercase tracking-wider text-[#3F3A3C]">
                    Transcript
                  </div>
                  <div className="space-y-2 text-xs text-[#3F3A3C]">
                    {detailQuery.data.transcript.map((turn, idx) => (
                      <div key={idx} className="rounded-xl bg-white px-3 py-2">
                        {typeof turn === 'string' ? turn : JSON.stringify(turn)}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </Drawer>
      ) : null}
    </div>
  );
}
