'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, Clock, MapPin, Sparkles, Video } from 'lucide-react';
import { ErrorState, Spinner } from '@/components/common';
import { ApiClientError, apiClient } from '@/lib/api-client';

interface BookingBranch {
  id: number;
  name: string;
  code: string;
  city: string | null;
  address: string | null;
  phone: string | null;
  isDefault: boolean;
}

interface PublicBookingConfig {
  organization: {
    name: string;
    slug: string;
    brandColor: string;
    logoUrl: string | null;
    timezone: string;
  };
  clinicName: string;
  tagline: string | null;
  website: string | null;
  phone: string | null;
  branches: BookingBranch[];
  treatments?: Array<{ name?: string; duration?: number; price?: number }>;
}

export function BookingClient() {
  const [bookingTab, setBookingTab] = useState<'consultation' | 'partnership'>('consultation');
  const [config, setConfig] = useState<PublicBookingConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get<PublicBookingConfig>('/public/booking-config/aura-clinic');
      setConfig(res);
    } catch (err) {
      setConfig(null);
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to load clinic booking configuration',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FCF7F4] p-6">
        <Spinner label="Loading clinic booking schedule…" />
      </div>
    );
  }

  if (error || !config) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FCF7F4] p-6">
        <div className="w-full max-w-md">
          <ErrorState
            title="Booking configuration unavailable"
            error={new Error(error || 'Clinic booking config was not returned by server')}
            onRetry={() => void loadConfig()}
          />
        </div>
      </div>
    );
  }

  const clinicName = config.clinicName || config.organization.name;
  const branches = config.branches ?? [];
  const calUrl =
    bookingTab === 'consultation'
      ? `https://cal.com/${encodeURIComponent(config.organization.slug)}/30min?embed=true`
      : `https://cal.com/${encodeURIComponent(config.organization.slug)}/partnership?embed=true`;

  return (
    <div
      className="flex min-h-screen flex-col"
      style={{ background: 'linear-gradient(160deg, #2A0A18 0%, #7A1A45 60%, #A4285E 100%)' }}
    >
      {/* Top Navbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-6 py-4">
        <div className="flex items-center gap-2.5">
          <div
            className="flex h-8 w-8 items-center justify-center rounded-lg text-white"
            style={{ background: 'linear-gradient(135deg, #A4285E, #CB3273)' }}
          >
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <div
              className="text-sm font-bold text-white"
              style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
            >
              {clinicName}
            </div>
            {config.tagline ? (
              <div className="text-[11px] text-white/60">{config.tagline}</div>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-1.5 rounded-xl bg-white/10 p-1">
          <button
            type="button"
            onClick={() => setBookingTab('consultation')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
              bookingTab === 'consultation'
                ? 'bg-[#CB3273] text-white shadow-sm'
                : 'text-white/75 hover:text-white'
            }`}
          >
            Clinic Consultation
          </button>
          <button
            type="button"
            onClick={() => setBookingTab('partnership')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
              bookingTab === 'partnership'
                ? 'bg-[#7C3AED] text-white shadow-sm'
                : 'text-white/75 hover:text-white'
            }`}
          >
            Partner Session
          </button>
        </div>
      </div>

      {/* Main Card */}
      <div className="flex flex-1 items-start justify-center px-4 py-8">
        <div className="w-full max-w-5xl overflow-hidden rounded-3xl bg-white shadow-2xl">
          <div className="flex flex-col md:flex-row">
            {/* Left Info Sidebar */}
            <div
              className="shrink-0 p-8 md:w-72"
              style={{
                background:
                  bookingTab === 'consultation'
                    ? 'linear-gradient(160deg, #4D122C 0%, #2A0A18 100%)'
                    : 'linear-gradient(160deg, #6B21A8 0%, #1E1B4B 100%)',
              }}
            >
              <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-white/10 text-lg font-bold text-white">
                {clinicName.slice(0, 2).toUpperCase()}
              </div>
              <div className="mb-1 text-lg font-bold text-white">{clinicName}</div>
              {config.phone ? (
                <div className="mb-4 text-[13px] font-semibold text-[#F472B6]">{config.phone}</div>
              ) : null}

              <p className="mb-6 text-[13px] leading-relaxed text-white/75">
                {bookingTab === 'consultation'
                  ? 'Schedule a personalized 30-minute consultation with our clinic team.'
                  : 'Book a 30-minute clinic & brand partnership discussion online.'}
              </p>

              <div className="space-y-3 text-[13px] text-white">
                <div className="flex items-center gap-2.5">
                  <Clock className="h-4 w-4 shrink-0 text-[#F472B6]" />
                  <span>30 minutes</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Video className="h-4 w-4 shrink-0 text-[#F472B6]" />
                  <span>Google Meet / In-Clinic</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Calendar className="h-4 w-4 shrink-0 text-[#F472B6]" />
                  <span>Timezone: {config.organization.timezone}</span>
                </div>
                {branches.length > 0 ? (
                  <div className="pt-2">
                    <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-white/50">
                      Available Branches
                    </div>
                    <div className="space-y-1.5">
                      {branches.map((b) => (
                        <div key={b.id} className="flex items-start gap-2 text-xs text-white/80">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F472B6]" />
                          <span>
                            {b.name}
                            {b.city ? ` (${b.city})` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            {/* Right Scheduler Embed */}
            <div className="flex min-w-0 flex-1 flex-col p-6 md:p-8">
              <div className="mb-4">
                <h1
                  className="text-[17px] font-bold text-[#181617]"
                  style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
                >
                  {bookingTab === 'consultation'
                    ? 'Schedule Clinic Consultation'
                    : 'Schedule Partner Session'}
                </h1>
                <p className="mt-0.5 text-[13px] text-[#7D7579]">
                  Pick a slot that works for you — calendar invite and confirmation are sent
                  automatically.
                </p>
              </div>
              <div className="overflow-hidden rounded-2xl border border-[#EDE7EA]">
                <iframe
                  key={calUrl}
                  src={calUrl}
                  title="Aura Clinic Consultation Calendar"
                  className="h-[680px] w-full border-0"
                  allow="payment"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="py-4 text-center text-[11px] text-white/50">
        Powered by Aura AI · {clinicName}
      </div>
    </div>
  );
}
