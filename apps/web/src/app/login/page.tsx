'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Lock, Mail, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth, type AuthUser } from '@/contexts/AuthContext';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { homePathForRole } from '@/lib/permissions';

export default function LoginPage() {
  const router = useRouter();
  const { user, loading, setUser } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!loading && user) {
      router.replace(homePathForRole(user.role));
    }
  }, [loading, user, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!identifier.trim() || !password) {
      toast.error('Enter your email or username and password.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await apiClient.post<{ user: AuthUser }>('/auth/login', {
        identifier: identifier.trim(),
        password,
      });
      setUser(result.user);
      toast.success(`Welcome back, ${result.user.firstName || result.user.username}`);
      router.replace(homePathForRole(result.user.role));
    } catch (err) {
      if (err instanceof ApiClientError) {
        toast.error(err.message);
      } else {
        toast.error('Unable to sign in right now.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen bg-[#FCF7F4]">
      {/* Left Brand Showcase Panel */}
      <div
        className="hidden w-[44%] flex-col justify-between p-10 text-white lg:flex"
        style={{ background: 'linear-gradient(155deg, #2A0A18 0%, #7A1A45 55%, #CB3273 100%)' }}
      >
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3.5 py-1.5 text-xs font-semibold backdrop-blur-sm">
            <Sparkles className="h-3.5 w-3.5 text-[#F9A8D4]" />
            Aura Laser &amp; Cosmetic Clinic
          </div>
          <h1
            className="mt-8 text-3xl font-bold leading-tight tracking-tight"
            style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
          >
            Aura AI Clinic OS &amp; Growth Platform
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-white/80">
            Unified patient journey orchestration, omnichannel WhatsApp &amp; social inbox, AI voice
            telecalling, consultation scheduling, and brand visibility analytics.
          </p>
        </div>

        <div className="space-y-4">
          <div className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-sm">
            <div className="text-xs font-bold uppercase tracking-wider text-[#F9A8D4]">
              Role-Aware Workspaces
            </div>
            <p className="mt-1 text-xs leading-relaxed text-white/85">
              Clinic Admins manage multi-branch operations, AI quotas, consent governance, and
              campaigns; Executives launch straight into the CallHub Dialer.
            </p>
          </div>
          <div className="text-[11px] text-white/60">
            Built for Aura Clinic by Dreamsdesign · Encrypted Session Security
          </div>
        </div>
      </div>

      {/* Right Sign-In Form */}
      <div className="flex flex-1 flex-col items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md rounded-3xl border border-[#EDE7EA] bg-white p-8 shadow-sm">
          <div className="mb-7 flex items-center gap-3">
            <div
              className="flex h-11 w-11 items-center justify-center rounded-2xl text-white shadow-sm"
              style={{ background: 'linear-gradient(135deg, #A4285E, #CB3273)' }}
            >
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2
                className="text-xl font-bold text-[#181617]"
                style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
              >
                Sign in to Aura AI
              </h2>
              <p className="text-xs text-[#7D7579]">Enter your clinic team credentials</p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="login-identifier"
                className="mb-1.5 block text-xs font-semibold text-[#3F3A3C]"
              >
                Email or Username
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#9A9296]" />
                <input
                  id="login-identifier"
                  type="text"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="admin@auraclinic.in"
                  className="w-full rounded-xl border border-[#E5DEE2] bg-[#FAF7F5] py-2.5 pr-3.5 pl-10 text-sm text-[#181617] outline-none transition-colors focus:border-[#A4285E] focus:bg-white"
                  required
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1.5 block text-xs font-semibold text-[#3F3A3C]"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#9A9296]" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-[#E5DEE2] bg-[#FAF7F5] py-2.5 pr-10 pl-10 text-sm text-[#181617] outline-none transition-colors focus:border-[#A4285E] focus:bg-white"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded p-1 text-[#9A9296] hover:text-[#3F3A3C]"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-95 disabled:opacity-60"
              style={{ background: 'linear-gradient(135deg, #A4285E, #CB3273)' }}
            >
              {submitting ? 'Signing in…' : 'Sign In'}
            </button>
          </form>

          <p className="mt-6 text-center text-[11px] text-[#9A9296]">
            Need team access? Ask your Aura Clinic Administrator for an invitation link.
          </p>
        </div>
      </div>
    </div>
  );
}
