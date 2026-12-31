'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardList,
  IndianRupee,
  Plus,
  RefreshCw,
  UserX,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Avatar,
  BarRow,
  Card,
  CardHead,
  EmptyState,
  KpiCard,
  Modal,
  PageHead,
  Spinner,
  StatusChip,
} from '@/components/common';
import { useBranch } from '@/contexts/BranchContext';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { dateLabel, money, timeLabel } from '@/lib/utils';
import { PatientJourneySection } from './_components/PatientJourneySection';
import {
  type ClinicOverviewDto,
  type ClinicTaskDto,
  type JourneyStatsDto,
  cleanTreatmentLabel,
  getAppointmentPatientName,
} from './_components/types';

export default function ClinicOverviewPage() {
  const qc = useQueryClient();
  const { selectedBranchId, selectedBranch } = useBranch();
  const branchQuery = selectedBranchId ? `?branchId=${selectedBranchId}` : '';

  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState<'low' | 'normal' | 'high' | 'urgent'>('normal');
  const [taskDueDate, setTaskDueDate] = useState('');
  const [taskDetail, setTaskDetail] = useState('');

  const overviewQuery = useQuery({
    queryKey: ['clinic', 'overview', selectedBranchId],
    queryFn: () => apiClient.get<ClinicOverviewDto>(`/clinic/overview${branchQuery}`),
    staleTime: 30_000,
  });

  const journeyQuery = useQuery({
    queryKey: ['clinic', 'journey-stats', selectedBranchId],
    queryFn: () => apiClient.get<JourneyStatsDto>(`/clinic/journey-stats${branchQuery}`),
    staleTime: 30_000,
  });

  useEffect(() => {
    if (overviewQuery.isError) {
      const msg =
        overviewQuery.error instanceof ApiClientError
          ? overviewQuery.error.message
          : 'Failed to load clinic overview';
      toast.error(msg);
    }
  }, [overviewQuery.isError, overviewQuery.error]);

  useEffect(() => {
    if (journeyQuery.isError) {
      const msg =
        journeyQuery.error instanceof ApiClientError
          ? journeyQuery.error.message
          : 'Failed to load patient journey stats';
      toast.error(msg);
    }
  }, [journeyQuery.isError, journeyQuery.error]);

  const toggleTaskMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 'done' | 'open' }) =>
      apiClient.patch<ClinicTaskDto>(`/clinic/tasks/${id}`, { status }),
    onSuccess: (updated) => {
      toast.success(updated.status === 'done' ? 'Task completed' : 'Task reopened');
      void qc.invalidateQueries({ queryKey: ['clinic', 'overview'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Could not update task');
    },
  });

  const createTaskMutation = useMutation({
    mutationFn: () =>
      apiClient.post<ClinicTaskDto>('/clinic/tasks', {
        branchId: selectedBranchId ?? null,
        title: taskTitle.trim(),
        detail: taskDetail.trim() || null,
        priority: taskPriority,
        status: 'open',
        dueAt: taskDueDate ? new Date(`${taskDueDate}T10:00:00`).toISOString() : null,
        href: '/clinic',
      }),
    onSuccess: () => {
      toast.success('Clinic task added');
      setTaskModalOpen(false);
      setTaskTitle('');
      setTaskDetail('');
      setTaskPriority('normal');
      setTaskDueDate('');
      void qc.invalidateQueries({ queryKey: ['clinic', 'overview'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create task');
    },
  });

  const data = overviewQuery.data;
  const funnel = journeyQuery.data?.stages ?? data?.funnel ?? [];
  const maxStage = useMemo(() => Math.max(1, ...funnel.map((f) => f.count)), [funnel]);
  const statusBreakdown = data?.statusBreakdown ?? [];
  const maxStatusCount = useMemo(
    () => Math.max(1, ...statusBreakdown.map((s) => s.count)),
    [statusBreakdown],
  );
  const upcomingList = data?.upcoming ?? [];
  const apptSummary = data?.appointmentSummary ?? {
    visited: 0,
    noShow: 0,
    nextBooked: upcomingList.length,
  };

  const todaySubtitle = useMemo(() => {
    const formatted = new Date().toLocaleDateString('en-IN', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    return selectedBranch ? `${selectedBranch} · ${formatted}` : `All Branches · ${formatted}`;
  }, [selectedBranch]);

  if (overviewQuery.isError) {
    return (
      <div className="clinic-os">
        <PageHead title="Clinic command center" subtitle={todaySubtitle} />
        <Card>
          <EmptyState title="Could not load the clinic overview">
            <p className="co-sm co-mut mt-1">
              {overviewQuery.error instanceof Error
                ? overviewQuery.error.message
                : 'Unexpected error'}
            </p>
            <button
              type="button"
              className="co-btn co-btn-primary mt-3.5"
              onClick={() => void overviewQuery.refetch()}
            >
              <RefreshCw size={14} /> Try again
            </button>
          </EmptyState>
        </Card>
      </div>
    );
  }

  return (
    <div className="clinic-os">
      <PageHead title="Clinic command center" subtitle={todaySubtitle}>
        <button
          type="button"
          className="co-btn co-btn-sm"
          onClick={() => {
            void overviewQuery.refetch();
            void journeyQuery.refetch();
          }}
          disabled={overviewQuery.isFetching}
        >
          <RefreshCw size={13} className={overviewQuery.isFetching ? 'animate-spin' : ''} /> Refresh
        </button>
        <Link href="/clinic/appointments" className="co-btn co-btn-primary co-btn-sm">
          <Plus size={14} /> New booking
        </Link>
      </PageHead>

      {overviewQuery.isLoading ? (
        <Card>
          <Spinner label="Loading clinic day…" />
        </Card>
      ) : null}

      {!overviewQuery.isLoading && data ? (
        <>
          {/* Primary KPI Row */}
          <div className="co-kpis co-rise-1">
            <KpiCard
              label="Patients"
              value={data.kpis.patients}
              foot="Registered clinic patients & leads"
              icon={Users}
              color="#A4285E"
              bg="#FBE9F1"
              border="#F7D6E4"
            />
            <KpiCard
              label="Today's Appointments"
              value={data.kpis.appointmentsToday}
              foot={`${data.today.filter((a) => a.status === 'arrived').length} arrived today`}
              icon={CalendarDays}
              color="#CB3273"
              bg="#FDF2F8"
              border="#FBCFE8"
            />
            <KpiCard
              label="Open Clinic Tasks"
              value={data.kpis.openTasks}
              foot={`${data.kpis.packages} active care packages`}
              icon={ClipboardList}
              color="#7C3AED"
              bg="#F5F3FF"
              border="#DDD6FE"
            />
            <KpiCard
              label="Revenue Collected"
              value={money(data.kpis.revenueCollected)}
              foot={`${money(data.kpis.revenueSold)} sold in packages`}
              icon={IndianRupee}
              color="#10B981"
              bg="#ECFDF5"
              border="#A7F3D0"
            />
          </div>

          {/* Appointment Summary Row */}
          <div
            className="co-rise-1 grid gap-3.5"
            style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))' }}
          >
            <KpiCard
              label="Visited Appointments"
              value={apptSummary.visited}
              foot="Completed & arrived patients"
              icon={CheckCircle2}
              color="#059669"
              bg="#ECFDF5"
              border="#A7F3D0"
            />
            <KpiCard
              label="No-Show Appointments"
              value={apptSummary.noShow}
              foot="Missed scheduled visits"
              icon={UserX}
              color="#DC2626"
              bg="#FEF2F2"
              border="#FECACA"
            />
            <KpiCard
              label="Next Booked"
              value={apptSummary.nextBooked}
              foot="Upcoming booked appointments"
              icon={CalendarClock}
              color="#A4285E"
              bg="#FBE9F1"
              border="#F7D6E4"
            />
          </div>

          {/* Main Split Grid */}
          <div className="co-split co-rise-2">
            {/* Left Column: Schedule, Breakdown, Funnel, Revenue */}
            <div className="co-grid">
              <Card>
                <CardHead
                  title="Today at the clinic"
                  hint={`${data.today.length} appointment${data.today.length === 1 ? '' : 's'}`}
                >
                  <Link href="/clinic/appointments" className="co-btn co-btn-sm">
                    Open calendar
                  </Link>
                </CardHead>
                {data.today.length === 0 ? (
                  <EmptyState title="No appointments scheduled for today">
                    <p className="co-sm co-mut mt-1">
                      The clinic schedule is clear for today. View upcoming consultations or book a
                      new patient slot.
                    </p>
                    <div className="co-row mt-3 justify-center gap-2">
                      <Link
                        href="/clinic/appointments"
                        className="co-btn co-btn-primary co-btn-sm"
                      >
                        <CalendarDays size={13} /> View Appointments
                      </Link>
                    </div>
                  </EmptyState>
                ) : (
                  <div className="co-table-wrap">
                    <table className="co-table">
                      <thead>
                        <tr>
                          <th>Time</th>
                          <th>Patient</th>
                          <th>Treatment</th>
                          <th>Branch</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.today.map((a) => {
                          const name = getAppointmentPatientName(a);
                          return (
                            <tr key={a.id}>
                              <td className="co-strong whitespace-nowrap">
                                {timeLabel(a.startsAt)}
                              </td>
                              <td>
                                <div className="co-row">
                                  <Avatar name={name} />
                                  <span className="co-strong">{name}</span>
                                </div>
                              </td>
                              <td>{cleanTreatmentLabel(a.treatment)}</td>
                              <td className="co-mut">{a.branchName || '—'}</td>
                              <td>
                                <StatusChip status={a.status} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              <Card>
                <CardHead
                  title="Next booked appointments"
                  hint={`${upcomingList.length} upcoming`}
                >
                  <Link href="/clinic/appointments" className="co-btn co-btn-sm">
                    View all
                  </Link>
                </CardHead>
                {upcomingList.length === 0 ? (
                  <p className="co-sm co-mut">No upcoming booked appointments found.</p>
                ) : (
                  <div className="co-table-wrap">
                    <table className="co-table">
                      <thead>
                        <tr>
                          <th>Date &amp; Time</th>
                          <th>Patient</th>
                          <th>Consultation / Treatment</th>
                          <th>Source</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {upcomingList.slice(0, 6).map((a) => {
                          const name = getAppointmentPatientName(a);
                          return (
                            <tr key={a.id}>
                              <td className="co-strong whitespace-nowrap">
                                {dateLabel(a.startsAt)} · {timeLabel(a.startsAt)}
                              </td>
                              <td>
                                <div className="co-strong">{name}</div>
                                {a.phone ? (
                                  <div className="co-xs co-mut">{a.phone}</div>
                                ) : null}
                              </td>
                              <td>{cleanTreatmentLabel(a.treatment)}</td>
                              <td>
                                <span className="co-chip co-c-p">
                                  {a.source || 'Online Booking'}
                                </span>
                              </td>
                              <td>
                                <StatusChip status={a.status} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              {/* Status Breakdown & Funnel/Revenue */}
              <div className="co-two">
                <Card>
                  <CardHead
                    title="Appointment status breakdown"
                    hint="Today's status distribution"
                  />
                  {statusBreakdown.length === 0 ? (
                    <p className="co-sm co-mut">No appointment statuses recorded today.</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {statusBreakdown.map((item) => (
                        <div key={item.status} className="flex flex-col gap-1">
                          <div className="flex items-center justify-between">
                            <StatusChip status={item.status} />
                            <span className="co-sm co-strong">{item.count}</span>
                          </div>
                          <div className="co-bar-track">
                            <div
                              className="co-bar-fill"
                              style={{
                                width: `${Math.max(4, Math.round((item.count / maxStatusCount) * 100))}%`,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                <Card>
                  <CardHead title="Revenue &amp; Packages" hint="Active care plans" />
                  <div className="co-kpi-value mt-0.5">{money(data.kpis.revenueSold)}</div>
                  <p className="co-sm co-mut mt-0.5">{data.kpis.packages} active packages</p>
                  <div className="mt-3.5">
                    <div className="co-spread co-sm mb-1.5">
                      <span className="co-mut">Collected</span>
                      <span className="co-strong">{money(data.kpis.revenueCollected)}</span>
                    </div>
                    <div className="co-bar-track" style={{ height: 10 }}>
                      <div
                        className="co-bar-fill"
                        style={{
                          width: `${
                            data.kpis.revenueSold > 0
                              ? Math.min(
                                  100,
                                  Math.round(
                                    (data.kpis.revenueCollected / data.kpis.revenueSold) * 100,
                                  ),
                                )
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                </Card>
              </div>

              {/* Pipeline Funnel Stages */}
              <Card>
                <CardHead
                  title="Patient Care Stages"
                  hint="Pipeline stage distribution across Aura CRM"
                />
                {funnel.length === 0 ? (
                  <p className="co-sm co-mut">No pipeline stage metrics available yet.</p>
                ) : (
                  <div className="flex flex-col gap-1">
                    {funnel.map((f) => (
                      <BarRow key={f.stage} label={f.stage} value={f.count} max={maxStage} />
                    ))}
                  </div>
                )}
              </Card>
            </div>

            {/* Right Column: Attention, Tasks Checklist, Activity Feed */}
            <div className="co-grid">
              <Card>
                <CardHead
                  title="Needs your attention"
                  hint={`${data.attention.length} item${data.attention.length === 1 ? '' : 's'}`}
                />
                {data.attention.length === 0 ? (
                  <p className="co-sm co-mut">
                    Everything is on track. No overdue tasks or missed appointments.
                  </p>
                ) : (
                  <div className="co-list">
                    {data.attention.map((item, idx) => (
                      <div className="co-list-item" key={`${item.kind}-${item.id}-${idx}`}>
                        <span className={`co-dot ${item.kind === 'task' ? 'warn' : ''}`} />
                        <div className="min-w-0 flex-1">
                          <div className="co-strong text-[13px]">{item.title}</div>
                          {item.detail ? (
                            <div className="co-xs co-mut mt-0.5">{item.detail}</div>
                          ) : null}
                        </div>
                        {item.href ? (
                          <Link href={item.href} className="co-btn co-btn-sm co-btn-ghost">
                            Open <ArrowUpRight size={12} />
                          </Link>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card>
                <CardHead title="Task queue" hint={`${data.tasks.length} open`}>
                  <button
                    type="button"
                    className="co-btn co-btn-sm co-btn-primary"
                    onClick={() => setTaskModalOpen(true)}
                  >
                    <Plus size={13} /> New task
                  </button>
                </CardHead>
                {data.tasks.length === 0 ? (
                  <p className="co-sm co-mut">No open clinic tasks.</p>
                ) : (
                  <div className="co-list">
                    {data.tasks.slice(0, 7).map((t) => (
                      <div className="co-list-item items-center" key={t.id}>
                        <button
                          type="button"
                          className="co-btn co-btn-sm co-icon-btn rounded-full"
                          style={{ width: 32, height: 32, borderRadius: 999 }}
                          aria-label={`Mark ${t.title} done`}
                          disabled={toggleTaskMutation.isPending}
                          onClick={() =>
                            toggleTaskMutation.mutate({
                              id: t.id,
                              status: t.status === 'done' ? 'open' : 'done',
                            })
                          }
                        >
                          <Check size={13} />
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-medium text-slate-900">{t.title}</div>
                          <div className="co-xs co-mut">
                            {t.priority === 'urgent'
                              ? 'Urgent priority'
                              : t.priority === 'high'
                                ? 'High priority'
                                : 'Normal'}
                            {t.dueAt ? ` · due ${dateLabel(t.dueAt)}` : ''}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card>
                <CardHead title="Recent activity" hint="Clinic timeline" />
                {data.activity.length === 0 ? (
                  <p className="co-sm co-mut">No clinical activity recorded yet.</p>
                ) : (
                  <div className="co-list">
                    {data.activity.slice(0, 6).map((n) => (
                      <div className="co-list-item" key={n.id}>
                        <span className="co-dot ok" />
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] text-slate-800">
                            {n.title || n.body || 'Clinical note'}
                          </div>
                          <div className="co-xs co-mut mt-0.5">
                            {new Date(n.createdAt).toLocaleString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              hour: 'numeric',
                              minute: '2-digit',
                              timeZone: 'Asia/Kolkata',
                            })}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>

          {/* 10-Stage Patient Journey Section */}
          <Card className="co-rise-3">
            <PatientJourneySection journeyStats={journeyQuery.data} overview={data} />
          </Card>
        </>
      ) : null}

      {/* Create Clinic Task Modal */}
      {taskModalOpen ? (
        <Modal
          title="New Clinic Task"
          subtitle="Assign a front-desk or clinical follow-up action."
          onClose={() => setTaskModalOpen(false)}
          width={480}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!taskTitle.trim()) {
                toast.error('Task title is required');
                return;
              }
              createTaskMutation.mutate();
            }}
            className="flex flex-col gap-3.5"
          >
            <div className="co-field">
              <label className="co-label" htmlFor="task-title">
                Task Title *
              </label>
              <input
                id="task-title"
                className="co-input"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="e.g. Confirm tomorrow's Hydrafacial slots"
                required
              />
            </div>

            <div className="co-form-grid">
              <div className="co-field">
                <label className="co-label" htmlFor="task-priority">
                  Priority
                </label>
                <select
                  id="task-priority"
                  className="co-input"
                  value={taskPriority}
                  onChange={(e) =>
                    setTaskPriority(
                      e.target.value as 'low' | 'normal' | 'high' | 'urgent',
                    )
                  }
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>

              <div className="co-field">
                <label className="co-label" htmlFor="task-due">
                  Due Date
                </label>
                <input
                  id="task-due"
                  type="date"
                  className="co-input"
                  value={taskDueDate}
                  onChange={(e) => setTaskDueDate(e.target.value)}
                />
              </div>
            </div>

            <div className="co-field">
              <label className="co-label" htmlFor="task-detail">
                Details (optional)
              </label>
              <textarea
                id="task-detail"
                rows={2}
                className="co-input h-auto py-2"
                value={taskDetail}
                onChange={(e) => setTaskDetail(e.target.value)}
                placeholder="Notes for staff…"
              />
            </div>

            <div className="co-row justify-end pt-1">
              <button
                type="button"
                className="co-btn co-btn-sm"
                onClick={() => setTaskModalOpen(false)}
                disabled={createTaskMutation.isPending}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="co-btn co-btn-sm co-btn-primary"
                disabled={createTaskMutation.isPending}
              >
                <Plus size={13} />
                {createTaskMutation.isPending ? 'Saving…' : 'Create task'}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
