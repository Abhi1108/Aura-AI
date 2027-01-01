'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Globe, Plus, Sparkles, Trash2 } from 'lucide-react';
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
import { useBranch } from '@/contexts/BranchContext';
import { ApiClientError, apiClient } from '@/lib/api-client';

interface VisibilityKeyword {
  id: number;
  keyword: string;
  category: string;
  branchName: string;
  targetCity: string;
  currentRank: number | null;
  rating: number | null;
  reviews: number | null;
}

interface AiQuestionRow {
  id: number;
  question: string;
  branchName: string | null;
  results: Record<
    string,
    {
      answered: boolean;
      mentioned: boolean;
      position: number | null;
      snippet: string | null;
    }
  >;
}

interface VisibilityDashboard {
  keywords: VisibilityKeyword[];
  aiQuestions: AiQuestionRow[];
  summary: {
    networkVisibilityScore: number | null;
    avgRank: number | null;
    top3Count: number;
    top10Count: number;
    totalKeywords: number;
    aiMentions: string | null;
    branchScores: Array<{
      branch: string;
      city: string;
      keywords: number;
      top3: number;
      avgRank: number | null;
      rating: number | null;
      score: number | null;
    }>;
    openFixes: Array<{
      id: string;
      branch: string;
      impact: string;
      title: string;
      done: boolean;
    }>;
  };
}

export default function ClinicAuditPage() {
  const queryClient = useQueryClient();
  const { selectedBranch, branches } = useBranch();
  const [tab, setTab] = useState<'overview' | 'keywords' | 'ai' | 'fixes'>('overview');
  const [kwModalOpen, setKwModalOpen] = useState(false);
  const [qModalOpen, setQModalOpen] = useState(false);

  const [keyword, setKeyword] = useState('');
  const [category, setCategory] = useState('General');
  const [branchName, setBranchName] = useState(selectedBranch || '');
  const [targetCity, setTargetCity] = useState(
    branches.find((b) => b.name === selectedBranch)?.city || '',
  );
  const [questionText, setQuestionText] = useState('');

  const auditQuery = useQuery({
    queryKey: ['visibility-audit'],
    queryFn: () => apiClient.get<VisibilityDashboard>('/visibility-audit'),
    staleTime: 60_000,
  });

  const addKeywordMut = useMutation({
    mutationFn: () =>
      apiClient.post('/visibility-audit/keywords', {
        keyword,
        category,
        branchName,
        targetCity,
      }),
    onSuccess: () => {
      toast.success('Tracked keyword saved');
      setKwModalOpen(false);
      setKeyword('');
      void queryClient.invalidateQueries({ queryKey: ['visibility-audit'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to save keyword');
    },
  });

  const deleteKeywordMut = useMutation({
    mutationFn: (id: number) => apiClient.delete(`/visibility-audit/keywords/${id}`),
    onSuccess: () => {
      toast.success('Keyword removed');
      void queryClient.invalidateQueries({ queryKey: ['visibility-audit'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to remove keyword');
    },
  });

  const addQuestionMut = useMutation({
    mutationFn: () =>
      apiClient.post('/visibility-audit/ai/questions', {
        question: questionText,
        branchName,
      }),
    onSuccess: () => {
      toast.success('AI visibility prompt added');
      setQModalOpen(false);
      setQuestionText('');
      void queryClient.invalidateQueries({ queryKey: ['visibility-audit'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to add prompt');
    },
  });

  const runAiCheckMut = useMutation({
    mutationFn: ({ questionId, engine }: { questionId: number; engine: string }) =>
      apiClient.post('/visibility-audit/ai/check', { questionId, engine }),
    onSuccess: () => {
      toast.success('AI search mention check updated');
      void queryClient.invalidateQueries({ queryKey: ['visibility-audit'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'AI check failed');
    },
  });

  const toggleFixMut = useMutation({
    mutationFn: (fixId: string) => apiClient.post('/visibility-audit/toggle-fix', { fixId }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['visibility-audit'] });
    },
  });

  const scanKeywordsMut = useMutation({
    mutationFn: () => apiClient.post<{ scanned: number }>('/visibility-audit/keywords/scan', {}),
    onSuccess: (res) => {
      toast.success(`Scanned ${res.scanned} tracked keyword(s)`);
      void queryClient.invalidateQueries({ queryKey: ['visibility-audit'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Keyword scan failed');
    },
  });

  const data = auditQuery.data;

  return (
    <div className="clinic-os space-y-5">
      <PageHead
        title="Clinic Visibility & AI SEO Audit"
        subtitle="Google Maps keyword rankings, multi-branch scores, and AI search engine brand mentions"
      >
        <button
          type="button"
          className="co-btn"
          disabled={scanKeywordsMut.isPending}
          onClick={() => scanKeywordsMut.mutate()}
        >
          <Globe className="h-4 w-4" />
          {scanKeywordsMut.isPending ? 'Scanning…' : 'Scan Keywords'}
        </button>
        <button type="button" className="co-btn" onClick={() => setQModalOpen(true)}>
          <Sparkles className="h-4 w-4" />
          Add AI Prompt
        </button>
        <button
          type="button"
          className="co-btn co-btn-primary"
          onClick={() => setKwModalOpen(true)}
        >
          <Plus className="h-4 w-4" />
          Track Keyword
        </button>
      </PageHead>

      {auditQuery.isLoading ? (
        <Spinner label="Loading visibility scorecards…" />
      ) : auditQuery.isError || !data ? (
        <ErrorState
          title="Unable to load visibility audit"
          error={auditQuery.error}
          onRetry={() => void auditQuery.refetch()}
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Network Visibility Score"
              value={
                data.summary.networkVisibilityScore !== null
                  ? `${data.summary.networkVisibilityScore}/100`
                  : '—'
              }
              icon={Globe}
            />
            <KpiCard
              label="Top-3 Maps Keywords"
              value={data.summary.top3Count}
              foot={`${data.summary.totalKeywords} tracked keywords`}
            />
            <KpiCard
              label="Average Maps Rank"
              value={data.summary.avgRank !== null ? `#${data.summary.avgRank}` : '—'}
              foot={`${data.summary.top10Count} inside top 10`}
            />
            <KpiCard
              label="AI Engine Mentions"
              value={data.summary.aiMentions || '0'}
              foot="Google Gemini visibility checks"
              icon={Sparkles}
            />
          </div>

          <PillTabs
            value={tab}
            onChange={setTab}
            items={[
              { value: 'overview', label: 'Branch Scorecards' },
              { value: 'keywords', label: 'Tracked Keywords', badge: data.keywords.length },
              { value: 'ai', label: 'AI Search Visibility', badge: data.aiQuestions.length },
              { value: 'fixes', label: 'Action Checklist', badge: data.summary.openFixes.length },
            ]}
          />

          {tab === 'overview' ? (
            <Card flush>
              <CardHead title="Branch Visibility Comparison" />
              <DataTable
                rows={data.summary.branchScores}
                rowKey={(b) => b.branch}
                emptyState={<EmptyState title="No branches scanned yet" />}
                columns={[
                  {
                    key: 'branch',
                    header: 'Branch',
                    render: (b) => (
                      <div>
                        <div className="font-semibold text-[#181617]">{b.branch}</div>
                        <div className="text-xs text-[#7D7579]">{b.city}</div>
                      </div>
                    ),
                  },
                  { key: 'keywords', header: 'Keywords', render: (b) => b.keywords },
                  { key: 'top3', header: 'Top 3', render: (b) => b.top3 },
                  {
                    key: 'avgRank',
                    header: 'Avg Rank',
                    render: (b) => (b.avgRank !== null ? `#${b.avgRank}` : '—'),
                  },
                  {
                    key: 'rating',
                    header: 'GBP Rating',
                    render: (b) => (b.rating !== null ? `${b.rating} ★` : '—'),
                  },
                  {
                    key: 'score',
                    header: 'Score',
                    render: (b) => (
                      <span className="font-bold text-[#A4285E]">
                        {b.score !== null ? `${b.score}%` : '—'}
                      </span>
                    ),
                  },
                ]}
              />
            </Card>
          ) : null}

          {tab === 'keywords' ? (
            <Card flush>
              <CardHead title="Tracked Local SEO & Maps Keywords" />
              <DataTable
                rows={data.keywords}
                rowKey={(k) => k.id}
                emptyState={<EmptyState title="No tracked keywords yet" />}
                columns={[
                  {
                    key: 'keyword',
                    header: 'Keyword',
                    render: (k) => (
                      <div>
                        <div className="font-semibold text-[#181617]">{k.keyword}</div>
                        <div className="text-xs text-[#7D7579]">{k.category}</div>
                      </div>
                    ),
                  },
                  {
                    key: 'branch',
                    header: 'Branch / City',
                    render: (k) => `${k.branchName} · ${k.targetCity}`,
                  },
                  {
                    key: 'rank',
                    header: 'Maps Rank',
                    render: (k) =>
                      k.currentRank ? (
                        <span className="font-bold text-[#A4285E]">#{k.currentRank}</span>
                      ) : (
                        'Unranked'
                      ),
                  },
                  {
                    key: 'actions',
                    header: '',
                    render: (k) => (
                      <button
                        type="button"
                        className="co-btn co-btn-sm"
                        onClick={() => deleteKeywordMut.mutate(k.id)}
                        aria-label="Delete keyword"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-red-600" />
                      </button>
                    ),
                  },
                ]}
              />
            </Card>
          ) : null}

          {tab === 'ai' ? (
            <Card>
              <CardHead
                title="AI Answer Engine Brand Presence"
                hint="Test whether Google Gemini recommends Aura Clinic for patient search prompts"
              />
              {data.aiQuestions.length === 0 ? (
                <EmptyState title="Add a patient search prompt to monitor AI brand citations" />
              ) : (
                <div className="divide-y divide-[#F0EAE6]">
                  {data.aiQuestions.map((q) => {
                    const gem = q.results.gemini;
                    return (
                      <div
                        key={q.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-[#181617]">{q.question}</div>
                          <div className="mt-1 flex items-center gap-2 text-xs text-[#7D7579]">
                            <span>Branch: {q.branchName || 'Network'}</span>
                            {gem?.answered ? (
                              <StatusChip status={gem.mentioned ? 'active' : 'inactive'} />
                            ) : null}
                            {gem?.snippet ? <span className="truncate">{gem.snippet}</span> : null}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="co-btn co-btn-sm"
                          disabled={runAiCheckMut.isPending}
                          onClick={() => runAiCheckMut.mutate({ questionId: q.id, engine: 'gemini' })}
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          Check Gemini
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          ) : null}

          {tab === 'fixes' ? (
            <Card>
              <CardHead title="Recommended Visibility Improvements" />
              {data.summary.openFixes.length === 0 ? (
                <EmptyState title="All scanned visibility checks look healthy" />
              ) : (
                <div className="space-y-2.5">
                  {data.summary.openFixes.map((fix) => (
                    <div
                      key={fix.id}
                      onClick={() => toggleFixMut.mutate(fix.id)}
                      className={`flex cursor-pointer items-center justify-between gap-3 rounded-2xl border px-4 py-3 transition-colors ${
                        fix.done
                          ? 'border-emerald-200 bg-emerald-50/70'
                          : 'border-[#EDE7EA] bg-white hover:bg-[#FAF7F5]'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <CheckCircle2
                          className={`h-4 w-4 shrink-0 ${
                            fix.done ? 'text-emerald-600' : 'text-[#9A9296]'
                          }`}
                        />
                        <span
                          className={`text-sm font-medium ${
                            fix.done ? 'line-through text-[#7D7579]' : 'text-[#181617]'
                          }`}
                        >
                          {fix.title}
                        </span>
                      </div>
                      <span className="rounded-full bg-[#FDF3F8] px-2.5 py-0.5 text-[11px] font-bold text-[#A4285E]">
                        {fix.impact}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ) : null}
        </>
      )}

      {kwModalOpen ? (
        <Modal title="Track SEO Keyword" onClose={() => setKwModalOpen(false)} width={460}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addKeywordMut.mutate();
            }}
            className="space-y-3"
          >
            <input
              required
              placeholder="e.g. best laser hair removal vadodara"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                placeholder="Category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              />
              <input
                placeholder="Branch"
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              />
            </div>
            <input
              placeholder="Target City"
              value={targetCity}
              onChange={(e) => setTargetCity(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="co-btn" onClick={() => setKwModalOpen(false)}>
                Cancel
              </button>
              <button
                type="submit"
                className="co-btn co-btn-primary"
                disabled={addKeywordMut.isPending}
              >
                Save Keyword
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {qModalOpen ? (
        <Modal title="Add AI Search Prompt" onClose={() => setQModalOpen(false)} width={460}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addQuestionMut.mutate();
            }}
            className="space-y-3"
          >
            <textarea
              required
              rows={3}
              placeholder="Which skin clinic in Vadodara is top rated for laser hair reduction?"
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" className="co-btn" onClick={() => setQModalOpen(false)}>
                Cancel
              </button>
              <button
                type="submit"
                className="co-btn co-btn-primary"
                disabled={addQuestionMut.isPending}
              >
                Add Prompt
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
