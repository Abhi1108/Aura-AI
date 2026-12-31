'use client';

import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Brain, Send, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import {
  Avatar,
  Card,
  CardHead,
  EmptyState,
  ErrorState,
  PageHead,
  Spinner,
} from '@/components/common';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { datetimeLabel } from '@/lib/utils';

interface ContactRow {
  id: number;
  firstName: string;
  lastName: string;
  concern: string | null;
  pipelineStage: string;
}

interface SalesBrainMessage {
  id: number;
  role: string;
  content: string;
  createdAt: string;
}

export default function SalesBrainPage() {
  const queryClient = useQueryClient();
  const [contactId, setContactId] = useState<number | null>(null);
  const [prompt, setPrompt] = useState('');

  const contactsQuery = useQuery({
    queryKey: ['sales-brain', 'contacts'],
    queryFn: () => apiClient.get<ContactRow[]>('/contacts?limit=50'),
    staleTime: 60_000,
  });

  useEffect(() => {
    const first = contactsQuery.data?.[0];
    if (contactId === null && first) {
      setContactId(first.id);
    }
  }, [contactsQuery.data, contactId]);

  const historyQuery = useQuery({
    queryKey: ['sales-brain', 'history', contactId],
    queryFn: () => apiClient.get<SalesBrainMessage[]>(`/sales-brain/${contactId}/history`),
    enabled: contactId !== null,
    staleTime: 30_000,
  });

  const chatMut = useMutation({
    mutationFn: () =>
      apiClient.post<{ ai: { tokensUsed: number } }>(`/sales-brain/${contactId}/chat`, {
        message: prompt.trim(),
      }),
    onSuccess: (res) => {
      setPrompt('');
      toast.success(`Sales Brain response (${res.ai.tokensUsed} tokens)`);
      void queryClient.invalidateQueries({ queryKey: ['sales-brain', 'history', contactId] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to ask Sales Brain');
    },
  });

  const contacts = contactsQuery.data ?? [];
  const activeContact = contacts.find((c) => c.id === contactId) ?? null;

  return (
    <div className="clinic-os space-y-5">
      <PageHead
        title="Aura Sales Brain"
        subtitle="AI consultation coach tailored to each patient or partner's stage, concerns, and history"
      />

      <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
        <Card flush className="max-h-[640px] overflow-y-auto">
          <CardHead title="Select Contact" />
          {contactsQuery.isLoading ? (
            <Spinner label="Loading contacts…" />
          ) : contactsQuery.isError ? (
            <div className="p-4">
              <ErrorState
                title="Unable to load contacts"
                error={contactsQuery.error}
                onRetry={() => void contactsQuery.refetch()}
              />
            </div>
          ) : contacts.length === 0 ? (
            <EmptyState title="No contacts available" />
          ) : (
            <div className="divide-y divide-[#F5EFF2]">
              {contacts.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setContactId(c.id)}
                  className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors ${
                    c.id === contactId ? 'bg-[#FDF3F8]' : 'hover:bg-[#FAF7F5]'
                  }`}
                >
                  <Avatar first={c.firstName} last={c.lastName} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-[#181617]">
                      {c.firstName} {c.lastName}
                    </div>
                    <div className="truncate text-xs text-[#7D7579]">
                      {c.pipelineStage} {c.concern ? `· ${c.concern}` : ''}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card flush className="flex h-[640px] flex-col overflow-hidden">
          <CardHead
            title={
              activeContact
                ? `Coaching for ${activeContact.firstName} ${activeContact.lastName}`
                : 'Select a contact'
            }
            hint={activeContact?.concern || 'Ask for objection handlers, WhatsApp hooks, or upsells'}
          >
            <Brain className="h-4 w-4 text-[#A4285E]" />
          </CardHead>

          <div className="flex-1 space-y-3 overflow-y-auto bg-[#FCF7F4]/60 p-5">
            {historyQuery.isLoading ? (
              <Spinner label="Loading strategy history…" />
            ) : historyQuery.isError ? (
              <ErrorState
                title="Unable to load Sales Brain history"
                error={historyQuery.error}
                onRetry={() => void historyQuery.refetch()}
              />
            ) : (historyQuery.data?.length ?? 0) === 0 ? (
              <EmptyState title="Ask Aura Sales Brain how to convert or follow up with this lead" />
            ) : (
              (historyQuery.data ?? []).map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                        isUser
                          ? 'bg-[#A4285E] text-white'
                          : 'border border-[#EDE7EA] bg-white text-[#181617]'
                      }`}
                    >
                      <p className="whitespace-pre-line">{msg.content}</p>
                      <div
                        className={`mt-1 text-[10px] ${
                          isUser ? 'text-white/75' : 'text-[#9A9296]'
                        }`}
                      >
                        {datetimeLabel(msg.createdAt)}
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
              if (!contactId || !prompt.trim() || chatMut.isPending) return;
              chatMut.mutate();
            }}
            className="flex items-center gap-2 border-t border-[#EDE7EA] bg-white p-4"
          >
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ask e.g. 'Write a warm follow-up message addressing laser pricing concerns'…"
              className="flex-1 rounded-xl border border-[#EDE7EA] bg-[#FAF7F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#A4285E] focus:bg-white"
            />
            <button
              type="submit"
              disabled={!contactId || chatMut.isPending || !prompt.trim()}
              className="co-btn co-btn-primary"
            >
              {chatMut.isPending ? (
                <Sparkles className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              Ask
            </button>
          </form>
        </Card>
      </div>
    </div>
  );
}
