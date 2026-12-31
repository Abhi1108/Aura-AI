'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useMutation } from '@tanstack/react-query';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Loader2,
  Mail,
  Phone,
  Save,
  Settings,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import { toast } from 'sonner';
import { Avatar, Card, CardHead, PageHead, Spinner, StatusChip } from '@/components/common';
import { useAuth, type AuthUser } from '@/contexts/AuthContext';
import { useBranch } from '@/contexts/BranchContext';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { canAccessPath, roleLabel } from '@/lib/permissions';

interface UpdateProfilePayload {
  firstName: string;
  lastName: string;
  phone: string | null;
}

export default function WorkspaceSettingsPage() {
  const { user, loading, refreshUser, setUser } = useAuth();
  const { branches } = useBranch();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');

  useEffect(() => {
    if (!user) return;
    setFirstName(user.firstName ?? '');
    setLastName(user.lastName ?? '');
    setPhone(user.phone ?? '');
  }, [user]);

  const updateProfileMut = useMutation({
    mutationFn: (payload: UpdateProfilePayload) =>
      apiClient.patch<{ user: AuthUser }>('/auth/me', payload),
    onSuccess: async (res) => {
      setUser(res.user);
      await refreshUser();
      toast.success('Profile updated successfully');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to update profile');
    },
  });

  if (loading || !user) {
    return (
      <div className="clinic-os">
        <Spinner label="Loading workspace settings…" />
      </div>
    );
  }

  const isAdmin = user.role === 'admin';
  const canOpenClinicSettings = canAccessPath(user.role, '/clinic/settings');
  const assignedBranch = user.branchId
    ? branches.find((b) => b.id === user.branchId)?.name ?? `Branch #${user.branchId}`
    : 'All Branches';

  const trimmedFirst = firstName.trim();
  const trimmedLast = lastName.trim();
  const trimmedPhone = phone.trim();
  const isDirty =
    trimmedFirst !== (user.firstName ?? '') ||
    trimmedLast !== (user.lastName ?? '') ||
    trimmedPhone !== (user.phone ?? '');

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!trimmedFirst) {
      toast.error('First name is required');
      return;
    }
    updateProfileMut.mutate({
      firstName: trimmedFirst,
      lastName: trimmedLast,
      phone: trimmedPhone ? trimmedPhone : null,
    });
  }

  return (
    <div className="clinic-os">
      <PageHead
        title="Workspace Settings"
        subtitle="Manage your personal profile, organization identity, and clinic configuration shortcuts."
      >
        {canOpenClinicSettings ? (
          <Link href="/clinic/settings" className="co-btn co-btn-sm">
            <Settings size={14} /> Clinic Settings
          </Link>
        ) : null}
        {isAdmin ? (
          <Link href="/admin" className="co-btn co-btn-primary co-btn-sm">
            <ShieldCheck size={14} /> Administration
          </Link>
        ) : null}
      </PageHead>

      <div className="co-split">
        <div className="co-grid">
          <Card rise="co-rise co-rise-1">
            <CardHead
              title="Personal Information"
              hint="Update your display name and direct contact phone"
            >
              <span className="co-chip co-c-p">{roleLabel(user.role)}</span>
            </CardHead>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex items-center gap-4 rounded-xl border border-[#F3D9E5] bg-[#FDF3F8]/60 p-3.5">
                <Avatar first={firstName || user.firstName} last={lastName || user.lastName} size="lg" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-semibold text-[#0F172A]">
                    {[trimmedFirst, trimmedLast].filter(Boolean).join(' ') || user.email}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#475569]">
                    <span className="truncate">{user.email}</span>
                    {user.username ? (
                      <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-[#A4285E] border border-[#F3D9E5]">
                        @{user.username}
                      </span>
                    ) : null}
                  </div>
                </div>
                <StatusChip status={user.isActive ? 'active' : 'inactive'} />
              </div>

              <div className="co-form-grid">
                <div className="co-field">
                  <label className="co-label" htmlFor="ws-first-name">
                    First Name *
                  </label>
                  <input
                    id="ws-first-name"
                    type="text"
                    required
                    maxLength={120}
                    className="co-input"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="First name"
                  />
                </div>

                <div className="co-field">
                  <label className="co-label" htmlFor="ws-last-name">
                    Last Name
                  </label>
                  <input
                    id="ws-last-name"
                    type="text"
                    maxLength={120}
                    className="co-input"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Last name"
                  />
                </div>

                <div className="co-field">
                  <label className="co-label" htmlFor="ws-phone">
                    <Phone size={11} className="mr-1 inline" />
                    Phone Number
                  </label>
                  <input
                    id="ws-phone"
                    type="tel"
                    maxLength={40}
                    className="co-input"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98250 12345"
                  />
                </div>

                <div className="co-field">
                  <label className="co-label" htmlFor="ws-email">
                    <Mail size={11} className="mr-1 inline" />
                    Email Address
                  </label>
                  <input
                    id="ws-email"
                    type="email"
                    className="co-input bg-slate-50 text-slate-500 cursor-not-allowed"
                    value={user.email}
                    disabled
                    readOnly
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="co-xs co-mut">
                  Changes sync immediately across your Aura AI session.
                </span>
                <button
                  type="submit"
                  className="co-btn co-btn-primary"
                  disabled={updateProfileMut.isPending || !trimmedFirst || !isDirty}
                >
                  {updateProfileMut.isPending ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Save size={14} />
                  )}
                  {updateProfileMut.isPending ? 'Saving…' : 'Save Profile'}
                </button>
              </div>
            </form>
          </Card>

          <Card rise="co-rise co-rise-2">
            <CardHead
              title="Organization & Role"
              hint="Your verified tenant workspace and access permissions"
            />
            <div className="co-list">
              <div className="co-list-item justify-between">
                <div className="flex items-center gap-2.5">
                  <Building2 size={16} className="text-[#A4285E] shrink-0" />
                  <div>
                    <div className="co-xs co-mut">Organization</div>
                    <div className="co-strong">{user.organizationName}</div>
                  </div>
                </div>
                <span className="co-chip co-c-n">Org #{user.organizationId}</span>
              </div>

              <div className="co-list-item justify-between">
                <div className="flex items-center gap-2.5">
                  <User size={16} className="text-[#A4285E] shrink-0" />
                  <div>
                    <div className="co-xs co-mut">Workspace Role</div>
                    <div className="co-strong">{roleLabel(user.role)}</div>
                  </div>
                </div>
                <span className="co-chip co-c-p">{roleLabel(user.role)}</span>
              </div>

              <div className="co-list-item justify-between">
                <div className="flex items-center gap-2.5">
                  <Sparkles size={16} className="text-[#A4285E] shrink-0" />
                  <div>
                    <div className="co-xs co-mut">Default Branch Scope</div>
                    <div className="co-strong">{assignedBranch}</div>
                  </div>
                </div>
                <span className="co-chip co-c-m">
                  {user.isVerified ? 'Verified Account' : 'Verification Pending'}
                </span>
              </div>
            </div>
          </Card>
        </div>

        <div className="co-grid">
          <Card rise="co-rise co-rise-2">
            <CardHead
              title="Quick Navigation"
              hint="Jump to clinic configuration and administration"
            />
            <div className="space-y-3">
              {canOpenClinicSettings ? (
                <Link
                  href="/clinic/settings"
                  className="flex items-start justify-between gap-3 rounded-xl border border-[#F3D9E5] bg-[#FFF9FC] p-3.5 transition-all hover:border-[#CB3273] hover:bg-[#FDF3F8]"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FBE9F1] text-[#A4285E]">
                      <Settings size={17} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#0F172A]">Clinic Settings</div>
                      <p className="mt-0.5 text-xs text-[#475569] leading-relaxed">
                        Clinic profile, treatments menu, operating hours, AI concierge notes, consent
                        &amp; integration status.
                      </p>
                    </div>
                  </div>
                  <ArrowRight size={16} className="mt-1 shrink-0 text-[#A4285E]" />
                </Link>
              ) : null}

              {isAdmin ? (
                <Link
                  href="/admin"
                  className="flex items-start justify-between gap-3 rounded-xl border border-[#F3D9E5] bg-[#FFF9FC] p-3.5 transition-all hover:border-[#CB3273] hover:bg-[#FDF3F8]"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FBE9F1] text-[#A4285E]">
                      <ShieldCheck size={17} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#0F172A]">Administration</div>
                      <p className="mt-0.5 text-xs text-[#475569] leading-relaxed">
                        Team members, role assignments, clinic branches, AI quotas, and security
                        audit logs.
                      </p>
                    </div>
                  </div>
                  <ArrowRight size={16} className="mt-1 shrink-0 text-[#A4285E]" />
                </Link>
              ) : null}

              <Link
                href="/clinic"
                className="flex items-start justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-white p-3.5 transition-all hover:border-[#CB3273] hover:bg-[#FFF9FC]"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F1F5F9] text-[#475569]">
                    <Sparkles size={17} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#0F172A]">Clinic Overview</div>
                    <p className="mt-0.5 text-xs text-[#475569] leading-relaxed">
                      Return to today&apos;s appointments, patient funnel, and daily clinic operations.
                    </p>
                  </div>
                </div>
                <ArrowRight size={16} className="mt-1 shrink-0 text-[#475569]" />
              </Link>
            </div>
          </Card>

          <Card rise="co-rise co-rise-3">
            <CardHead title="Workspace Security" />
            <div className="co-list">
              <div className="co-list-item">
                <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-[#15803D]" />
                <span>Authenticated via signed HTTP-only JWT session cookies</span>
              </div>
              <div className="co-list-item">
                <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-[#15803D]" />
                <span>Multi-tenant isolation enforced on every organization record</span>
              </div>
              <div className="co-list-item">
                <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-[#15803D]" />
                <span>Role-based access controls enforced server-side</span>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
