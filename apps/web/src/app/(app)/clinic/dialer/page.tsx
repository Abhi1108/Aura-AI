'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Bot,
  CheckCircle2,
  PhoneCall,
  PhoneOff,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Avatar,
  Card,
  CardHead,
  EmptyState,
  ErrorState,
  PageHead,
  Spinner,
  StatusChip,
} from '@/components/common';
import { useBranch } from '@/contexts/BranchContext';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { datetimeLabel } from '@/lib/utils';

interface DialerLead {
  id: number;
  firstName: string;
  lastName: string;
  phone: string | null;
  phoneE164: string | null;
  email: string | null;
  concern: string | null;
  pipelineStage: string;
  company: string | null;
  doNotCall: boolean;
}

interface ActiveCallRecord {
  id: number;
  contactId: number | null;
  provider: string;
  toPhone: string | null;
  leadName: string | null;
  status: string;
  outcome: string | null;
  sentiment: string | null;
  transcriptSummary: string | null;
  startedAt: string;
}

const OUTCOMES = [
  'Booked Consultation',
  'Callback Scheduled',
  'Interested',
  'Not Reachable',
  'Not Interested',
  'Wrong Number',
];

export default function ClinicDialerPage() {
  const queryClient = useQueryClient();
  const { selectedBranchId } = useBranch();
  const [search, setSearch] = useState('');
  const [selectedLead, setSelectedLead] = useState<DialerLead | null>(null);
  const [manualPhone, setManualPhone] = useState('');
  const [bookingType, setBookingType] = useState('clinic_consultation');

  const [activeCall, setActiveCall] = useState<ActiveCallRecord | null>(null);
  const [elapsedSecs, setElapsedSecs] = useState(0);
  const [outcome, setOutcome] = useState('Callback Scheduled');
  const [sentiment, setSentiment] = useState('neutral');
  const [notes, setNotes] = useState('');
  const [markDnd, setMarkDnd] = useState(false);

  const leadsQuery = useQuery({
    queryKey: ['dialer', 'leads', selectedBranchId, search],
    queryFn: () => {
      const params = new URLSearchParams({ limit: '50' });
      if (selectedBranchId) params.set('branchId', String(selectedBranchId));
      if (search.trim()) params.set('search', search.trim());
      return apiClient.get<DialerLead[]>(`/dialer/leads?${params.toString()}`);
    },
    staleTime: 30_000,
  });

  useEffect(() => {
    if (!activeCall || activeCall.status === 'completed') return;
    const id = setInterval(() => setElapsedSecs((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [activeCall]);

  const callMut = useMutation({
    mutationFn: async () => {
      const phone = selectedLead?.phoneE164 || selectedLead?.phone || manualPhone.trim();
      if (!phone && !selectedLead?.id) {
        throw new Error('Select a lead or enter a phone number');
      }
      return apiClient.post<ActiveCallRecord>('/dialer/call', {
        contactId: selectedLead?.id,
        toPhone: phone || undefined,
        provider: 'sarvam',
        branchId: selectedBranchId ?? undefined,
        bookingType,
        leadName: selectedLead
          ? `${selectedLead.firstName} ${selectedLead.lastName}`.trim()
          : undefined,
      });
    },
    onSuccess: (call) => {
      setActiveCall(call);
      setElapsedSecs(0);
      setNotes('');
      setMarkDnd(false);
      toast.success('Sarvam AI voice call initiated');
      void queryClient.invalidateQueries({ queryKey: ['call-review'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to start call');
    },
  });

  const saveOutcomeMut = useMutation({
    mutationFn: () => {
      if (!activeCall) throw new Error('No active call selected');
      return apiClient.patch<ActiveCallRecord>(`/dialer/call/${activeCall.id}`, {
        status: 'completed',
        outcome,
        sentiment,
        notes: notes.trim() || undefined,
        durationSecs: elapsedSecs,
        doNotCall: markDnd,
      });
    },
    onSuccess: (updated) => {
      setActiveCall(updated);
      toast.success('Call outcome logged cleanly');
      void queryClient.invalidateQueries({ queryKey: ['dialer', 'leads'] });
      void queryClient.invalidateQueries({ queryKey: ['call-review'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to save call disposition');
    },
  });

  const leads = leadsQuery.data ?? [];
  const activePhone =
    selectedLead?.phoneE164 || selectedLead?.phone || manualPhone.trim() || 'No number selected';

  return (
    <div className="clinic-os space-y-5">
      <PageHead
        title="Sarvam Voice Dialer & AI CallHub"
        subtitle="Call consent-verified leads and launch instant Sarvam AI voice agents"
      >
        <Link href="/clinic/call-review" className="co-btn">
          Call Review &amp; Recordings
          <ArrowUpRight className="h-4 w-4" />
        </Link>
      </PageHead>

      <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
        {/* Left Callable Leads Queue */}
        <Card flush className="flex h-[660px] flex-col overflow-hidden">
          <div className="border-b border-[#EDE7EA] p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#A4285E]">
                Callable Lead Queue
              </span>
              <span className="text-xs text-[#7D7579]">{leads.length} ready</span>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#9A9296]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search lead or phone…"
                className="w-full rounded-xl border border-[#EDE7EA] bg-[#FAF7F5] py-2 pr-3 pl-9 text-xs outline-none focus:border-[#A4285E] focus:bg-white"
              />
            </div>
          </div>

          <div className="flex-1 divide-y divide-[#F5EFF2] overflow-y-auto">
            {leadsQuery.isLoading ? (
              <Spinner label="Loading DND-filtered leads…" />
            ) : leadsQuery.isError ? (
              <div className="p-4">
                <ErrorState
                  title="Unable to load dialer queue"
                  error={leadsQuery.error}
                  onRetry={() => void leadsQuery.refetch()}
                />
              </div>
            ) : leads.length === 0 ? (
              <EmptyState title="No callable leads found in this branch" />
            ) : (
              leads.map((lead) => {
                const active = selectedLead?.id === lead.id;
                const fullName = `${lead.firstName} ${lead.lastName}`.trim() || 'Unnamed Lead';
                return (
                  <button
                    key={lead.id}
                    type="button"
                    onClick={() => {
                      setSelectedLead(lead);
                      setManualPhone(lead.phoneE164 || lead.phone || '');
                    }}
                    className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors ${
                      active ? 'bg-[#FDF3F8]' : 'hover:bg-[#FAF7F5]'
                    }`}
                  >
                    <Avatar first={lead.firstName} last={lead.lastName} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-bold text-[#181617]">
                        {fullName}
                      </div>
                      <div className="text-xs text-[#5A5256]">
                        {lead.phoneE164 || lead.phone || '—'}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-[#FAF7F5] px-1.5 py-0.5 text-[10px] font-semibold text-[#A4285E]">
                          {lead.pipelineStage}
                        </span>
                        {lead.concern ? (
                          <span className="truncate text-[11px] text-[#7D7579]">{lead.concern}</span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </Card>

        {/* Right Dialer & Disposition Console */}
        <div className="space-y-5">
          <Card>
            <CardHead
              title="Dial Console"
              hint="Automatically respects DND and voice opt-in consent rules"
            >
              <div className="flex items-center gap-1.5 rounded-xl bg-[#FDF3F8] px-3 py-1 text-xs font-semibold text-[#A4285E]">
                <Bot className="h-3.5 w-3.5" />
                Sarvam AI Voice
              </div>
            </CardHead>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3F3A3C]">
                  Target Phone Number
                </label>
                <input
                  type="tel"
                  value={manualPhone}
                  onChange={(e) => {
                    setManualPhone(e.target.value);
                    if (selectedLead && e.target.value !== (selectedLead.phoneE164 || selectedLead.phone)) {
                      setSelectedLead(null);
                    }
                  }}
                  placeholder="+91 98765 43210"
                  className="w-full rounded-xl border border-[#EDE7EA] bg-[#FAF7F5] px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-[#A4285E] focus:bg-white"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3F3A3C]">
                  Call Script / Purpose
                </label>
                <select
                  value={bookingType}
                  onChange={(e) => setBookingType(e.target.value)}
                  className="w-full rounded-xl border border-[#EDE7EA] bg-[#FAF7F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#A4285E] focus:bg-white"
                >
                  <option value="clinic_consultation">Clinic Consultation Booking</option>
                  <option value="post_care_followup">Treatment Follow-Up</option>
                  <option value="retention_recall">Retention / Package Renewal</option>
                  <option value="skinnonest_partnership">Skinnonest Partnership</option>
                </select>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#EDE7EA] bg-[#FAF7F5] px-4 py-3">
              <div>
                <div className="text-sm font-bold text-[#181617]">
                  {selectedLead
                    ? `${selectedLead.firstName} ${selectedLead.lastName}`.trim()
                    : 'Direct Dial'}
                </div>
                <div className="text-xs text-[#7D7579]">{activePhone}</div>
              </div>

              <div className="flex items-center gap-2">
                {selectedLead ? (
                  <Link href={`/leads/${selectedLead.id}`} className="co-btn co-btn-sm">
                    Open Lead
                  </Link>
                ) : null}
                <button
                  type="button"
                  disabled={callMut.isPending || (!selectedLead && !manualPhone.trim())}
                  onClick={() => callMut.mutate()}
                  className="co-btn co-btn-primary"
                >
                  <PhoneCall className="h-4 w-4" />
                  {callMut.isPending ? 'Connecting…' : 'Launch Sarvam Call'}
                </button>
              </div>
            </div>
          </Card>

          {/* Active Call Logger */}
          {activeCall ? (
            <Card>
              <CardHead
                title={`Call Session #${activeCall.id}`}
                hint={`Started ${datetimeLabel(activeCall.startedAt)} · Timer ${Math.floor(elapsedSecs / 60)}m ${elapsedSecs % 60}s`}
              >
                <StatusChip status={activeCall.status} />
              </CardHead>

              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#3F3A3C]">
                      Call Outcome
                    </label>
                    <select
                      value={outcome}
                      onChange={(e) => setOutcome(e.target.value)}
                      className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
                    >
                      {OUTCOMES.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#3F3A3C]">
                      Patient Sentiment
                    </label>
                    <select
                      value={sentiment}
                      onChange={(e) => setSentiment(e.target.value)}
                      className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
                    >
                      <option value="positive">Positive</option>
                      <option value="neutral">Neutral</option>
                      <option value="negative">Negative</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#3F3A3C]">
                    Executive Notes / Summary
                  </label>
                  <textarea
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Capture key treatment concerns, preferred time slot, or objections…"
                    className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm outline-none focus:border-[#A4285E]"
                  />
                </div>

                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                  <input
                    type="checkbox"
                    checked={markDnd}
                    onChange={(e) => setMarkDnd(e.target.checked)}
                  />
                  <ShieldAlert className="h-4 w-4 text-amber-700" />
                  Patient requested Do-Not-Call (updates consent DND &amp; suppresses future voice
                  calls)
                </label>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    className="co-btn"
                    onClick={() => setActiveCall(null)}
                  >
                    <PhoneOff className="h-4 w-4" />
                    Dismiss
                  </button>
                  <button
                    type="button"
                    disabled={saveOutcomeMut.isPending}
                    onClick={() => saveOutcomeMut.mutate()}
                    className="co-btn co-btn-primary"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {saveOutcomeMut.isPending ? 'Saving…' : 'Complete & Save Disposition'}
                  </button>
                </div>
              </div>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
