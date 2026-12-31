'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { apiClient } from '@/lib/api-client';
import { useAuthUser } from './AuthContext';

export interface BranchItem {
  id: number;
  organizationId: number;
  name: string;
  code: string;
  city: string | null;
  address: string | null;
  phone: string | null;
  isDefault: boolean;
  isActive: boolean;
}

interface BranchContextValue {
  branches: BranchItem[];
  selectedBranch: string;
  selectedBranchId: number | null;
  setSelectedBranch: (branchName: string) => void;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
}

const BranchContext = createContext<BranchContextValue | null>(null);

/** Loads and tracks the active clinic branch filter for authenticated views. */
export function BranchProvider({ children }: { children: ReactNode }) {
  const authUser = useAuthUser();
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [selectedBranch, setSelectedBranch] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchBranches = useCallback(async () => {
    if (!authUser) {
      setBranches([]);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const list = await apiClient.get<BranchItem[]>('/branches');
      const active = list.filter((b) => b.isActive);
      setBranches(active);

      setSelectedBranch((prev) => {
        if (prev && active.some((b) => b.name === prev)) return prev;
        const userBranch = authUser.branchId
          ? active.find((b) => b.id === authUser.branchId)
          : undefined;
        const defaultBranch = userBranch || active.find((b) => b.isDefault) || active[0];
        return defaultBranch?.name || '';
      });
    } catch (err) {
      setBranches([]);
      setError(err instanceof Error ? err.message : 'Unable to load clinic branches');
    } finally {
      setLoading(false);
    }
  }, [authUser]);

  useEffect(() => {
    void fetchBranches();
  }, [fetchBranches]);

  const selectedBranchId =
    branches.find((b) => b.name === selectedBranch)?.id ?? null;

  return (
    <BranchContext.Provider
      value={{
        branches,
        selectedBranch,
        selectedBranchId,
        setSelectedBranch,
        loading,
        error,
        refetch: fetchBranches,
      }}
    >
      {children}
    </BranchContext.Provider>
  );
}

/** Returns current clinic branch selection context. */
export function useBranch(): BranchContextValue {
  const ctx = useContext(BranchContext);
  if (!ctx) {
    throw new Error('useBranch must be used within BranchProvider');
  }
  return ctx;
}
