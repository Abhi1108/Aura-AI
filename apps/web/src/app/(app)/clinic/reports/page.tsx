'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, CalendarCheck, IndianRupee, PhoneCall, Users } from 'lucide-react';
import {
  BarRow,
  Card,
  CardHead,
  EmptyState,
  ErrorState,
  KpiCard,
  PageHead,
  PillTabs,
  Spinner,
} from '@/components/common';
import { useBranch } from '@/contexts/BranchContext';
import { apiClient } from '@/lib/api-client';
import { dateLabel, money } from '@/lib/utils';

interface ReportsResponse {
  range: { from: string; to: string };
  appointments: {
    total: number;
    byStatus: Array<{ status: string; count: number }>;
    byBranch: Array<{ branch: string; count: number }>;
    byTreatment: Array<{ treatment: string; count: number }>;
  };
  visits: {
    total: number;
    byType: Array<{ visitType: string; count: number }>;
  };
  packages: {
    total: number;
    revenueSold: number;
    revenueCollected: number;
  };
  contacts: {
    totalCreated: number;
    byStage: Array<{ stage: string; count: number }>;
  };
  calls: {
    total: number;
    totalDurationSecs: number;
  };
  reviews: {
    total: number;
    averageRating: number;
  };
}

export default function ClinicReportsPage() {
  const { selectedBranchId } = useBranch();
  const [windowDays, setWindowDays] = useState<'7' | '30' | '90'>('30');

  const query = useQuery({
    queryKey: ['clinic', 'reports', windowDays, selectedBranchId],
    queryFn: () => {
      const to = new Date();
      const from = new Date(Date.now() - Number(windowDays) * 24 * 60 * 60 * 1000);
      const params = new URLSearchParams({
        from: from.toISOString(),
        to: to.toISOString(),
      });
      if (selectedBranchId) params.set('branchId', String(selectedBranchId));
      return apiClient.get<ReportsResponse>(`/clinic/reports?${params.toString()}`);
    },
    staleTime: 60_000,
  });

  const report = query.data;
  const maxTreat = Math.max(1, ...(report?.appointments.byTreatment.map((t) => t.count) ?? [1]));
  const maxBranch = Math.max(1, ...(report?.appointments.byBranch.map((b) => b.count) ?? [1]));

  return (
    <div className="clinic-os space-y-5">
      <PageHead
        title="Clinic Executive Reports"
        subtitle={
          report
            ? `${dateLabel(report.range.from)} — ${dateLabel(report.range.to)}`
            : 'Revenue, appointments, call duration, and treatment breakdowns'
        }
      >
        <PillTabs
          value={windowDays}
          onChange={setWindowDays}
          items={[
            { value: '7', label: '7 Days' },
            { value: '30', label: '30 Days' },
            { value: '90', label: '90 Days' },
          ]}
        />
      </PageHead>

      {query.isLoading ? (
        <Spinner label="Aggregating clinic analytics…" />
      ) : query.isError || !report ? (
        <ErrorState
          title="Unable to load clinic reports"
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Revenue Collected"
              value={money(report.packages.revenueCollected)}
              foot={`Sold: ${money(report.packages.revenueSold)} (${report.packages.total} pkgs)`}
              icon={IndianRupee}
            />
            <KpiCard
              label="Appointments"
              value={report.appointments.total}
              foot={`${report.visits.total} completed visits`}
              icon={CalendarCheck}
            />
            <KpiCard
              label="New Leads Added"
              value={report.contacts.totalCreated}
              foot={`Reviews: ${report.reviews.averageRating} ★ (${report.reviews.total})`}
              icon={Users}
            />
            <KpiCard
              label="Voice Calls Logged"
              value={report.calls.total}
              foot={`${Math.round(report.calls.totalDurationSecs / 60)} total call mins`}
              icon={PhoneCall}
            />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHead title="Top Requested Treatments">
                <BarChart3 className="h-4 w-4 text-[#A4285E]" />
              </CardHead>
              {report.appointments.byTreatment.length === 0 ? (
                <EmptyState title="No treatments booked in this window" />
              ) : (
                <div className="space-y-3">
                  {report.appointments.byTreatment.slice(0, 8).map((row) => (
                    <BarRow
                      key={row.treatment}
                      label={row.treatment || 'General Consultation'}
                      value={row.count}
                      max={maxTreat}
                      suffix={`${row.count}`}
                    />
                  ))}
                </div>
              )}
            </Card>

            <Card>
              <CardHead title="Appointments by Branch">
                <BarChart3 className="h-4 w-4 text-[#A4285E]" />
              </CardHead>
              {report.appointments.byBranch.length === 0 ? (
                <EmptyState title="No branch breakdown in this window" />
              ) : (
                <div className="space-y-3">
                  {report.appointments.byBranch.map((row) => (
                    <BarRow
                      key={row.branch}
                      label={row.branch || 'Main'}
                      value={row.count}
                      max={maxBranch}
                      suffix={`${row.count}`}
                    />
                  ))}
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
