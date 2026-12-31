'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Calendar,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Handshake,
  IndianRupee,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  RefreshCw,
  User,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Avatar,
  Card,
  CardHead,
  DataTable,
  type DataTableColumn,
  EmptyState,
  ErrorState,
  FilterBar,
  KpiCard,
  PageHead,
  PillTabs,
  Spinner,
  StatusChip,
} from '@/components/common';
import { useBranch } from '@/contexts/BranchContext';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { dateLabel, money, timeLabel } from '@/lib/utils';
import { AppointmentDrawer } from '../_components/AppointmentDrawer';
import { BookingModal } from '../_components/BookingModal';
import {
  type AppointmentDto,
  type ClinicVisitDto,
  cleanTreatmentLabel,
  digitsOnly,
  getAppointmentCategory,
  getAppointmentPatientName,
  toDateInput,
} from '../_components/types';

type MainTab = 'today' | 'upcoming' | 'all' | 'visits';
type CalendarFilter = 'all' | 'ria' | 'misha';

const STATUS_FILTERS: ReadonlyArray<readonly [string, string]> = [
  ['all', 'All'],
  ['booked', 'Booked'],
  ['confirmed', 'Confirmed'],
  ['arrived', 'Arrived'],
  ['in_consult', 'In Consult'],
  ['completed', 'Completed'],
  ['no_show', 'No Show'],
  ['cancelled', 'Cancelled'],
];

function isSameLocalDay(iso: string, ref: Date): boolean {
  const d = new Date(iso);
  return (
    d.getFullYear() === ref.getFullYear() &&
    d.getMonth() === ref.getMonth() &&
    d.getDate() === ref.getDate()
  );
}

export default function ClinicAppointmentsPage() {
  const { selectedBranchId, selectedBranch } = useBranch();

  const [activeTab, setActiveTab] = useState<MainTab>('today');
  const [calendarFilter, setCalendarFilter] = useState<CalendarFilter>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [dateFilter, setDateFilter] = useState<string>('');

  const [bookingOpen, setBookingOpen] = useState(false);
  const [selectedAppointment, setSelectedAppointment] = useState<AppointmentDto | null>(null);

  const appointmentsQuery = useQuery({
    queryKey: ['clinic', 'appointments', selectedBranchId, dateFilter],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: '200', page: '1' });
      if (selectedBranchId) params.set('branchId', String(selectedBranchId));
      if (dateFilter) {
        params.set('from', `${dateFilter}T00:00:00.000Z`);
        params.set('to', dateFilter);
      }
      return apiClient.getWithMeta<AppointmentDto[]>(`/clinic/appointments?${params.toString()}`);
    },
    staleTime: 30_000,
  });

  const visitsQuery = useQuery({
    queryKey: ['clinic', 'visits', selectedBranchId, dateFilter],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: '200', page: '1' });
      if (selectedBranchId) params.set('branchId', String(selectedBranchId));
      if (dateFilter) {
        params.set('from', `${dateFilter}T00:00:00.000Z`);
        params.set('to', dateFilter);
      }
      return apiClient.getWithMeta<ClinicVisitDto[]>(`/clinic/visits?${params.toString()}`);
    },
    staleTime: 30_000,
  });

  useEffect(() => {
    if (appointmentsQuery.isError) {
      toast.error(
        appointmentsQuery.error instanceof ApiClientError
          ? appointmentsQuery.error.message
          : 'Failed to load appointments',
      );
    }
  }, [appointmentsQuery.isError, appointmentsQuery.error]);

  useEffect(() => {
    if (visitsQuery.isError) {
      toast.error(
        visitsQuery.error instanceof ApiClientError
          ? visitsQuery.error.message
          : 'Failed to load clinic visits',
      );
    }
  }, [visitsQuery.isError, visitsQuery.error]);

  const allAppointments = useMemo(
    () => appointmentsQuery.data?.data ?? [],
    [appointmentsQuery.data],
  );
  const allVisits = useMemo(() => visitsQuery.data?.data ?? [], [visitsQuery.data]);

  // Keep drawer synchronized with latest query data after mutations
  const activeDrawerAppointment = useMemo(() => {
    if (!selectedAppointment) return null;
    return allAppointments.find((a) => a.id === selectedAppointment.id) ?? selectedAppointment;
  }, [allAppointments, selectedAppointment]);

  const now = useMemo(() => new Date(), []);

  // Category & search & status filtering helper
  const matchesFilters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return (a: AppointmentDto) => {
      if (calendarFilter === 'ria' && getAppointmentCategory(a) !== 'ria') return false;
      if (calendarFilter === 'misha' && getAppointmentCategory(a) !== 'misha') return false;
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (dateFilter && toDateInput(new Date(a.startsAt)) !== dateFilter) return false;
      if (q) {
        const name = getAppointmentPatientName(a).toLowerCase();
        const phDigits = digitsOnly(a.phone);
        const haystack = [
          name,
          a.patientName,
          a.phone || '',
          a.email || '',
          a.treatment || '',
          a.branchName || '',
          a.provider || '',
          a.notes || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q) && !(qDigits.length >= 3 && phDigits.includes(qDigits))) {
          return false;
        }
      }
      return true;
    };
  }, [calendarFilter, statusFilter, searchQuery, dateFilter]);

  const todayAppointments = useMemo(
    () =>
      allAppointments
        .filter((a) => isSameLocalDay(a.startsAt, now))
        .filter(matchesFilters)
        .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()),
    [allAppointments, now, matchesFilters],
  );

  const upcomingAppointments = useMemo(
    () =>
      allAppointments
        .filter(
          (a) =>
            new Date(a.startsAt).getTime() >= now.getTime() &&
            !['cancelled', 'completed', 'no_show'].includes(a.status),
        )
        .filter(matchesFilters)
        .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()),
    [allAppointments, now, matchesFilters],
  );

  const filteredAllAppointments = useMemo(
    () => allAppointments.filter(matchesFilters),
    [allAppointments, matchesFilters],
  );

  const filteredVisits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allVisits.filter((v) => {
      if (dateFilter && toDateInput(new Date(v.visitDate)) !== dateFilter) return false;
      if (!q) return true;
      const haystack = [
        v.patientName || '',
        v.phone || '',
        v.provider || '',
        v.visitType || '',
        v.branchName || '',
        v.outcome || '',
        v.nextSteps || '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [allVisits, searchQuery, dateFilter]);

  const visibleAppointments = useMemo(() => {
    if (activeTab === 'today') return todayAppointments;
    if (activeTab === 'upcoming') return upcomingAppointments;
    return filteredAllAppointments;
  }, [activeTab, todayAppointments, upcomingAppointments, filteredAllAppointments]);

  // KPI computations
  const kpiStats = useMemo(() => {
    const todayTotal = allAppointments.filter((a) => isSameLocalDay(a.startsAt, now)).length;
    const upcomingTotal = allAppointments.filter(
      (a) =>
        new Date(a.startsAt).getTime() >= now.getTime() &&
        !['cancelled', 'completed', 'no_show'].includes(a.status),
    ).length;
    const completedTotal = allAppointments.filter((a) => a.status === 'completed').length;
    const totalRevenue = allAppointments
      .filter((a) => a.status !== 'cancelled')
      .reduce((acc, a) => acc + (Number(a.amount) || 0), 0);

    return {
      todayTotal,
      upcomingTotal,
      completedTotal,
      visitsTotal: allVisits.length,
      totalRevenue,
      riaCount: allAppointments.filter((a) => getAppointmentCategory(a) === 'ria').length,
      mishaCount: allAppointments.filter((a) => getAppointmentCategory(a) === 'misha').length,
    };
  }, [allAppointments, allVisits.length, now]);

  const appointmentColumns: DataTableColumn<AppointmentDto>[] = [
    {
      key: 'startsAt',
      header: 'Date & Time',
      render: (a) => (
        <div className="whitespace-nowrap">
          <div className="co-strong">{dateLabel(a.startsAt)}</div>
          <div className="text-[11px] font-medium text-slate-500">{timeLabel(a.startsAt)} IST</div>
        </div>
      ),
    },
    {
      key: 'patient',
      header: 'Patient',
      render: (a) => {
        const name = getAppointmentPatientName(a);
        return (
          <div className="flex items-center gap-2.5">
            <Avatar name={name} />
            <div className="min-w-0">
              <div className="font-semibold text-slate-900">{name}</div>
              {a.email ? <div className="text-[11px] text-slate-500">{a.email}</div> : null}
            </div>
          </div>
        );
      },
    },
    {
      key: 'contact',
      header: 'Contact',
      render: (a) => {
        const cleanPh = digitsOnly(a.phone);
        const name = getAppointmentPatientName(a);
        return (
          <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
            {a.phone ? (
              <a
                href={`tel:${a.phone}`}
                className="co-chip co-c-p px-2 py-0.5 text-[11px] no-underline"
              >
                <Phone size={10} /> {a.phone}
              </a>
            ) : (
              <span className="co-mut">—</span>
            )}
            {cleanPh ? (
              <Link
                href={`/clinic/inbox?phone=${cleanPh}&name=${encodeURIComponent(name)}`}
                className="co-chip co-c-g px-1.5 py-0.5 no-underline"
                title="Open WhatsApp Inbox"
              >
                <MessageCircle size={10} />
              </Link>
            ) : null}
          </div>
        );
      },
    },
    {
      key: 'coordinator',
      header: 'Coordinator',
      render: (a) => {
        const isMisha = getAppointmentCategory(a) === 'misha';
        const host = a.provider || (isMisha ? 'Vishw' : 'Dr. Aditya Shah');
        return isMisha ? (
          <span
            className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-bold"
            style={{ background: '#F5F3FF', color: '#7C3AED', borderColor: '#DDD6FE' }}
          >
            <Handshake size={11} /> {host}
          </span>
        ) : (
          <span
            className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-bold"
            style={{ background: '#FDF2F8', color: '#CB3273', borderColor: '#FBCFE8' }}
          >
            <User size={11} /> {host}
          </span>
        );
      },
    },
    {
      key: 'treatment',
      header: 'Treatment / Purpose',
      render: (a) => (
        <div className="max-w-[210px]">
          <div className="font-medium text-slate-800">{cleanTreatmentLabel(a.treatment)}</div>
          {a.notes ? (
            <div className="truncate text-[11px] text-slate-500">{a.notes}</div>
          ) : null}
        </div>
      ),
    },
    {
      key: 'branch',
      header: 'Branch',
      render: (a) => (
        <span className="inline-flex items-center gap-1 whitespace-nowrap text-slate-600">
          <MapPin size={12} className="text-[#CB3273]" />
          {a.branchName || 'Unassigned'}
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'Value',
      render: (a) => (
        <span className="co-strong whitespace-nowrap">
          {Number(a.amount) > 0 ? money(a.amount) : '—'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (a) => <StatusChip status={a.status} />,
    },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      render: (a) => (
        <button
          type="button"
          className="co-btn co-btn-sm"
          onClick={(e) => {
            e.stopPropagation();
            setSelectedAppointment(a);
          }}
        >
          Details
        </button>
      ),
    },
  ];

  const visitColumns: DataTableColumn<ClinicVisitDto>[] = [
    {
      key: 'visitDate',
      header: 'Visit Date',
      render: (v) => (
        <div className="whitespace-nowrap">
          <div className="co-strong">{dateLabel(v.visitDate)}</div>
          <div className="text-[11px] text-slate-500">{timeLabel(v.visitDate)} IST</div>
        </div>
      ),
    },
    {
      key: 'patient',
      header: 'Patient',
      render: (v) => (
        <div className="flex items-center gap-2.5">
          <Avatar name={v.patientName || 'Patient'} />
          <div>
            <div className="font-semibold text-slate-900">
              {v.patientName || 'Unnamed Patient'}
            </div>
            {v.phone ? <div className="text-[11px] text-slate-500">{v.phone}</div> : null}
          </div>
        </div>
      ),
    },
    {
      key: 'visitType',
      header: 'Visit Type',
      render: (v) => <span className="co-chip co-c-p capitalize">{v.visitType}</span>,
    },
    {
      key: 'provider',
      header: 'Provider',
      render: (v) => <span className="font-medium text-slate-800">{v.provider || '—'}</span>,
    },
    {
      key: 'branch',
      header: 'Branch',
      render: (v) => (
        <span className="inline-flex items-center gap-1 text-slate-600">
          <MapPin size={12} className="text-[#CB3273]" />
          {v.branchName || '—'}
        </span>
      ),
    },
    {
      key: 'outcome',
      header: 'Outcome & Next Steps',
      render: (v) => (
        <div className="max-w-[260px]">
          <div className="font-medium text-slate-800">{v.outcome || 'Completed'}</div>
          {v.nextSteps || v.notes ? (
            <div className="truncate text-[11px] text-slate-500">{v.nextSteps || v.notes}</div>
          ) : null}
        </div>
      ),
    },
  ];

  const subtitle = selectedBranch
    ? `${selectedBranch} · Consultations, follow-ups & clinical visits`
    : 'All Branches · Consultations, follow-ups & clinical visits';

  return (
    <div className="clinic-os">
      <PageHead title="Appointments & Visits" subtitle={subtitle}>
        <button
          type="button"
          className="co-btn co-btn-sm"
          onClick={() => {
            void appointmentsQuery.refetch();
            void visitsQuery.refetch();
          }}
          disabled={appointmentsQuery.isFetching || visitsQuery.isFetching}
        >
          <RefreshCw
            size={13}
            className={
              appointmentsQuery.isFetching || visitsQuery.isFetching ? 'animate-spin' : ''
            }
          />
          Refresh
        </button>
        <button
          type="button"
          className="co-btn co-btn-primary co-btn-sm"
          onClick={() => setBookingOpen(true)}
        >
          <Plus size={14} /> New booking
        </button>
      </PageHead>

      {/* KPI Summary Row */}
      <div className="co-kpis co-rise-1">
        <KpiCard
          label="Today's Schedule"
          value={kpiStats.todayTotal}
          foot="Appointments scheduled today"
          icon={CalendarDays}
          color="#CB3273"
          bg="#FDF2F8"
          border="#FBCFE8"
          onClick={() => setActiveTab('today')}
        />
        <KpiCard
          label="Upcoming Booked"
          value={kpiStats.upcomingTotal}
          foot="Active future consultations"
          icon={CalendarClock}
          color="#A4285E"
          bg="#FBE9F1"
          border="#F7D6E4"
          onClick={() => setActiveTab('upcoming')}
        />
        <KpiCard
          label="Completed & Visits"
          value={`${kpiStats.completedTotal} / ${kpiStats.visitsTotal}`}
          foot="Completed appts / logged visits"
          icon={CheckCircle2}
          color="#059669"
          bg="#ECFDF5"
          border="#A7F3D0"
          onClick={() => setActiveTab('visits')}
        />
        <KpiCard
          label="Pipeline Value"
          value={money(kpiStats.totalRevenue)}
          foot={`${allAppointments.length} total bookings`}
          icon={IndianRupee}
          color="#7C3AED"
          bg="#F5F3FF"
          border="#DDD6FE"
          onClick={() => setActiveTab('all')}
        />
      </div>

      {/* Main View Tabs & Calendar Category Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#F3D9E5] bg-white px-4 py-3 shadow-xs">
        <PillTabs<MainTab>
          value={activeTab}
          onChange={setActiveTab}
          items={[
            {
              value: 'today',
              label: 'Today',
              icon: <CalendarDays size={13} />,
              badge: todayAppointments.length,
            },
            {
              value: 'upcoming',
              label: 'Upcoming',
              icon: <CalendarClock size={13} />,
              badge: upcomingAppointments.length,
            },
            {
              value: 'all',
              label: 'All',
              icon: <CalendarCheck size={13} />,
              badge: filteredAllAppointments.length,
            },
            {
              value: 'visits',
              label: 'Visits',
              icon: <ClipboardCheck size={13} />,
              badge: filteredVisits.length,
            },
          ]}
        />

        {activeTab !== 'visits' ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCalendarFilter('all')}
              className={`co-pill-tab ${calendarFilter === 'all' ? 'active' : ''}`}
            >
              All ({allAppointments.length})
            </button>
            <button
              type="button"
              onClick={() => setCalendarFilter('ria')}
              className={`co-pill-tab ${calendarFilter === 'ria' ? 'active' : ''}`}
            >
              <User size={12} /> Consultation · Dr. Aditya ({kpiStats.riaCount})
            </button>
            <button
              type="button"
              onClick={() => setCalendarFilter('misha')}
              className={`co-pill-tab ${calendarFilter === 'misha' ? 'active' : ''}`}
            >
              <Handshake size={12} /> Partnership · Vishw ({kpiStats.mishaCount})
            </button>
          </div>
        ) : null}
      </div>

      {/* Date, Search & Status Filters */}
      <Card className="co-rise-1">
        <div className="flex flex-col gap-3">
          <FilterBar
            search={searchQuery}
            onSearchChange={setSearchQuery}
            placeholder={
              activeTab === 'visits'
                ? 'Search visits by patient, phone, provider, outcome…'
                : 'Search patient, phone, email, treatment, notes…'
            }
          >
            <div className="flex items-center gap-2">
              <div className="relative flex items-center">
                <Calendar
                  size={14}
                  className="pointer-events-none absolute left-3 text-slate-400"
                />
                <input
                  type="date"
                  aria-label="Filter by date"
                  className="co-input pl-8 text-[13px]"
                  style={{ width: 168 }}
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                />
              </div>
              {dateFilter ? (
                <button
                  type="button"
                  className="co-btn co-btn-sm"
                  onClick={() => setDateFilter('')}
                >
                  <X size={12} /> Clear date
                </button>
              ) : null}
            </div>
          </FilterBar>

          {activeTab !== 'visits' ? (
            <div className="co-pill-tabs">
              {STATUS_FILTERS.map(([st, label]) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`co-pill-tab ${statusFilter === st ? 'active' : ''}`}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </Card>

      {/* Tab Content */}
      {activeTab === 'visits' ? (
        <Card flush rise="co-rise-2">
          <div className="px-4 pt-4">
            <CardHead
              title="Logged Clinical Visits"
              hint={`${filteredVisits.length} visit${filteredVisits.length === 1 ? '' : 's'}`}
            />
          </div>
          {visitsQuery.isLoading ? (
            <Spinner label="Loading clinical visits…" />
          ) : visitsQuery.isError ? (
            <div className="p-4">
              <ErrorState
                title="Unable to load clinical visits"
                error={visitsQuery.error}
                onRetry={() => void visitsQuery.refetch()}
              />
            </div>
          ) : (
            <DataTable
              columns={visitColumns}
              rows={filteredVisits}
              rowKey={(v) => v.id}
              wide
              emptyState={
                <EmptyState title="No clinical visits logged yet">
                  <p className="co-sm co-mut mt-1">
                    Open any appointment and click &ldquo;Complete visit&rdquo; to log a visit,
                    collected revenue, and next steps.
                  </p>
                </EmptyState>
              }
            />
          )}
        </Card>
      ) : (
        <Card flush rise="co-rise-2">
          <div className="px-4 pt-4">
            <CardHead
              title={
                activeTab === 'today'
                  ? "Today's Appointments"
                  : activeTab === 'upcoming'
                    ? 'Upcoming Appointments'
                    : 'All Appointments'
              }
              hint={`${visibleAppointments.length} appointment${visibleAppointments.length === 1 ? '' : 's'}`}
            />
          </div>
          {appointmentsQuery.isLoading ? (
            <Spinner label="Loading appointments…" />
          ) : appointmentsQuery.isError ? (
            <div className="p-4">
              <ErrorState
                title="Unable to load clinic appointments"
                error={appointmentsQuery.error}
                onRetry={() => void appointmentsQuery.refetch()}
              />
            </div>
          ) : (
            <DataTable
              columns={appointmentColumns}
              rows={visibleAppointments}
              rowKey={(a) => a.id}
              wide
              onRowClick={(a) => setSelectedAppointment(a)}
              emptyState={
                <EmptyState
                  title={
                    activeTab === 'today'
                      ? 'No appointments scheduled for today'
                      : 'No matching appointments found'
                  }
                >
                  <p className="co-sm co-mut mt-1">
                    {searchQuery || statusFilter !== 'all' || dateFilter
                      ? 'Try clearing your search, date, or status filters.'
                      : 'Book a new consultation or partnership appointment.'}
                  </p>
                  <button
                    type="button"
                    className="co-btn co-btn-primary co-btn-sm mt-3"
                    onClick={() => setBookingOpen(true)}
                  >
                    <Plus size={13} /> New booking
                  </button>
                </EmptyState>
              }
            />
          )}
        </Card>
      )}

      {/* Create Appointment Modal */}
      {bookingOpen ? (
        <BookingModal
          initialCategory={calendarFilter === 'misha' ? 'misha' : 'ria'}
          onClose={() => setBookingOpen(false)}
        />
      ) : null}

      {/* Appointment Detail Drawer */}
      {activeDrawerAppointment ? (
        <AppointmentDrawer
          appointment={activeDrawerAppointment}
          onClose={() => setSelectedAppointment(null)}
          onUpdated={(updated) => setSelectedAppointment(updated)}
          onDeleted={() => setSelectedAppointment(null)}
        />
      ) : null}
    </div>
  );
}
