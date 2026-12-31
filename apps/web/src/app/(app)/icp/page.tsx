'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Target, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  Card,
  CardHead,
  EmptyState,
  ErrorState,
  Modal,
  PageHead,
  Spinner,
  StatusChip,
} from '@/components/common';
import { ApiClientError, apiClient } from '@/lib/api-client';

interface IcpItem {
  id: number;
  name: string;
  companySize: string | null;
  roles: string[] | null;
  industries: string[] | null;
  markets: string[] | null;
  active: boolean;
}

export default function IcpManagerPage() {
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [companySize, setCompanySize] = useState('');
  const [rolesText, setRolesText] = useState('');
  const [industriesText, setIndustriesText] = useState('');
  const [marketsText, setMarketsText] = useState('');

  const query = useQuery({
    queryKey: ['icps'],
    queryFn: () => apiClient.get<IcpItem[]>('/icps'),
    staleTime: 60_000,
  });

  const createMut = useMutation({
    mutationFn: () =>
      apiClient.post('/icps', {
        name,
        companySize: companySize || null,
        roles: rolesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        industries: industriesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        markets: marketsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      }),
    onSuccess: () => {
      toast.success('ICP profile created');
      setModalOpen(false);
      setName('');
      setCompanySize('');
      setRolesText('');
      setIndustriesText('');
      setMarketsText('');
      void queryClient.invalidateQueries({ queryKey: ['icps'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to save ICP');
    },
  });

  const toggleMut = useMutation({
    mutationFn: (item: IcpItem) => apiClient.patch(`/icps/${item.id}`, { active: !item.active }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['icps'] }),
  });

  const deleteMut = useMutation({
    mutationFn: (id: number) => apiClient.delete(`/icps/${id}`),
    onSuccess: () => {
      toast.success('ICP deleted');
      void queryClient.invalidateQueries({ queryKey: ['icps'] });
    },
  });

  const items = query.data ?? [];

  return (
    <div className="clinic-os space-y-5">
      <PageHead
        title="Ideal Patient & Partner Profiles (ICPs)"
        subtitle="Define target patient segments, beauty clinics, and salon partnership criteria"
      >
        <button
          type="button"
          className="co-btn co-btn-primary"
          onClick={() => setModalOpen(true)}
        >
          <Plus className="h-4 w-4" />
          New ICP
        </button>
      </PageHead>

      {query.isLoading ? (
        <Spinner label="Loading ICP profiles…" />
      ) : query.isError ? (
        <ErrorState
          title="Unable to load ICP segments"
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState title="No Ideal Customer Profiles defined yet" />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((icp) => (
            <Card key={icp.id}>
              <CardHead title={icp.name} hint={icp.companySize || 'Custom segment'}>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="co-btn co-btn-sm"
                    onClick={() => toggleMut.mutate(icp)}
                  >
                    <StatusChip status={icp.active ? 'active' : 'inactive'} />
                  </button>
                  <button
                    type="button"
                    className="co-btn co-btn-sm"
                    onClick={() => deleteMut.mutate(icp.id)}
                    aria-label="Delete ICP"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-red-600" />
                  </button>
                </div>
              </CardHead>
              <div className="space-y-2 text-xs text-[#5A5256]">
                <div className="flex items-center gap-1.5">
                  <Target className="h-3.5 w-3.5 text-[#A4285E]" />
                  <span>
                    <strong>Roles:</strong> {(icp.roles ?? []).join(', ') || 'Any'}
                  </span>
                </div>
                <div>
                  <strong>Industries / Treatments:</strong>{' '}
                  {(icp.industries ?? []).join(', ') || 'All'}
                </div>
                <div>
                  <strong>Markets:</strong> {(icp.markets ?? []).join(', ') || 'Pan-India'}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {modalOpen ? (
        <Modal title="Create ICP Segment" onClose={() => setModalOpen(false)} width={480}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMut.mutate();
            }}
            className="space-y-3"
          >
            <input
              required
              placeholder="Segment Name (e.g. Bridal Skincare & Laser Package)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <input
              placeholder="Clinic / Organization Size (optional)"
              value={companySize}
              onChange={(e) => setCompanySize(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <input
              placeholder="Roles (comma separated)"
              value={rolesText}
              onChange={(e) => setRolesText(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <input
              placeholder="Industries or Treatments (comma separated)"
              value={industriesText}
              onChange={(e) => setIndustriesText(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <input
              placeholder="Cities / Markets (comma separated)"
              value={marketsText}
              onChange={(e) => setMarketsText(e.target.value)}
              className="w-full rounded-xl border border-[#EDE7EA] px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="co-btn" onClick={() => setModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="co-btn co-btn-primary" disabled={createMut.isPending}>
                Save ICP
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
