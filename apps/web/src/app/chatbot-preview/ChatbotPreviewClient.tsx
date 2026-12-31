'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, Calendar, MessageSquare, Send, Sparkles, UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import { ApiClientError, apiClient } from '@/lib/api-client';

interface ChatMessage {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  cached?: boolean;
}

interface PublicTreatment {
  name?: string;
}

interface PublicConfig {
  clinicName: string;
  treatments?: PublicTreatment[];
}

export function ChatbotPreviewClient() {
  const [clinicName, setClinicName] = useState<string | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [treatmentPrompts, setTreatmentPrompts] = useState<string[]>([]);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [captured, setCaptured] = useState(false);

  useEffect(() => {
    apiClient
      .get<PublicConfig>('/public/booking-config/aura-clinic')
      .then((cfg) => {
        setClinicName(cfg.clinicName);
        setConfigError(null);
        const prompts = (cfg.treatments ?? [])
          .map((t) => t.name?.trim())
          .filter((n): n is string => Boolean(n))
          .slice(0, 3)
          .map((t) => `Tell me about ${t}`);
        setTreatmentPrompts(prompts);
        setMessages([
          {
            id: 'welcome',
            role: 'assistant',
            text: `Welcome to ${cfg.clinicName}. Ask me about treatments, hours, or scheduling a consultation.`,
          },
        ]);
      })
      .catch((err) => {
        setConfigError(
          err instanceof ApiClientError ? err.message : 'Unable to load clinic concierge profile.',
        );
      });
  }, []);

  async function sendMessage(textOverride?: string) {
    const message = (textOverride ?? input).trim();
    if (!message || sending) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: message,
    };
    setMessages((prev) => [...prev, userMsg]);
    if (!textOverride) setInput('');
    setSending(true);
    setChatError(null);

    try {
      const res = await apiClient.post<{
        reply: string;
        leadCaptured: boolean;
        cached: boolean;
      }>('/public/chatbot/aura-clinic', {
        message,
        name: name.trim() || undefined,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
      });

      if (res.leadCaptured) setCaptured(true);
      setMessages((prev) => [
        ...prev,
        {
          id: `bot-${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          cached: res.cached,
        },
      ]);
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Unable to reach Aura Concierge API.';
      setChatError(msg);
      toast.error(msg);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FCF7F4] p-4 sm:p-8">
      <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-[320px_1fr]">
        {/* Left Lead / Info Column */}
        <div className="space-y-4 rounded-3xl border border-[#EDE7EA] bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-xl text-white"
              style={{ background: 'linear-gradient(135deg, #A4285E, #CB3273)' }}
            >
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h1
                className="text-base font-bold text-[#181617]"
                style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
              >
                {clinicName || 'Aura AI Concierge'}
              </h1>
              <p className="text-xs text-[#7D7579]">Live Clinic AI Concierge</p>
            </div>
          </div>

          {configError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{configError}</span>
            </div>
          ) : null}

          <p className="text-xs leading-relaxed text-[#5A5256]">
            Optional patient details below capture inquiries into your live clinic pipeline with
            consent tracking.
          </p>

          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#3F3A3C]">
                Your Name (optional)
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Full name"
                className="w-full rounded-xl border border-[#E5DEE2] bg-[#FAF7F5] px-3 py-2 text-xs outline-none focus:border-[#A4285E] focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#3F3A3C]">
                Phone / WhatsApp (optional)
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 …"
                className="w-full rounded-xl border border-[#E5DEE2] bg-[#FAF7F5] px-3 py-2 text-xs outline-none focus:border-[#A4285E] focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#3F3A3C]">
                Email (optional)
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@example.com"
                className="w-full rounded-xl border border-[#E5DEE2] bg-[#FAF7F5] px-3 py-2 text-xs outline-none focus:border-[#A4285E] focus:bg-white"
              />
            </div>
          </div>

          {captured ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">
              <UserCheck className="h-4 w-4 shrink-0" />
              Inquiry saved to Aura Clinic CRM
            </div>
          ) : null}

          <Link
            href="/book"
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#A4285E] bg-[#FDF3F8] py-2 text-xs font-semibold text-[#A4285E] transition-colors hover:bg-[#FBE9F1]"
          >
            <Calendar className="h-3.5 w-3.5" />
            Book Consultation Directly
          </Link>
        </div>

        {/* Right Chat Window */}
        <div className="flex h-[620px] flex-col overflow-hidden rounded-3xl border border-[#EDE7EA] bg-white shadow-sm">
          <div
            className="flex items-center justify-between px-5 py-4 text-white"
            style={{ background: 'linear-gradient(135deg, #2A0A18 0%, #A4285E 100%)' }}
          >
            <div className="flex items-center gap-2.5">
              <MessageSquare className="h-4 w-4 text-[#F9A8D4]" />
              <div>
                <div className="text-sm font-bold">
                  {clinicName ? `${clinicName} Assistant` : 'Clinic AI Concierge'}
                </div>
                <div className="text-[11px] text-white/70">Ask anything about treatments</div>
              </div>
            </div>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-5">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-[#A4285E] text-white'
                      : 'border border-[#EDE7EA] bg-[#FAF7F5] text-[#181617]'
                  }`}
                >
                  <p className="whitespace-pre-line">{msg.text}</p>
                  {msg.cached ? (
                    <span className="mt-1 inline-block text-[10px] font-medium text-[#7D7579]">
                      Instant cached answer
                    </span>
                  ) : null}
                </div>
              </div>
            ))}
            {chatError ? (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{chatError}</span>
              </div>
            ) : null}
            {sending ? (
              <div className="flex justify-start">
                <div className="rounded-2xl border border-[#EDE7EA] bg-[#FAF7F5] px-4 py-2.5 text-xs text-[#7D7579]">
                  Thinking…
                </div>
              </div>
            ) : null}
          </div>

          <div className="border-t border-[#F0EAE6] px-4 pt-2.5 pb-4">
            {treatmentPrompts.length > 0 ? (
              <div className="mb-2.5 flex flex-wrap gap-1.5">
                {treatmentPrompts.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => sendMessage(s)}
                    className="rounded-full border border-[#EDE7EA] bg-[#FAF7F5] px-3 py-1 text-[11px] font-medium text-[#5A5256] transition-colors hover:border-[#A4285E]/40 hover:text-[#A4285E]"
                  >
                    {s}
                  </button>
                ))}
              </div>
            ) : null}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask about treatments, recovery, or appointments…"
                className="flex-1 rounded-xl border border-[#E5DEE2] bg-[#FAF7F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#A4285E] focus:bg-white"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white transition-opacity hover:opacity-95 disabled:opacity-50"
                style={{ background: 'linear-gradient(135deg, #A4285E, #CB3273)' }}
                aria-label="Send message"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
