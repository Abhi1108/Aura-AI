'use client';

import React, { useEffect, useState } from 'react';
import { BellOff, CheckCircle2, Mail, MessageSquare, PhoneOff, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { ApiClientError, apiClient } from '@/lib/api-client';

interface ConsentPreferences {
  organizationName: string;
  brandColor: string;
  maskedEmail: string | null;
  maskedPhone: string | null;
  emailOptIn: boolean;
  whatsappOptIn: boolean;
  voiceOptIn: boolean;
  dnd: boolean;
}

export function UnsubscribeClient({ token }: { token: string }) {
  const [prefs, setPrefs] = useState<ConsentPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    apiClient
      .get<ConsentPreferences>(`/public/unsubscribe/${encodeURIComponent(token)}`)
      .then((res) => {
        setPrefs(res);
        setError(null);
      })
      .catch((err) => {
        setError(err instanceof ApiClientError ? err.message : 'Invalid or expired unsubscribe link.');
      })
      .finally(() => setLoading(false));
  }, [token]);

  async function savePatch(patch: Partial<ConsentPreferences> & { channel?: string }, notice: string) {
    setSaving(true);
    setSavedNotice(null);
    try {
      const updated = await apiClient.post<ConsentPreferences>(
        `/public/unsubscribe/${encodeURIComponent(token)}`,
        patch,
      );
      setPrefs(updated);
      setSavedNotice(notice);
      toast.success(notice);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Could not save preferences.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FCF7F4]">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#A4285E] border-t-transparent" />
      </div>
    );
  }

  if (error || !prefs) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FCF7F4] p-4">
        <div className="max-w-md rounded-2xl border border-[#EDE7EA] bg-white p-8 text-center shadow-sm">
          <ShieldCheck className="mx-auto mb-3 h-10 w-10 text-[#A4285E]" />
          <h1 className="text-base font-bold text-[#181617]">Preference Link Unavailable</h1>
          <p className="mt-1 text-sm text-[#7D7579]">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FCF7F4] p-4">
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-[#EDE7EA] bg-white shadow-sm">
        <div
          className="px-6 py-6 text-white"
          style={{ background: 'linear-gradient(135deg, #2A0A18 0%, #A4285E 100%)' }}
        >
          <div className="text-xs font-bold tracking-wider text-white/75 uppercase">
            {prefs.organizationName}
          </div>
          <h1
            className="mt-1 text-xl font-bold"
            style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
          >
            Communication &amp; DND Preferences
          </h1>
          <p className="mt-1 text-xs text-white/80">
            {[prefs.maskedEmail, prefs.maskedPhone].filter(Boolean).join(' · ') ||
              'Patient Contact Record'}
          </p>
        </div>

        <div className="space-y-5 p-6">
          {savedNotice ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              {savedNotice}
            </div>
          ) : null}

          <div className="space-y-3">
            {[
              {
                key: 'emailOptIn' as const,
                label: 'Email Updates & Offers',
                description: 'Treatment guides, appointment summaries, and seasonal offers',
                icon: Mail,
                value: prefs.emailOptIn,
              },
              {
                key: 'whatsappOptIn' as const,
                label: 'WhatsApp Messages',
                description: 'Care check-ins, reminders, and follow-up messages',
                icon: MessageSquare,
                value: prefs.whatsappOptIn,
              },
              {
                key: 'voiceOptIn' as const,
                label: 'Clinic Voice Calls',
                description: 'Consultation confirmation & concierge follow-up calls',
                icon: PhoneOff,
                value: prefs.voiceOptIn,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-4 rounded-2xl border border-[#EDE7EA] bg-[#FAF7F5] px-4 py-3"
                >
                  <div className="flex items-start gap-3">
                    <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#A4285E]" />
                    <div>
                      <div className="text-sm font-semibold text-[#181617]">{item.label}</div>
                      <div className="text-xs text-[#7D7579]">{item.description}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      savePatch(
                        { [item.key]: !item.value, dnd: false },
                        `${item.label} ${!item.value ? 'enabled' : 'disabled'}.`,
                      )
                    }
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                      item.value && !prefs.dnd
                        ? 'bg-[#A4285E] text-white'
                        : 'border border-[#DDD5D9] bg-white text-[#5A5256]'
                    }`}
                  >
                    {item.value && !prefs.dnd ? 'Subscribed' : 'Opted Out'}
                  </button>
                </div>
              );
            })}
          </div>

          <div className="border-t border-[#F0EAE6] pt-4">
            <button
              type="button"
              disabled={saving || prefs.dnd}
              onClick={() =>
                savePatch(
                  { channel: 'all', dnd: true },
                  'You have been placed on full Do-Not-Disturb across all channels.',
                )
              }
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 py-2.5 text-xs font-bold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-60"
            >
              <BellOff className="h-4 w-4" />
              {prefs.dnd ? 'Full Do-Not-Disturb Active' : 'Unsubscribe from All Channels (DND)'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
