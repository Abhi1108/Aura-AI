'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquareReply, Plus, Star } from 'lucide-react';
import { toast } from 'sonner';
import {
  Card,
  CardHead,
  EmptyState,
  ErrorState,
  KpiCard,
  Modal,
  PageHead,
  Spinner,
  StatusChip,
} from '@/components/common';
import { useAuth } from '@/contexts/AuthContext';
import { useBranch } from '@/contexts/BranchContext';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { datetimeLabel } from '@/lib/utils';

interface ReviewItem {
  id: number;
  author: string;
  rating: number;
  channel: string;
  body: string;
  branchName: string | null;
  reply: string | null;
  status: string;
  createdAt: string;
}

export default function ClinicReviewsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { selectedBranch } = useBranch();
  const canReply = user?.role === 'admin' || user?.role === 'leader';

  const [createOpen, setCreateOpen] = useState(false);
  const [replyTarget, setReplyTarget] = useState<ReviewItem | null>(null);
  const [replyText, setReplyText] = useState('');

  const [author, setAuthor] = useState('');
  const [rating, setRating] = useState(5);
  const [channel, setChannel] = useState('Google');
  const [body, setBody] = useState('');

  const reviewsQuery = useQuery({
    queryKey: ['clinic', 'reviews', selectedBranch],
    queryFn: () => {
      const qs = selectedBranch ? `?branchName=${encodeURIComponent(selectedBranch)}` : '';
      return apiClient.get<ReviewItem[]>(`/clinic/reviews${qs}`);
    },
    staleTime: 60_000,
  });

  const createMut = useMutation({
    mutationFn: () =>
      apiClient.post('/clinic/reviews', {
        author,
        rating,
        channel,
        body,
        branchName: selectedBranch || undefined,
      }),
    onSuccess: () => {
      toast.success('Review recorded');
      setCreateOpen(false);
      setAuthor('');
      setBody('');
      void queryClient.invalidateQueries({ queryKey: ['clinic', 'reviews'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to add review');
    },
  });

  const replyMut = useMutation({
    mutationFn: () =>
      apiClient.patch(`/clinic/reviews/${replyTarget!.id}/reply`, { reply: replyText.trim() }),
    onSuccess: () => {
      toast.success('Clinic reply saved');
      setReplyTarget(null);
      setReplyText('');
      void queryClient.invalidateQueries({ queryKey: ['clinic', 'reviews'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to save reply');
    },
  });

  const rows = reviewsQuery.data ?? [];
  const avg =
    rows.length > 0
      ? (rows.reduce((sum, r) => sum + Number(r.rating), 0) / rows.length).toFixed(1)
      : '—';

  return (
    <div className="clinic-os space-y-5">
      <PageHead
        title="Patient Reviews & Reputation"
        subtitle="Track Google and clinic feedback across branches and respond quickly"
      >
        <button
          type="button"
          className="co-btn co-btn-primary"
          onClick={() => setCreateOpen(true)}
        >
          <Plus className="h-4 w-4" />
          Log Review
        </button>
      </PageHead>

      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Total Reviews" value={rows.length} icon={Star} />
        <KpiCard label="Average Rating" value={avg === '—' ? '—' : `${avg} ★`} icon={Star} />
        <KpiCard
          label="Replied"
          value={rows.filter((r) => Boolean(r.reply)).length}
          icon={MessageSquareReply}
        />
      </div>

      <Card>
        <CardHead title="Patient Feedback" />
        {reviewsQuery.isLoading ? (
          <Spinner label="Loading reviews…" />
        ) : reviewsQuery.isError ? (
          <ErrorState
            title="Unable to load patient reviews"
            error={reviewsQuery.error}
            onRetry={() => void reviewsQuery.refetch()}
          />
        ) : rows.length === 0 ? (
          <EmptyState title="No patient reviews recorded yet" />
        ) : (
          <div className="divide-y divide-[#F0EAE6]">
            {rows.map((rev) => (
              <div key={rev.id} className="space-y-2 py-4 first:pt-1 last:pb-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[#181617]">{rev.author}</span>
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-700">
                      {'★'.repeat(rev.rating)}
                    </span>
                    <span className="text-xs text-[#7D7579]">
                      {rev.channel} · {rev.branchName || 'Clinic'} · {datetimeLabel(rev.createdAt)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusChip status={rev.reply ? 'replied' : rev.status} />
                    {canReply ? (
                      <button
                        type="button"
                        className="co-btn co-btn-sm"
                        onClick={() => {
                          setReplyTarget(rev);
                          setReplyText(rev.reply || '');
                        }}
                      >
                        <MessageSquareReply className="h-3.5 w-3.5" />
                        {rev.reply ? 'Edit Reply' : 'Reply'}
                      </button>
                    ) : null}
                  </div>
                </div>
                <p className="text-sm text-[#3F3A3C]">{rev.body}</p>
                {rev.reply ? (
                  <div className="rounded-xl border border-[#FBCFE8] bg-[#FDF2F8] px-3.5 py-2 text-xs text-[#831843]">
                    <strong>Clinic Response:</strong> {rev.reply}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Card>

      {createOpen ? (
        <Modal title="Record Patient Review" onClose={() => setCreateOpen(false)} width={460}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMut.mutate();
            }}
            className="space-y-3"
          >
            <input
              required
              placeholder="Patient Name"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {n} Stars
                  </option>
                ))}
              </select>
              <input
                placeholder="Channel (Google, Practo...)"
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                className="rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
              />
            </div>
            <textarea
              required
              rows={4}
              placeholder="Review comment…"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" className="co-btn" onClick={() => setCreateOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="co-btn co-btn-primary" disabled={createMut.isPending}>
                Save Review
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {replyTarget ? (
        <Modal
          title={`Reply to ${replyTarget.author}`}
          onClose={() => setReplyTarget(null)}
          width={460}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              replyMut.mutate();
            }}
            className="space-y-3"
          >
            <textarea
              required
              rows={4}
              placeholder="Thank you for choosing Aura Laser & Cosmetic Clinic…"
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" className="co-btn" onClick={() => setReplyTarget(null)}>
                Cancel
              </button>
              <button type="submit" className="co-btn co-btn-primary" disabled={replyMut.isPending}>
                Save Reply
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
