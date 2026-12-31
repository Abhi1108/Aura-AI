'use client';

import React, { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Lock, Phone, Sparkles, UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth, type AuthUser } from '@/contexts/AuthContext';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { homePathForRole } from '@/lib/permissions';

export default function AcceptInvitePage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const { setUser } = useAuth();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!params?.token) return;
    setSubmitting(true);
    try {
      const res = await apiClient.post<{ user: AuthUser }>('/auth/accept-invite', {
        token: params.token,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone.trim() || undefined,
        password,
      });
      setUser(res.user);
      toast.success('Account activated! Welcome to Aura AI.');
      router.replace(homePathForRole(res.user.role));
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to accept invite.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FCF7F4] p-6">
      <div className="w-full max-w-md rounded-3xl border border-[#EDE7EA] bg-white p-8 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <div
            className="flex h-11 w-11 items-center justify-center rounded-2xl text-white shadow-sm"
            style={{ background: 'linear-gradient(135deg, #A4285E, #CB3273)' }}
          >
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h1
              className="text-xl font-bold text-[#181617]"
              style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
            >
              Join Aura AI Team
            </h1>
            <p className="text-xs text-[#7D7579]">Complete your profile to activate access</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#3F3A3C]">
                First Name
              </label>
              <input
                type="text"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                required
                placeholder="Riya"
                className="w-full rounded-xl border border-[#E5DEE2] bg-[#FAF7F5] px-3 py-2 text-sm text-[#181617] outline-none focus:border-[#A4285E] focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#3F3A3C]">Last Name</label>
              <input
                type="text"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Patel"
                className="w-full rounded-xl border border-[#E5DEE2] bg-[#FAF7F5] px-3 py-2 text-sm text-[#181617] outline-none focus:border-[#A4285E] focus:bg-white"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#3F3A3C]">
              Phone (optional)
            </label>
            <div className="relative">
              <Phone className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#9A9296]" />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full rounded-xl border border-[#E5DEE2] bg-[#FAF7F5] py-2 pr-3 pl-10 text-sm text-[#181617] outline-none focus:border-[#A4285E] focus:bg-white"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#3F3A3C]">
              Create Password (min 8 chars)
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#9A9296]" />
              <input
                type="password"
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                placeholder="••••••••"
                className="w-full rounded-xl border border-[#E5DEE2] bg-[#FAF7F5] py-2 pr-3 pl-10 text-sm text-[#181617] outline-none focus:border-[#A4285E] focus:bg-white"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-60"
            style={{ background: 'linear-gradient(135deg, #A4285E, #CB3273)' }}
          >
            <UserCheck className="h-4 w-4" />
            {submitting ? 'Activating Account…' : 'Activate Account'}
          </button>
        </form>

        <div className="mt-5 text-center text-xs text-[#7D7579]">
          Already registered?{' '}
          <Link href="/login" className="font-semibold text-[#A4285E] hover:underline">
            Sign in instead
          </Link>
        </div>
      </div>
    </div>
  );
}
