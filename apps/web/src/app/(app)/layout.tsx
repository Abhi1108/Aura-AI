'use client';

import React, { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ErrorBoundary, Spinner } from '@/components/common';
import { AppShell } from '@/components/layout/AppShell';
import { useAuth } from '@/contexts/AuthContext';
import { BranchProvider } from '@/contexts/BranchContext';
import { canAccessPath, homePathForRole } from '@/lib/permissions';

export default function AuthenticatedAppLayout({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const authorized = user ? canAccessPath(user.role, pathname) : false;

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace('/login');
      return;
    }
    if (!authorized) {
      router.replace(homePathForRole(user.role));
    }
  }, [loading, user, authorized, router]);

  if (loading || !user || !authorized) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FCF7F4]">
        <Spinner label="Loading Aura workspace…" />
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <BranchProvider>
        <AppShell>{children}</AppShell>
      </BranchProvider>
    </ErrorBoundary>
  );
}
