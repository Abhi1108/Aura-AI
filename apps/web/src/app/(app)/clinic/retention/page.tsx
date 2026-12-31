'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, PhoneCall, Repeat, Users } from 'lucide-react';
import {
  Card,
  CardHead,
  DataTable,
  EmptyState,
  ErrorState,
  KpiCard,
  PageHead,
  PillTabs,
  Spinner,
} from '@/components/common';
import { useBranch } from '@/contexts/BranchContext';
import { apiClient } from '@/lib/api-client';
import { dateLabel } from '@/lib/utils';

interface DormantPatient {
  id: number;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  pipelineStage: string;
  lastVisitAt: string | null;
  lastAppointmentAt: string | null;
  lastPackage: string | null;
}

interface RetentionResponse {
  days: number;
  cutoffDate: string;
  patients: DormantPatient[];
}

export default function ClinicRetentionPage() {
  const { selectedBranchId } = useBranch();
  const [days, setDays] = useState<'30' | '60' | '90'>('45' as '30' | '60' | '90');

  const query = useQuery({
    queryKey: ['clinic', 'retention', days, selectedBranchId],
    queryFn: () => {
      const params = new URLSearchParams({ days, limit: '100' });
      if (selectedBranchId) params.set('branchId', String(selectedBranchId));
      return apiClient.get<RetentionResponse>(`/clinic/retention?${params.toString()}`);
    },
    staleTime: 60_000,
  });

  const patients = query.data?.patients ?? [];

  return (
    <div className="clinic-os space-y-5">
      <PageHead
        title="Patient Retention & Recall"
        subtitle="Identify dormant patients due for maintenance sessions or follow-up check-ins"
      >
        <Link href="/clinic/dialer" className="co-btn co-btn-primary">
          <PhoneCall className="h-4 w-4" />
          Recall via Dialer
        </Link>
      </PageHead>

      <div className="grid gap-4 sm:grid-cols-2">
        <KpiCard label="Recall Candidates" value={patients.length} icon={Users} />
        <KpiCard
          label="Inactivity Window"
          value={`${days}+ days`}
          foot={
            query.data?.cutoffDate ? `Inactive since ${dateLabel(query.data.cutoffDate)}` : undefined
          }
          icon={Repeat}
        />
      </div>

      <PillTabs
        value={days}
        onChange={setDays}
        items={[
          { value: '30', label: '30+ Days Dormant' },
          { value: '60', label: '60+ Days Dormant' },
          { value: '90', label: '90+ Days Dormant' },
        ]}
      />

      <Card flush>
        <CardHead title="Due for Follow-Up Care" />
        {query.isLoading ? (
          <Spinner label="Scanning patient visit history…" />
        ) : query.isError ? (
          <div className="p-4">
            <ErrorState
              title="Unable to load retention candidates"
              error={query.error}
              onRetry={() => void query.refetch()}
            />
          </div>
        ) : (
          <DataTable
            rows={patients}
            rowKey={(p) => p.id}
            emptyState={<EmptyState title="No dormant patients found for this inactivity window" />}
            columns={[
              {
                key: 'patient',
                header: 'Patient',
                render: (p) => (
                  <div>
                    <div className="font-semibold text-[#181617]">
                      {p.firstName} {p.lastName}
                    </div>
                    <div className="text-xs text-[#7D7579]">{p.phone || p.email || '—'}</div>
                  </div>
                ),
              },
              {
                key: 'package',
                header: 'Last Package',
                render: (p) => p.lastPackage || 'General Consultation',
              },
              {
                key: 'stage',
                header: 'Stage',
                render: (p) => p.pipelineStage,
              },
              {
                key: 'lastVisit',
                header: 'Last Activity',
                render: (p) => (
                  <span className="text-xs text-[#7D7579]">
                    {p.lastVisitAt
                      ? dateLabel(p.lastVisitAt)
                      : p.lastAppointmentAt
                        ? dateLabel(p.lastAppointmentAt)
                        : 'No recorded visit'}
                  </span>
                ),
              },
              {
                key: 'open',
                header: '',
                render: (p) => (
                  <Link href={`/leads/${p.id}`} className="co-btn co-btn-sm">
                    Open
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                ),
              },
            ]}
          />
        )}
      </Card>
    </div>
  );
}
