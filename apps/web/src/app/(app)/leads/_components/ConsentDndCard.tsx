'use client';

import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellOff, Mail, MessageCircle, PhoneCall, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardHead, Spinner } from '@/components/common';
import { ApiClientError, apiClient } from '@/lib/api-client';
import type { ContactConsentDto } from './types';

interface ConsentDndCardProps {
  contactId: number;
  email?: string | null;
  phone?: string | null;
  phoneE164?: string | null;
  doNotCall?: boolean;
  initialConsent?: ContactConsentDto | null;
  compact?: boolean;
}

type ConsentToggleField = 'emailOptIn' | 'whatsappOptIn' | 'voiceOptIn' | 'dnd';

export function ConsentDndCard({
  contactId,
  email,
  phone,
  phoneE164,
  doNotCall = false,
  initialConsent = null,
  compact = false,
}: ConsentDndCardProps) {
  const queryClient = useQueryClient();

  const cleanEmail = email && email.includes('@') ? email.trim() : null;
  const cleanPhone = (phoneE164 || phone || '').trim();
  const validPhone = cleanPhone.length >= 5 ? cleanPhone : null;
  const canLookup = Boolean(cleanEmail || validPhone);

  const consentQuery = useQuery({
    queryKey: ['consent', contactId, cleanEmail, validPhone],
    enabled: canLookup,
    staleTime: 30_000,
    queryFn: async (): Promise<ContactConsentDto | null> => {
      const params = new URLSearchParams();
      if (cleanEmail) params.set('email', cleanEmail);
      if (validPhone) params.set(phoneE164 ? 'phoneE164' : 'phone', validPhone);
      try {
        return await apiClient.get<ContactConsentDto>(`/consent?${params.toString()}`);
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 404) {
          return null;
        }
        throw err;
      }
    },
  });

  const consent = consentQuery.data ?? initialConsent;
  const emailOptIn = consent ? consent.emailOptIn : true;
  const whatsappOptIn = consent ? consent.whatsappOptIn : true;
  const voiceOptIn = consent ? consent.voiceOptIn : !doNotCall;
  const dnd = consent ? consent.dnd : doNotCall;

  const updateConsent = useMutation({
    mutationFn: async (patch: Partial<Record<ConsentToggleField, boolean>>) => {
      const updated = await apiClient.patch<ContactConsentDto>('/consent', {
        contactId,
        ...patch,
        source: 'crm_panel',
      });
      if (patch.dnd !== undefined || patch.voiceOptIn !== undefined) {
        const nextDnc = Boolean(updated.dnd || !updated.voiceOptIn);
        await apiClient.patch(`/contacts/${contactId}`, { doNotCall: nextDnc });
      }
      return updated;
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(['consent', contactId, cleanEmail, validPhone], updated);
      void queryClient.invalidateQueries({ queryKey: ['contact', contactId] });
      void queryClient.invalidateQueries({ queryKey: ['contacts'] });
      toast.success(
        updated.dnd
          ? 'Global DND enabled — all automated outreach paused'
          : 'Communication consent preferences updated',
      );
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to update consent preferences');
    },
  });

  const rows: Array<{
    field: ConsentToggleField;
    label: string;
    description: string;
    checked: boolean;
    icon: React.ComponentType<{ className?: string }>;
    dangerWhenTrue?: boolean;
  }> = [
    {
      field: 'emailOptIn',
      label: 'Email Opt-In',
      description: 'Allow appointment reminders & follow-up emails',
      checked: emailOptIn,
      icon: Mail,
    },
    {
      field: 'whatsappOptIn',
      label: 'WhatsApp Opt-In',
      description: 'Allow clinic WhatsApp updates & booking links',
      checked: whatsappOptIn,
      icon: MessageCircle,
    },
    {
      field: 'voiceOptIn',
      label: 'Voice / AI Call Opt-In',
      description: 'Allow outbound voice calls from Aura Dialer',
      checked: voiceOptIn,
      icon: PhoneCall,
    },
    {
      field: 'dnd',
      label: 'Global Do Not Disturb (DND)',
      description: 'Block all outbound Email, WhatsApp & Voice calls',
      checked: dnd,
      icon: BellOff,
      dangerWhenTrue: true,
    },
  ];

  return (
    <Card className={compact ? 'p-4' : ''}>
      <CardHead
        title="Consent & DND"
        hint={dnd ? 'Global DND is active' : 'Channel-level outreach permissions'}
      >
        <span
          className={`co-chip ${dnd ? 'co-c-r' : 'co-c-g'}`}
          title={dnd ? 'All outreach blocked' : 'Consent registry active'}
        >
          {dnd ? <BellOff className="h-3 w-3" /> : <ShieldCheck className="h-3 w-3" />}
          {dnd ? 'DND Active' : 'Compliant'}
        </span>
      </CardHead>

      {!canLookup ? (
        <p className="co-xs co-mut">
          Add an email address or phone number to manage channel consent and DND preferences.
        </p>
      ) : consentQuery.isLoading && !consent ? (
        <Spinner label="Loading consent status…" />
      ) : consentQuery.isError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {consentQuery.error instanceof Error
            ? consentQuery.error.message
            : 'Unable to load consent registry'}
        </div>
      ) : (
        <div className="space-y-2.5">
          {rows.map((row) => {
            const Icon = row.icon;
            const isDanger = row.dangerWhenTrue && row.checked;
            return (
              <div
                key={row.field}
                className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 transition-colors ${
                  isDanger
                    ? 'border-red-200 bg-red-50/70'
                    : 'border-[#F3D9E5] bg-[#FFFCFD]'
                }`}
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <div
                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                      isDanger
                        ? 'bg-red-100 text-red-700'
                        : row.checked
                          ? 'bg-[#FDF2F8] text-[#A4285E]'
                          : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-semibold text-slate-900">{row.label}</div>
                    {!compact ? (
                      <div className="text-[11px] text-slate-500">{row.description}</div>
                    ) : null}
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={row.checked}
                  aria-label={row.label}
                  disabled={updateConsent.isPending}
                  onClick={() => updateConsent.mutate({ [row.field]: !row.checked })}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-50 ${
                    isDanger
                      ? 'border-red-600 bg-red-600'
                      : row.checked
                        ? 'border-[#A4285E] bg-[#A4285E]'
                        : 'border-slate-300 bg-slate-200'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                      row.checked ? 'translate-x-4' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            );
          })}

          {consent?.source ? (
            <div className="pt-1 text-[11px] text-slate-500">
              Registry source: <span className="font-semibold text-slate-700">{consent.source}</span>
            </div>
          ) : null}
        </div>
      )}
    </Card>
  );
}
