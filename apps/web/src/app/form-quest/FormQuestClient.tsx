'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Calendar, CheckCircle2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { ApiClientError, apiClient } from '@/lib/api-client';

const CONCERNS = [
  'Laser Hair Reduction',
  'Acne & Scar Revision',
  'Pigmentation & Melasma',
  'Anti-Aging & HydraFacial',
  'Hair Fall / PRP Therapy',
];

export function FormQuestClient() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [concern, setConcern] = useState(CONCERNS[0] ?? 'Laser Hair Reduction');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [recommendation, setRecommendation] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiClient.post<{ reply: string }>('/public/chatbot/aura-clinic', {
        message: `New patient skin/hair assessment: Concern is "${concern}". Notes: ${notes || 'None'}. Recommend initial next steps warmly.`,
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        concern,
      });
      setRecommendation(res.reply);
      toast.success('Consultation request received!');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to submit assessment.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FCF7F4] p-4 sm:p-10">
      <div className="mx-auto max-w-2xl overflow-hidden rounded-3xl border border-[#EDE7EA] bg-white shadow-sm">
        <div
          className="px-7 py-7 text-white"
          style={{ background: 'linear-gradient(135deg, #2A0A18 0%, #A4285E 100%)' }}
        >
          <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">
            <Sparkles className="h-3.5 w-3.5 text-[#F9A8D4]" />
            Aura Laser &amp; Cosmetic Clinic
          </div>
          <h1
            className="mt-3 text-2xl font-bold"
            style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
          >
            Personalized Skin &amp; Laser Assessment
          </h1>
          <p className="mt-1 text-sm text-white/80">
            Share your goals to receive instant Aura dermatologist-guided next steps.
          </p>
        </div>

        <div className="p-7">
          {recommendation ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-700">
                <CheckCircle2 className="h-5 w-5" />
                <span className="font-bold">Thank you, {name}! Your inquiry is saved.</span>
              </div>
              <div className="rounded-2xl border border-[#FBCFE8] bg-[#FDF2F8] p-4 text-sm leading-relaxed whitespace-pre-line text-[#181617]">
                {recommendation}
              </div>
              <div className="flex flex-wrap gap-3">
                <Link
                  href="/book"
                  className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white"
                  style={{ background: 'linear-gradient(135deg, #A4285E, #CB3273)' }}
                >
                  <Calendar className="h-4 w-4" />
                  Pick an Appointment Slot
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#3F3A3C]">
                    Full Name
                  </label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Priya Mehta"
                    className="w-full rounded-xl border border-[#EDE7EA] bg-[#FAF7F5] px-3 py-2 text-sm outline-none focus:border-[#A4285E] focus:bg-white"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#3F3A3C]">
                    Phone / WhatsApp
                  </label>
                  <input
                    required
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full rounded-xl border border-[#EDE7EA] bg-[#FAF7F5] px-3 py-2 text-sm outline-none focus:border-[#A4285E] focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3F3A3C]">
                  Email (optional)
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="priya@example.com"
                  className="w-full rounded-xl border border-[#EDE7EA] bg-[#FAF7F5] px-3 py-2 text-sm outline-none focus:border-[#A4285E] focus:bg-white"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3F3A3C]">
                  Primary Aesthetic Goal
                </label>
                <div className="grid gap-2 sm:grid-cols-2">
                  {CONCERNS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setConcern(c)}
                      className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                        concern === c
                          ? 'border-[#A4285E] bg-[#FDF3F8] text-[#A4285E]'
                          : 'border-[#EDE7EA] text-[#3F3A3C] hover:bg-[#FAF7F5]'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#3F3A3C]">
                  Additional Notes (optional)
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Preferred branch or treatment questions…"
                  className="w-full rounded-xl border border-[#EDE7EA] bg-[#FAF7F5] px-3 py-2 text-sm outline-none focus:border-[#A4285E] focus:bg-white"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-60"
                style={{ background: 'linear-gradient(135deg, #A4285E, #CB3273)' }}
              >
                <Sparkles className="h-4 w-4" />
                {submitting ? 'Generating Recommendation…' : 'Get Personalized Care Plan'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
