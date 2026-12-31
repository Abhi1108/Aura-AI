'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarCheck,
  CheckSquare,
  IndianRupee,
  PhoneCall,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  BarRow,
  Card,
  CardHead,
  DataTable,
  EmptyState,
  ErrorState,
  KpiCard,
  PageHead,
  Spinner,
  StatusChip,
} from '@/components/common';
import { useBranch } from '@/contexts/BranchContext';
import { apiClient } from '@/lib/api-client';
import { dateLabel, money, timeLabel } from '@/lib/utils';

interface AppointmentItem {
  id: number;
  patientName: string;
  phone: string | null;
  treatment: string | null;
  startsAt: string;
  status: string;
  branchName: string | null;
}

interface ClinicOverview {
  date: string;
  kpis: {
    patients: number;
    appointmentsToday: number;
    openTasks: number;
    revenueSold: number;
    revenueCollected: number;
    packages: number;
  };
  appointmentSummary: {
    visited: number;
    noShow: number;
    nextBooked: number;
  };
  funnel: Array<{ stage: string; count: number }>;
  today: AppointmentItem[];
  upcoming: AppointmentItem[];
  tasks: Array<{
    id: number;
    title: string;
    priority: string | null;
    status: string;
    dueAt: string | null;
  }>;
  attention: Array<{
    kind: 'task' | 'appointment';
    id: number;
    title: string;
    detail: string | null;
    href: string;
  }>;
}

interface JourneyStats {
  total: number;
  stages: Array<{ stage: string; count: number }>;
}

export default function ExecutiveDashboardPage() {
  const { selectedBranchId, selectedBranch } = useBranch();
  const branchParam = selectedBranchId ? `?branchId=${selectedBranchId}` : '';

  const overviewQuery = useQuery({
    queryKey: ['clinic', 'overview', selectedBranchId],
    queryFn: () => apiClient.get<ClinicOverview>(`/clinic/overview${branchParam}`),
    staleTime: 60_000,
  });

  const journeyQuery = useQuery({
    queryKey: ['clinic', 'journey-stats', selectedBranchId],
    queryFn: () => apiClient.get<JourneyStats>(`/clinic/journey-stats${branchParam}`),
    staleTime: 60_000,
  });

  const overview = overviewQuery.data;
  const stages = journeyQuery.data?.stages ?? overview?.funnel ?? [];
  const maxStage = Math.max(1, ...stages.map((s) => s.count));

  return (
    <div className="clinic-os space-y-5">
      <PageHead
        title="Aura Executive Overview"
        subtitle={
          selectedBranch
            ? `${selectedBranch} · Real-time clinic & revenue telemetry`
            : 'All Branches · Real-time clinic & growth telemetry'
        }
      >
        <Link href="/clinic/appointments" className="co-btn">
          <CalendarCheck className="h-4 w-4" />
          Appointments
        </Link>
        <Link href="/clinic/dialer" className="co-btn co-btn-primary">
          <PhoneCall className="h-4 w-4" />
          Open Dialer
        </Link>
      </PageHead>

      {overviewQuery.isLoading ? (
        <Spinner label="Loading Aura Clinic metrics…" />
      ) : overviewQuery.isError || !overview ? (
        <ErrorState
          title="Unable to load executive telemetry"
          error={overviewQuery.error}
          onRetry={() => {
            void overviewQuery.refetch();
            void journeyQuery.refetch();
          }}
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Total Patients & Leads"
              value={overview.kpis.patients.toLocaleString()}
              foot={`${journeyQuery.data?.total ?? overview.kpis.patients} in journey pipeline`}
              icon={Users}
            />
            <KpiCard
              label="Appointments Today"
              value={overview.kpis.appointmentsToday}
              foot={`${overview.appointmentSummary.visited} visited · ${overview.appointmentSummary.nextBooked} upcoming`}
              icon={CalendarCheck}
            />
            <KpiCard
              label="Revenue Collected"
              value={money(overview.kpis.revenueCollected)}
              foot={`Sold: ${money(overview.kpis.revenueSold)}`}
              icon={IndianRupee}
            />
            <KpiCard
              label="Open Clinic Tasks"
              value={overview.kpis.openTasks}
              foot={`${overview.kpis.packages} active treatment packages`}
              icon={CheckSquare}
            />
          </div>

          <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
            <Card flush>
              <CardHead
                title="Today's Consultations"
                hint={`${overview.today.length} scheduled on ${dateLabel(overview.date)}`}
              >
                <Link href="/clinic/appointments" className="co-btn co-btn-sm">
                  View Schedule
                </Link>
              </CardHead>
              <DataTable
                rows={overview.today}
                rowKey={(a) => a.id}
                emptyState={<EmptyState title="No consultations scheduled for today" />}
                columns={[
                  {
                    key: 'patient',
                    header: 'Patient',
                    render: (a) => (
                      <div>
                        <div className="font-semibold text-[#181617]">{a.patientName}</div>
                        <div className="text-xs text-[#7D7579]">{a.treatment || 'Consultation'}</div>
                      </div>
                    ),
                  },
                  {
                    key: 'time',
                    header: 'Time',
                    render: (a) => (
                      <span className="text-xs font-medium text-[#3F3A3C]">
                        {timeLabel(a.startsAt)}
                      </span>
                    ),
                  },
                  {
                    key: 'branch',
                    header: 'Branch',
                    render: (a) => (
                      <span className="text-xs text-[#7D7579]">{a.branchName || 'Main'}</span>
                    ),
                  },
                  {
                    key: 'status',
                    header: 'Status',
                    render: (a) => <StatusChip status={a.status} />,
                  },
                ]}
              />
            </Card>

            <Card>
              <CardHead
                title="Patient Journey Funnel"
                hint="Live stage distribution across Aura CRM"
              >
                <Sparkles className="h-4 w-4 text-[#A4285E]" />
              </CardHead>
              {stages.length === 0 ? (
                <EmptyState title="No journey stages recorded yet" />
              ) : (
                <div className="space-y-3">
                  {stages.slice(0, 7).map((stage) => (
                    <BarRow
                      key={stage.stage}
                      label={stage.stage}
                      value={stage.count}
                      max={maxStage}
                      suffix={`${stage.count}`}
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
