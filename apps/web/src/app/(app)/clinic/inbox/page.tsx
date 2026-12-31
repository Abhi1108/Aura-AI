'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Eye,
  EyeOff,
  Facebook,
  Instagram,
  Mail,
  MessageSquare,
  MessageSquareQuote,
  RefreshCw,
  Search,
  Send,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Avatar,
  Card,
  EmptyState,
  ErrorState,
  PageHead,
  PillTabs,
  Spinner,
  StatusChip,
} from '@/components/common';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { datetimeLabel, formatMetaTime } from '@/lib/utils';

type InboxChannel = 'whatsapp' | 'instagram' | 'facebook' | 'email';
type InboxTab = 'all' | InboxChannel | 'comments';

interface UnifiedInboxItem {
  id: number;
  channel: InboxChannel;
  contactId: number | null;
  displayName: string;
  handleOrAddress: string | null;
  avatarUrl: string | null;
  lastMessage: string;
  lastMessageAt: string;
  unreadCount: number;
  status: string;
}

interface UnifiedThreadMessage {
  id: number;
  direction: 'inbound' | 'outbound';
  channel: InboxChannel;
  body: string;
  subject?: string | null;
  quotedBody?: string | null;
  mediaUrl?: string | null;
  status: string;
  sentAt: string;
}

interface InboxThreadResult {
  channel: InboxChannel;
  conversation: UnifiedInboxItem;
  messages: UnifiedThreadMessage[];
}

interface MetaCommentItem {
  id: number;
  channel: 'instagram' | 'facebook';
  externalId: string;
  postTitle: string | null;
  postUrl: string | null;
  senderName: string | null;
  senderUsername: string | null;
  text: string;
  replyText: string | null;
  hidden: boolean;
  status: string;
  createdAt: string;
}

function channelMeta(channel: InboxChannel | 'comments') {
  switch (channel) {
    case 'whatsapp':
      return { label: 'WhatsApp', bg: '#ECFDF5', color: '#047857', Icon: MessageSquare };
    case 'instagram':
      return { label: 'Instagram', bg: '#FDF2F8', color: '#BE185D', Icon: Instagram };
    case 'facebook':
      return { label: 'Facebook', bg: '#EFF6FF', color: '#1D4ED8', Icon: Facebook };
    case 'email':
      return { label: 'Email', bg: '#EEF2FF', color: '#4338CA', Icon: Mail };
    default:
      return { label: 'Comments', bg: '#FAF5FF', color: '#7E22CE', Icon: MessageSquareQuote };
  }
}

export default function ClinicInboxPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<InboxTab>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<{ id: number; channel: InboxChannel } | null>(null);
  const [replyText, setReplyText] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [sseConnected, setSseConnected] = useState(false);

  // Meta comment reply state
  const [commentReplyTarget, setCommentReplyTarget] = useState<number | null>(null);
  const [commentReplyText, setCommentReplyText] = useState('');

  const isCommentsTab = tab === 'comments';
  const apiChannel = isCommentsTab ? 'all' : tab;

  const inboxQuery = useQuery({
    queryKey: ['inbox', 'list', apiChannel, search],
    queryFn: () => {
      const params = new URLSearchParams({ channel: apiChannel, limit: '60' });
      if (search.trim()) params.set('search', search.trim());
      return apiClient.get<UnifiedInboxItem[]>(`/inbox?${params.toString()}`);
    },
    enabled: !isCommentsTab,
    staleTime: 30_000,
  });

  const threadQuery = useQuery({
    queryKey: ['inbox', 'thread', selected?.channel, selected?.id],
    queryFn: () =>
      apiClient.get<InboxThreadResult>(
        `/inbox/thread?type=${selected!.channel}&id=${selected!.id}`,
      ),
    enabled: Boolean(selected) && !isCommentsTab,
    staleTime: 30_000,
  });

  const commentsQuery = useQuery({
    queryKey: ['inbox', 'meta-comments'],
    queryFn: () => apiClient.get<MetaCommentItem[]>('/inbox/meta/comments?limit=50'),
    enabled: isCommentsTab,
    staleTime: 30_000,
  });

  // Auto-select first conversation when inbox loads cleanly
  useEffect(() => {
    const first = inboxQuery.data?.[0];
    if (!selected && first && !isCommentsTab) {
      setSelected({ id: first.id, channel: first.channel });
    }
  }, [inboxQuery.data, selected, isCommentsTab]);

  // Real-time Server-Sent Events stream (replaces legacy 5-10s global polling)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;
    const source = new EventSource('/api/v1/inbox/stream');

    const handleConnected = () => setSseConnected(true);
    const handleMessage = () => {
      void queryClient.invalidateQueries({ queryKey: ['inbox', 'list'] });
      void queryClient.invalidateQueries({ queryKey: ['inbox', 'thread'] });
    };
    const handleError = () => setSseConnected(false);

    source.addEventListener('connected', handleConnected);
    source.addEventListener('message', handleMessage);
    source.onerror = handleError;

    return () => {
      source.removeEventListener('connected', handleConnected);
      source.removeEventListener('message', handleMessage);
      source.close();
      setSseConnected(false);
    };
  }, [queryClient]);

  const sendReplyMut = useMutation({
    mutationFn: () => {
      if (!selected) throw new Error('Select a conversation first');
      return apiClient.post('/inbox/reply', {
        type: selected.channel,
        conversationId: selected.id,
        message: replyText.trim(),
        subject:
          selected.channel === 'email' && emailSubject.trim() ? emailSubject.trim() : undefined,
      });
    },
    onSuccess: () => {
      setReplyText('');
      toast.success('Reply sent');
      void queryClient.invalidateQueries({ queryKey: ['inbox'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to send reply');
    },
  });

  const replyCommentMut = useMutation({
    mutationFn: ({ commentId, message }: { commentId: number; message: string }) =>
      apiClient.post('/inbox/meta/comments/reply', { commentId, message }),
    onSuccess: () => {
      setCommentReplyTarget(null);
      setCommentReplyText('');
      toast.success('Comment reply posted');
      void queryClient.invalidateQueries({ queryKey: ['inbox', 'meta-comments'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to reply to comment');
    },
  });

  const toggleVisibilityMut = useMutation({
    mutationFn: ({ commentId, hidden }: { commentId: number; hidden: boolean }) =>
      apiClient.post('/inbox/meta/comments/visibility', { commentId, hidden }),
    onSuccess: (_, vars) => {
      toast.success(vars.hidden ? 'Comment hidden' : 'Comment restored');
      void queryClient.invalidateQueries({ queryKey: ['inbox', 'meta-comments'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to toggle visibility');
    },
  });

  const conversations = inboxQuery.data ?? [];
  const activeThread = threadQuery.data;

  return (
    <div className="clinic-os space-y-4">
      <PageHead
        title="Omnichannel Inbox"
        subtitle="WhatsApp Business, Instagram & Facebook DMs, Email replies, and Social Comments"
      >
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
            sseConnected
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : 'border-slate-200 bg-slate-50 text-slate-600'
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              sseConnected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
            }`}
          />
          {sseConnected ? 'Live SSE Connected' : 'Connecting stream…'}
        </span>
        <button
          type="button"
          className="co-btn"
          onClick={() => void queryClient.invalidateQueries({ queryKey: ['inbox'] })}
        >
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </PageHead>

      <PillTabs
        value={tab}
        onChange={(next) => {
          setTab(next);
          setSelected(null);
        }}
        items={[
          { value: 'all', label: 'All Channels', icon: <Sparkles className="h-3.5 w-3.5" /> },
          {
            value: 'whatsapp',
            label: 'WhatsApp',
            icon: <MessageSquare className="h-3.5 w-3.5" />,
          },
          { value: 'instagram', label: 'Instagram', icon: <Instagram className="h-3.5 w-3.5" /> },
          { value: 'facebook', label: 'Facebook', icon: <Facebook className="h-3.5 w-3.5" /> },
          { value: 'email', label: 'Email', icon: <Mail className="h-3.5 w-3.5" /> },
          {
            value: 'comments',
            label: 'Social Comments',
            icon: <MessageSquareQuote className="h-3.5 w-3.5" />,
          },
        ]}
      />

      {isCommentsTab ? (
        <Card>
          {commentsQuery.isLoading ? (
            <Spinner label="Loading Instagram & Facebook comments…" />
          ) : commentsQuery.isError ? (
            <ErrorState
              title="Unable to load Meta comments"
              error={commentsQuery.error}
              onRetry={() => void commentsQuery.refetch()}
            />
          ) : (commentsQuery.data?.length ?? 0) === 0 ? (
            <EmptyState title="No Meta post comments synced yet" />
          ) : (
            <div className="divide-y divide-[#F0EAE6]">
              {(commentsQuery.data ?? []).map((c) => {
                const badge = channelMeta(c.channel);
                const Icon = badge.Icon;
                const replying = commentReplyTarget === c.id;
                return (
                  <div key={c.id} className="space-y-2.5 py-4 first:pt-1 last:pb-1">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <Avatar name={c.senderName || c.senderUsername || 'User'} />
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[#181617]">
                              {c.senderName || c.senderUsername || 'Social User'}
                            </span>
                            <span
                              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold"
                              style={{ background: badge.bg, color: badge.color }}
                            >
                              <Icon className="h-3 w-3" />
                              {badge.label}
                            </span>
                            {c.hidden ? <StatusChip status="inactive" /> : null}
                            <span className="text-xs text-[#9A9296]">
                              {formatMetaTime(c.createdAt)}
                            </span>
                          </div>
                          {c.postTitle ? (
                            <div className="mt-0.5 text-xs text-[#7D7579]">
                              On post: {c.postTitle}
                            </div>
                          ) : null}
                          <p className="mt-1.5 text-sm text-[#3F3A3C]">{c.text}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          className="co-btn co-btn-sm"
                          onClick={() => {
                            setCommentReplyTarget(replying ? null : c.id);
                            setCommentReplyText('');
                          }}
                        >
                          Reply
                        </button>
                        <button
                          type="button"
                          className="co-btn co-btn-sm"
                          disabled={toggleVisibilityMut.isPending}
                          onClick={() =>
                            toggleVisibilityMut.mutate({ commentId: c.id, hidden: !c.hidden })
                          }
                        >
                          {c.hidden ? (
                            <>
                              <Eye className="h-3.5 w-3.5" /> Show
                            </>
                          ) : (
                            <>
                              <EyeOff className="h-3.5 w-3.5" /> Hide
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {c.replyText ? (
                      <div className="ml-11 rounded-xl border border-[#FBCFE8] bg-[#FDF2F8] px-3.5 py-2 text-xs text-[#831843]">
                        <strong>Aura Reply:</strong> {c.replyText}
                      </div>
                    ) : null}

                    {replying ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!commentReplyText.trim()) return;
                          replyCommentMut.mutate({
                            commentId: c.id,
                            message: commentReplyText.trim(),
                          });
                        }}
                        className="ml-11 flex items-center gap-2"
                      >
                        <input
                          type="text"
                          value={commentReplyText}
                          onChange={(e) => setCommentReplyText(e.target.value)}
                          placeholder="Write a public reply to this comment…"
                          className="flex-1 rounded-xl border border-[#EDE7EA] px-3 py-1.5 text-xs outline-none focus:border-[#A4285E]"
                        />
                        <button
                          type="submit"
                          className="co-btn co-btn-sm co-btn-primary"
                          disabled={replyCommentMut.isPending}
                        >
                          <Send className="h-3 w-3" />
                          Post
                        </button>
                      </form>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      ) : (
        <div className="grid min-h-[640px] gap-4 lg:grid-cols-[340px_1fr]">
          {/* Left Thread List */}
          <Card flush className="flex flex-col overflow-hidden">
            <div className="border-b border-[#EDE7EA] p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#9A9296]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search conversations…"
                  className="w-full rounded-xl border border-[#EDE7EA] bg-[#FAF7F5] py-2 pr-3 pl-9 text-xs outline-none focus:border-[#A4285E] focus:bg-white"
                />
              </div>
            </div>

            <div className="flex-1 divide-y divide-[#F5EFF2] overflow-y-auto">
              {inboxQuery.isLoading ? (
                <Spinner label="Loading threads…" />
              ) : inboxQuery.isError ? (
                <div className="p-4">
                  <ErrorState
                    title="Unable to load inbox conversations"
                    error={inboxQuery.error}
                    onRetry={() => void inboxQuery.refetch()}
                  />
                </div>
              ) : conversations.length === 0 ? (
                <EmptyState title="No conversations match your filter" />
              ) : (
                conversations.map((item) => {
                  const isActive =
                    selected?.id === item.id && selected?.channel === item.channel;
                  const meta = channelMeta(item.channel);
                  const Icon = meta.Icon;
                  return (
                    <button
                      key={`${item.channel}-${item.id}`}
                      type="button"
                      onClick={() => setSelected({ id: item.id, channel: item.channel })}
                      className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors ${
                        isActive ? 'bg-[#FDF3F8]' : 'hover:bg-[#FAF7F5]'
                      }`}
                    >
                      <Avatar name={item.displayName} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[13px] font-bold text-[#181617]">
                            {item.displayName}
                          </span>
                          <span className="shrink-0 text-[10px] text-[#9A9296]">
                            {formatMetaTime(item.lastMessageAt)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <span
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold"
                            style={{ background: meta.bg, color: meta.color }}
                          >
                            <Icon className="h-2.5 w-2.5" />
                            {meta.label}
                          </span>
                          {item.unreadCount > 0 ? (
                            <span className="rounded-full bg-[#A4285E] px-1.5 py-0.5 text-[10px] font-bold text-white">
                              {item.unreadCount}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 truncate text-xs text-[#5A5256]">
                          {item.lastMessage || 'No message preview'}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </Card>

          {/* Right Conversation Thread */}
          <Card flush className="flex h-[680px] flex-col overflow-hidden">
            {!selected ? (
              <div className="flex flex-1 items-center justify-center p-6">
                <EmptyState title="Select a conversation to inspect messages and reply" />
              </div>
            ) : threadQuery.isLoading ? (
              <div className="flex flex-1 items-center justify-center">
                <Spinner label="Loading conversation history…" />
              </div>
            ) : threadQuery.isError || !activeThread ? (
              <div className="flex flex-1 items-center justify-center p-6">
                <ErrorState
                  title="Unable to load conversation thread"
                  error={threadQuery.error}
                  onRetry={() => void threadQuery.refetch()}
                />
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDE7EA] px-5 py-3.5">
                  <div className="flex items-center gap-3">
                    <Avatar name={activeThread.conversation.displayName} size="lg" />
                    <div>
                      <div className="text-sm font-bold text-[#181617]">
                        {activeThread.conversation.displayName}
                      </div>
                      <div className="text-xs text-[#7D7579]">
                        {activeThread.conversation.handleOrAddress || activeThread.channel}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {activeThread.conversation.contactId ? (
                      <Link
                        href={`/leads/${activeThread.conversation.contactId}`}
                        className="co-btn co-btn-sm"
                      >
                        View Lead Profile
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    ) : null}
                  </div>
                </div>

                <div className="flex-1 space-y-3 overflow-y-auto bg-[#FCF7F4]/60 p-5">
                  {activeThread.messages.length === 0 ? (
                    <EmptyState title="No messages in this thread yet" />
                  ) : (
                    activeThread.messages.map((msg) => {
                      const outbound = msg.direction === 'outbound';
                      return (
                        <div
                          key={`${msg.channel}-${msg.id}`}
                          className={`flex ${outbound ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-sm shadow-2xs ${
                              outbound
                                ? 'bg-[#A4285E] text-white'
                                : 'border border-[#EDE7EA] bg-white text-[#181617]'
                            }`}
                          >
                            {msg.subject ? (
                              <div
                                className={`mb-1 text-xs font-bold ${
                                  outbound ? 'text-white/90' : 'text-[#A4285E]'
                                }`}
                              >
                                Subject: {msg.subject}
                              </div>
                            ) : null}
                            <p className="whitespace-pre-line leading-relaxed">{msg.body}</p>
                            <div
                              className={`mt-1 flex items-center justify-end gap-2 text-[10px] ${
                                outbound ? 'text-white/75' : 'text-[#9A9296]'
                              }`}
                            >
                              <span>{datetimeLabel(msg.sentAt)}</span>
                              {outbound ? <span>· {msg.status}</span> : null}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!replyText.trim() || sendReplyMut.isPending) return;
                    sendReplyMut.mutate();
                  }}
                  className="space-y-2 border-t border-[#EDE7EA] bg-white p-4"
                >
                  {selected.channel === 'email' ? (
                    <input
                      type="text"
                      value={emailSubject}
                      onChange={(e) => setEmailSubject(e.target.value)}
                      placeholder="Email subject (optional reply subject)…"
                      className="w-full rounded-xl border border-[#EDE7EA] bg-[#FAF7F5] px-3 py-1.5 text-xs outline-none focus:border-[#A4285E] focus:bg-white"
                    />
                  ) : null}
                  <div className="flex items-end gap-2">
                    <textarea
                      rows={2}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder={`Reply via ${channelMeta(selected.channel).label}…`}
                      className="flex-1 resize-none rounded-xl border border-[#EDE7EA] bg-[#FAF7F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#A4285E] focus:bg-white"
                    />
                    <button
                      type="submit"
                      disabled={sendReplyMut.isPending || !replyText.trim()}
                      className="co-btn co-btn-primary h-10 shrink-0"
                    >
                      <Send className="h-4 w-4" />
                      {sendReplyMut.isPending ? 'Sending…' : 'Send'}
                    </button>
                  </div>
                </form>
              </>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
