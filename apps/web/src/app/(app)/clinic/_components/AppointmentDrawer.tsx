'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  ExternalLink,
  Handshake,
  IndianRupee,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  Trash2,
  User,
  Users,
  Video,
} from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmDialog, Drawer, StatusChip } from '@/components/common';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { dateLabel, money, timeLabel } from '@/lib/utils';
import {
  APPOINTMENT_STATUS_ACTIONS,
  type AppointmentDto,
  type ClinicTaskDto,
  type ClinicVisitDto,
  cleanTreatmentLabel,
  digitsOnly,
  getAppointmentCategory,
  getAppointmentPatientName,
  toDateInput,
  toTimeInput,
} from './types';

export interface AppointmentDrawerProps {
  appointment: AppointmentDto;
  onClose: () => void;
  onUpdated?: (updated: AppointmentDto) => void;
  onDeleted?: (id: number) => void;
}

export function AppointmentDrawer({
  appointment,
  onClose,
  onUpdated,
  onDeleted,
}: AppointmentDrawerProps) {
  const qc = useQueryClient();
  const isMisha = getAppointmentCategory(appointment) === 'misha';
  const hostName = appointment.provider || (isMisha ? 'Vishw' : 'Dr. Aditya Shah');
  const patientName = getAppointmentPatientName(appointment);
  const treatment = cleanTreatmentLabel(appointment.treatment);
  const cleanPh = digitsOnly(appointment.phone);

  const md = appointment.bookingMetadata ?? {};
  const meetingLink =
    typeof md.meeting_link === 'string' && md.meeting_link.startsWith('http')
      ? md.meeting_link
      : typeof md.meetingUrl === 'string' && md.meetingUrl.startsWith('http')
        ? md.meetingUrl
        : null;
  const isMeet = Boolean(meetingLink) || isMisha;

  // Reschedule state
  const [showReschedule, setShowReschedule] = useState(false);
  const [rescheduleDate, setRescheduleDate] = useState(() =>
    toDateInput(new Date(appointment.startsAt)),
  );
  const [rescheduleTime, setRescheduleTime] = useState(() =>
    toTimeInput(new Date(appointment.startsAt)),
  );

  // Complete appointment state
  const [showComplete, setShowComplete] = useState(false);
  const [visitType, setVisitType] = useState('consultation');
  const [visitProvider, setVisitProvider] = useState(hostName);
  const [revenueAmount, setRevenueAmount] = useState(() =>
    String(Number(appointment.amount) || 0),
  );
  const [visitOutcome, setVisitOutcome] = useState('');
  const [visitNotes, setVisitNotes] = useState('');
  const [nextSteps, setNextSteps] = useState('');
  const [followUpTitle, setFollowUpTitle] = useState('');
  const [followUpDueDate, setFollowUpDueDate] = useState('');

  // Standalone follow-up task state
  const [showTaskForm, setShowTaskForm] = useState(false);
  const [taskTitle, setTaskTitle] = useState(`Follow up with ${patientName}`);
  const [taskPriority, setTaskPriority] = useState<'low' | 'normal' | 'high' | 'urgent'>('normal');
  const [taskDueDate, setTaskDueDate] = useState('');
  const [taskDetail, setTaskDetail] = useState('');

  // Confirm delete dialog
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const updateMutation = useMutation({
    mutationFn: async (body: {
      status?: string;
      startsAt?: string;
      amount?: number;
      cancellationReason?: string;
    }) => apiClient.patch<AppointmentDto>(`/clinic/appointments/${appointment.id}`, body),
    onSuccess: (updated, vars) => {
      if (vars.startsAt) {
        toast.success('Appointment rescheduled');
        setShowReschedule(false);
      } else if (vars.status) {
        toast.success(`Status updated to ${vars.status.replace('_', ' ')}`);
      }
      void qc.invalidateQueries({ queryKey: ['clinic'] });
      onUpdated?.(updated);
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to update appointment');
    },
  });

  const completeMutation = useMutation({
    mutationFn: async () => {
      const nextAmt = Number(revenueAmount) || 0;
      const currentAmt = Number(appointment.amount) || 0;
      if (nextAmt !== currentAmt) {
        await apiClient.patch<AppointmentDto>(`/clinic/appointments/${appointment.id}`, {
          amount: nextAmt,
          syncCal: false,
        });
      }

      const result = await apiClient.post<{
        appointment: AppointmentDto;
        visit: ClinicVisitDto;
      }>(`/clinic/appointments/${appointment.id}/complete`, {
        visitType,
        provider: visitProvider.trim() || hostName,
        branchId: appointment.branchId,
        branchName: appointment.branchName,
        notes: visitNotes.trim() || null,
        outcome: visitOutcome.trim() || null,
        nextSteps: nextSteps.trim() || null,
      });

      if (followUpTitle.trim()) {
        await apiClient.post<ClinicTaskDto>('/clinic/tasks', {
          branchId: appointment.branchId,
          contactId: appointment.contactId,
          title: followUpTitle.trim(),
          detail: nextSteps.trim() || `Follow-up from ${treatment} visit`,
          priority: 'normal',
          status: 'open',
          dueAt: followUpDueDate ? new Date(`${followUpDueDate}T10:00:00`).toISOString() : null,
          href: '/clinic/appointments',
        });
      }

      return result;
    },
    onSuccess: (result) => {
      toast.success('Appointment completed & clinical visit logged');
      setShowComplete(false);
      void qc.invalidateQueries({ queryKey: ['clinic'] });
      onUpdated?.(result.appointment);
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to complete appointment');
    },
  });

  const createTaskMutation = useMutation({
    mutationFn: async () =>
      apiClient.post<ClinicTaskDto>('/clinic/tasks', {
        branchId: appointment.branchId,
        contactId: appointment.contactId,
        title: taskTitle.trim(),
        detail: taskDetail.trim() || null,
        priority: taskPriority,
        status: 'open',
        dueAt: taskDueDate ? new Date(`${taskDueDate}T10:00:00`).toISOString() : null,
        href: '/clinic/appointments',
      }),
    onSuccess: () => {
      toast.success('Follow-up task added to clinic queue');
      setShowTaskForm(false);
      setTaskDetail('');
      void qc.invalidateQueries({ queryKey: ['clinic'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to create follow-up task');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => apiClient.delete(`/clinic/appointments/${appointment.id}`),
    onSuccess: () => {
      toast.success('Appointment deleted');
      setConfirmDeleteOpen(false);
      void qc.invalidateQueries({ queryKey: ['clinic'] });
      onDeleted?.(appointment.id);
      onClose();
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to delete appointment');
    },
  });

  const busy =
    updateMutation.isPending ||
    completeMutation.isPending ||
    createTaskMutation.isPending ||
    deleteMutation.isPending;

  return (
    <>
      <Drawer
        title={patientName}
        subtitle={`${dateLabel(appointment.startsAt)} · ${timeLabel(appointment.startsAt)} · ${treatment}`}
        onClose={onClose}
      >
        {/* Summary Chips */}
        <div className="co-row flex-wrap gap-2">
          <StatusChip status={appointment.status} />
          {isMisha ? (
            <span
              className="co-chip font-bold"
              style={{
                background: '#F5F3FF',
                color: '#7C3AED',
                border: '1px solid #DDD6FE',
              }}
            >
              <Handshake size={11} /> Partnership · {hostName}
            </span>
          ) : (
            <span
              className="co-chip font-bold"
              style={{
                background: '#FDF2F8',
                color: '#CB3273',
                border: '1px solid #FBCFE8',
              }}
            >
              <User size={11} /> Consultation · {hostName}
            </span>
          )}
          {appointment.source ? (
            <span className="co-chip co-c-p font-semibold">
              <CalendarDays size={11} /> {appointment.source}
            </span>
          ) : null}
          {appointment.branchName ? (
            <span className="co-chip co-c-n">
              <MapPin size={11} /> {appointment.branchName}
            </span>
          ) : (
            <span className="co-chip co-c-n text-slate-500">
              <MapPin size={11} /> Unassigned branch
            </span>
          )}
          <span className="co-chip co-c-n font-semibold">
            <Users size={11} /> {appointment.durationMin} min
          </span>
          {Number(appointment.amount) > 0 ? (
            <span className="co-chip co-c-g font-semibold">
              <IndianRupee size={11} /> {money(appointment.amount)}
            </span>
          ) : null}
        </div>

        {/* Contact Actions */}
        <div className="co-row flex-wrap gap-2">
          {appointment.phone ? (
            <a href={`tel:${appointment.phone}`} className="co-chip co-c-p no-underline">
              <Phone size={11} /> {appointment.phone}
            </a>
          ) : null}
          {cleanPh ? (
            <Link
              href={`/clinic/inbox?phone=${cleanPh}&name=${encodeURIComponent(patientName)}`}
              className="co-chip co-c-g no-underline"
            >
              <MessageCircle size={11} /> Open WhatsApp Inbox
            </Link>
          ) : null}
          {appointment.email ? (
            <a href={`mailto:${appointment.email}`} className="co-chip co-c-n no-underline">
              <Mail size={11} /> {appointment.email}
            </a>
          ) : null}
          {appointment.contactId ? (
            <Link href={`/leads/${appointment.contactId}`} className="co-chip co-c-m no-underline">
              <ExternalLink size={11} /> Patient Profile
            </Link>
          ) : null}
        </div>

        {/* Online Meeting Link */}
        {isMeet && meetingLink ? (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-blue-50 px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-blue-800">
              <Video size={16} className="text-blue-600" />
              <span>Online Video Consultation</span>
            </div>
            <a
              href={meetingLink}
              target="_blank"
              rel="noopener noreferrer"
              className="co-btn co-btn-sm co-btn-primary"
            >
              <ExternalLink size={12} /> Join Meet
            </a>
          </div>
        ) : null}

        {/* Booking Notes */}
        {appointment.notes ? (
          <div className="rounded-xl border border-[#F3D9E5] bg-[#FDF7FA] px-3.5 py-3">
            <div className="co-label mb-1.5 text-[#A4285E]">Booking Notes</div>
            <p className="co-sm whitespace-pre-line leading-relaxed text-slate-700">
              {appointment.notes}
            </p>
          </div>
        ) : null}

        {/* Update Status */}
        <div>
          <div className="co-label mb-2">Update status</div>
          <div className="co-row flex-wrap gap-1.5">
            {APPOINTMENT_STATUS_ACTIONS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`co-btn co-btn-sm ${
                  appointment.status === value ? 'co-btn-primary' : ''
                }`}
                onClick={() => updateMutation.mutate({ status: value })}
                disabled={busy || appointment.status === value}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Complete Appointment -> Logs Visit + Revenue + Next Follow-up */}
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[13px] font-semibold text-emerald-950">
                Complete &amp; Log Clinical Visit
              </div>
              <div className="text-[11.5px] text-emerald-800">
                Records a completed clinic visit, updates collected revenue, and schedules next
                follow-up.
              </div>
            </div>
            <button
              type="button"
              className="co-btn co-btn-sm co-btn-primary shrink-0"
              onClick={() => setShowComplete((v) => !v)}
              disabled={busy}
            >
              <CheckCircle2 size={13} />
              {showComplete ? 'Hide form' : 'Complete visit'}
            </button>
          </div>

          {showComplete ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                completeMutation.mutate();
              }}
              className="mt-3 flex flex-col gap-3 border-t border-emerald-200/80 pt-3"
            >
              <div className="co-form-grid">
                <div className="co-field">
                  <label className="co-label">Visit Type</label>
                  <select
                    className="co-input"
                    value={visitType}
                    onChange={(e) => setVisitType(e.target.value)}
                  >
                    <option value="consultation">Consultation</option>
                    <option value="procedure">Procedure / Session</option>
                    <option value="follow_up">Follow-up</option>
                    <option value="review">Post-care Review</option>
                  </select>
                </div>

                <div className="co-field">
                  <label className="co-label">Revenue / Fee (₹)</label>
                  <input
                    type="number"
                    min={0}
                    className="co-input"
                    value={revenueAmount}
                    onChange={(e) => setRevenueAmount(e.target.value)}
                  />
                </div>

                <div className="co-field">
                  <label className="co-label">Doctor / Provider</label>
                  <input
                    type="text"
                    className="co-input"
                    value={visitProvider}
                    onChange={(e) => setVisitProvider(e.target.value)}
                    placeholder="Dr. Aditya Shah"
                  />
                </div>

                <div className="co-field">
                  <label className="co-label">Outcome</label>
                  <input
                    type="text"
                    className="co-input"
                    value={visitOutcome}
                    onChange={(e) => setVisitOutcome(e.target.value)}
                    placeholder="e.g. Package started, Prescribed care"
                  />
                </div>

                <div className="co-field co-span-2">
                  <label className="co-label">Clinical Notes</label>
                  <textarea
                    rows={2}
                    className="co-input h-auto py-2"
                    value={visitNotes}
                    onChange={(e) => setVisitNotes(e.target.value)}
                    placeholder="Observations, skin/hair assessment, treatment given…"
                  />
                </div>

                <div className="co-field co-span-2">
                  <label className="co-label">Next Steps / Care Plan</label>
                  <input
                    type="text"
                    className="co-input"
                    value={nextSteps}
                    onChange={(e) => setNextSteps(e.target.value)}
                    placeholder="e.g. Session 2 in 3 weeks, SPF & serum regimen"
                  />
                </div>

                <div className="co-field">
                  <label className="co-label">Next Follow-up Task (optional)</label>
                  <input
                    type="text"
                    className="co-input"
                    value={followUpTitle}
                    onChange={(e) => setFollowUpTitle(e.target.value)}
                    placeholder={`Follow up with ${patientName}`}
                  />
                </div>

                <div className="co-field">
                  <label className="co-label">Follow-up Due Date</label>
                  <input
                    type="date"
                    className="co-input"
                    value={followUpDueDate}
                    onChange={(e) => setFollowUpDueDate(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  className="co-btn co-btn-sm"
                  onClick={() => setShowComplete(false)}
                  disabled={busy}
                >
                  Cancel
                </button>
                <button type="submit" className="co-btn co-btn-sm co-btn-primary" disabled={busy}>
                  {completeMutation.isPending ? 'Saving visit…' : 'Confirm & Log Visit'}
                </button>
              </div>
            </form>
          ) : null}
        </div>

        {/* Reschedule & Follow-up Task Toggles */}
        <div className="flex flex-col gap-3">
          <div className="co-row gap-2">
            <button
              type="button"
              className="co-btn co-btn-sm"
              onClick={() => setShowReschedule((v) => !v)}
              disabled={busy}
            >
              <Clock size={13} /> {showReschedule ? 'Hide reschedule' : 'Reschedule'}
            </button>

            <button
              type="button"
              className="co-btn co-btn-sm"
              onClick={() => setShowTaskForm((v) => !v)}
              disabled={busy}
            >
              <ClipboardList size={13} /> {showTaskForm ? 'Hide task' : 'Create follow-up task'}
            </button>
          </div>

          {showReschedule ? (
            <div className="co-form-grid rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="co-field">
                <label className="co-label" htmlFor="co-rdate">
                  New date
                </label>
                <input
                  id="co-rdate"
                  type="date"
                  className="co-input"
                  value={rescheduleDate}
                  onChange={(e) => setRescheduleDate(e.target.value)}
                />
              </div>
              <div className="co-field">
                <label className="co-label" htmlFor="co-rtime">
                  New time
                </label>
                <input
                  id="co-rtime"
                  type="time"
                  className="co-input"
                  value={rescheduleTime}
                  onChange={(e) => setRescheduleTime(e.target.value)}
                />
              </div>
              <div className="co-span-2 flex justify-end">
                <button
                  type="button"
                  className="co-btn co-btn-primary co-btn-sm"
                  disabled={busy}
                  onClick={() => {
                    const next = new Date(`${rescheduleDate}T${rescheduleTime}:00`);
                    if (Number.isNaN(next.getTime())) {
                      toast.error('Please enter a valid date and time');
                      return;
                    }
                    updateMutation.mutate({ startsAt: next.toISOString() });
                  }}
                >
                  {updateMutation.isPending ? 'Saving…' : 'Save new time'}
                </button>
              </div>
            </div>
          ) : null}

          {showTaskForm ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!taskTitle.trim()) {
                  toast.error('Task title is required');
                  return;
                }
                createTaskMutation.mutate();
              }}
              className="co-form-grid rounded-xl border border-[#F3D9E5] bg-[#FDF7FA] p-3"
            >
              <div className="co-field co-span-2">
                <label className="co-label">Follow-up Task Title *</label>
                <input
                  type="text"
                  className="co-input"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  required
                />
              </div>
              <div className="co-field">
                <label className="co-label">Priority</label>
                <select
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
                <label className="co-label">Due Date</label>
                <input
                  type="date"
                  className="co-input"
                  value={taskDueDate}
                  onChange={(e) => setTaskDueDate(e.target.value)}
                />
              </div>
              <div className="co-field co-span-2">
                <label className="co-label">Details</label>
                <input
                  type="text"
                  className="co-input"
                  value={taskDetail}
                  onChange={(e) => setTaskDetail(e.target.value)}
                  placeholder="Optional instructions for front desk"
                />
              </div>
              <div className="co-span-2 flex justify-end">
                <button type="submit" className="co-btn co-btn-sm co-btn-primary" disabled={busy}>
                  <Plus size={12} /> {createTaskMutation.isPending ? 'Adding…' : 'Add task'}
                </button>
              </div>
            </form>
          ) : null}
        </div>

        {/* Footer Actions: Cancel / Delete */}
        <div className="co-spread mt-auto border-t border-[#F3D9E5] pt-4">
          <div className="flex items-center gap-2">
            {appointment.status !== 'cancelled' ? (
              <button
                type="button"
                className="co-btn co-btn-sm"
                style={{ color: '#B45309' }}
                onClick={() =>
                  updateMutation.mutate({
                    status: 'cancelled',
                    cancellationReason: 'Cancelled by clinic staff',
                  })
                }
                disabled={busy}
              >
                Cancel booking
              </button>
            ) : null}
            <button
              type="button"
              className="co-btn co-btn-sm co-btn-ghost"
              style={{ color: '#B91C1C' }}
              onClick={() => setConfirmDeleteOpen(true)}
              disabled={busy}
            >
              <Trash2 size={13} /> Delete
            </button>
          </div>
          <button type="button" className="co-btn co-btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
      </Drawer>

      {confirmDeleteOpen ? (
        <ConfirmDialog
          title="Delete appointment?"
          description={`Permanently delete ${patientName}'s appointment scheduled for ${dateLabel(
            appointment.startsAt,
          )} at ${timeLabel(appointment.startsAt)}? This action cannot be undone.`}
          confirmLabel="Yes, delete"
          loading={deleteMutation.isPending}
          onConfirm={() => deleteMutation.mutate()}
          onCancel={() => setConfirmDeleteOpen(false)}
        />
      ) : null}
    </>
  );
}
