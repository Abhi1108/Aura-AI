'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarDays,
  Clock,
  ExternalLink,
  Mail,
  MessageCircle,
  Package,
  Pencil,
  Phone,
  PhoneCall,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Avatar,
  Drawer,
  EmptyState,
  Spinner,
  StatusChip,
} from '@/components/common';
import { useBranch } from '@/contexts/BranchContext';
import { apiClient } from '@/lib/api-client';
import { dateLabel, datetimeLabel, timeLabel } from '@/lib/utils';
import { ConsentDndCard } from './ConsentDndCard';
import { ClinicNotesTimeline, TreatmentPackagesSection } from './LeadPackagesNotes';
import {
  PATIENT_CARE_STAGES,
  contactDisplayName,
  formatPhoneDisplay,
  getPatientCareStage,
  isPlaceholderEmail,
  type ClinicVisitDto,
  type ContactDetailDto,
  type ContactDto,
} from './types';

type DrawerTab = 'overview' | 'visits' | 'appointments' | 'packages' | 'notes';

interface PatientDrawerProps {
  contactId: number;
  onClose: () => void;
  onEditClick?: (patient: ContactDto) => void;
  onDeleteClick?: (patient: ContactDto) => void;
  canDelete?: boolean;
}

function defaultLocalDatetime(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(
    now.getHours(),
  )}:${pad(now.getMinutes())}`;
}

export function PatientDrawer({
  contactId,
  onClose,
  onEditClick,
  onDeleteClick,
  canDelete = false,
}: PatientDrawerProps) {
  const queryClient = useQueryClient();
  const { branches, selectedBranch } = useBranch();
  const branchOptions = useMemo(
    () => branches.map((b) => b.name).filter(Boolean),
    [branches],
  );

  const [tab, setTab] = useState<DrawerTab>('overview');
  const [showAddVisit, setShowAddVisit] = useState(false);
  const [visitDate, setVisitDate] = useState(defaultLocalDatetime);
  const [visitType, setVisitType] = useState('Consultation');
  const [provider, setProvider] = useState('');
  const [visitBranch, setVisitBranch] = useState(selectedBranch || branchOptions[0] || '');
  const [outcome, setOutcome] = useState('completed');
  const [visitNotes, setVisitNotes] = useState('');
  const [nextSteps, setNextSteps] = useState('');

  const [editingVisitId, setEditingVisitId] = useState<number | null>(null);
  const [editVisitNotes, setEditVisitNotes] = useState('');
  const [editVisitNextSteps, setEditVisitNextSteps] = useState('');

  const detailQuery = useQuery({
    queryKey: ['contact', contactId],
    staleTime: 30_000,
    queryFn: () => apiClient.get<ContactDetailDto>(`/contacts/${contactId}`),
  });

  const updateStage = useMutation({
    mutationFn: (pipelineStage: string) =>
      apiClient.patch<ContactDto>(`/contacts/${contactId}`, { pipelineStage }),
    onSuccess: () => {
      toast.success('Patient care stage updated');
      void queryClient.invalidateQueries({ queryKey: ['contact', contactId] });
      void queryClient.invalidateQueries({ queryKey: ['contacts'] });
      void queryClient.invalidateQueries({ queryKey: ['clinic'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to update care stage');
    },
  });

  const createVisit = useMutation({
    mutationFn: () => {
      const matchedBranch = branches.find((b) => b.name === visitBranch);
      return apiClient.post<ClinicVisitDto>('/clinic/visits', {
        contactId,
        patientName: detailQuery.data ? contactDisplayName(detailQuery.data) : 'Patient',
        phone: detailQuery.data?.phone || null,
        branchId: matchedBranch?.id ?? null,
        branchName: visitBranch || null,
        provider: provider.trim() || null,
        visitType: visitType || 'Consultation',
        visitDate: new Date(visitDate).toISOString(),
        notes: visitNotes.trim() || null,
        outcome: outcome || 'completed',
        nextSteps: nextSteps.trim() || null,
      });
    },
    onSuccess: () => {
      setShowAddVisit(false);
      setVisitNotes('');
      setNextSteps('');
      toast.success('Clinic visit recorded');
      void queryClient.invalidateQueries({ queryKey: ['contact', contactId] });
      void queryClient.invalidateQueries({ queryKey: ['clinic'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to save visit');
    },
  });

  const updateVisit = useMutation({
    mutationFn: ({ id, notes, next }: { id: number; notes: string | null; next: string | null }) =>
      apiClient.patch<ClinicVisitDto>(`/clinic/visits/${id}`, {
        notes,
        nextSteps: next,
      }),
    onSuccess: () => {
      setEditingVisitId(null);
      toast.success('Visit note updated');
      void queryClient.invalidateQueries({ queryKey: ['contact', contactId] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to update visit');
    },
  });

  const deleteVisit = useMutation({
    mutationFn: (visitId: number) => apiClient.delete(`/clinic/visits/${visitId}`),
    onSuccess: () => {
      toast.success('Visit deleted');
      void queryClient.invalidateQueries({ queryKey: ['contact', contactId] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to delete visit');
    },
  });

  const p = detailQuery.data;
  const notes = p?.clinicNotes ?? [];
  const appts = p?.appointments ?? [];
  const packages = p?.clinicPackages ?? [];
  const visits = p?.clinicVisits ?? [];
  const currentStage = p ? getPatientCareStage(p, packages.length, appts.length) : PATIENT_CARE_STAGES[0]!;
  const displayEmail = p && !isPlaceholderEmail(p.email) ? p.email : null;
  const displayPhone = p ? formatPhoneDisplay(p.phone) : '';

  return (
    <Drawer
      title={p ? contactDisplayName(p) : 'Patient'}
      subtitle={p ? [displayEmail, displayPhone].filter(Boolean).join(' · ') : ''}
      onClose={onClose}
      actions={
        <div className="flex items-center gap-1.5">
          {p?.phone ? (
            <a
              href={`tel:${p.phone}`}
              className="co-btn co-btn-sm co-icon-btn"
              aria-label="Call patient"
            >
              <Phone className="h-3.5 w-3.5" />
            </a>
          ) : null}
          {p && onEditClick ? (
            <button
              type="button"
              className="co-btn co-btn-sm co-btn-ghost"
              onClick={() => onEditClick(p)}
              title="Edit Patient Details"
            >
              <Pencil className="h-3.5 w-3.5" /> Edit
            </button>
          ) : null}
          {p && canDelete && onDeleteClick ? (
            <button
              type="button"
              className="co-btn co-btn-sm co-btn-ghost"
              style={{ color: '#DC2626', borderColor: '#FCA5A5', background: '#FEF2F2' }}
              onClick={() => onDeleteClick(p)}
              title="Delete Patient"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      }
    >
      {detailQuery.isLoading ? (
        <Spinner label="Loading patient record…" />
      ) : detailQuery.isError || !p ? (
        <EmptyState title="Could not load patient">
          <p className="co-sm co-mut mt-1">
            {detailQuery.error instanceof Error ? detailQuery.error.message : 'Patient not found'}
          </p>
        </EmptyState>
      ) : (
        <>
          <div className="co-row" style={{ gap: 12 }}>
            <Avatar first={p.firstName} last={p.lastName} size="lg" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[15px] font-semibold text-slate-900">
                  {contactDisplayName(p)}
                </div>
                <Link
                  href={`/leads/${p.id}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#A4285E] hover:underline"
                >
                  Full Profile <ExternalLink className="h-3 w-3" />
                </Link>
              </div>
              <div className="co-xs co-mut">
                Aura Laser &amp; Cosmetic Clinic · Patient #{p.id}
                {p.concern ? ` · ${p.concern}` : ''}
              </div>
              <div className="co-row mt-2" style={{ gap: 6 }}>
                <span
                  className="co-chip"
                  style={{
                    background: currentStage.bg,
                    color: currentStage.color,
                    borderColor: `${currentStage.color}40`,
                    fontWeight: 600,
                    fontSize: 11,
                  }}
                >
                  {currentStage.chipLabel}
                </span>
                <span className="co-chip co-c-n">
                  <CalendarDays className="h-3 w-3" /> {appts.length} appointments
                </span>
                <span className="co-chip co-c-g">
                  <CalendarDays className="h-3 w-3" /> {visits.length} visits
                </span>
                {packages.length > 0 ? (
                  <span className="co-chip co-c-n">
                    <Package className="h-3 w-3" /> {packages.length} packages
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <span className="co-xs co-mut whitespace-nowrap font-bold uppercase tracking-wider">
              Care Stage:
            </span>
            <select
              value={currentStage.name}
              onChange={(e) => updateStage.mutate(e.target.value)}
              disabled={updateStage.isPending}
              className="co-input h-8 flex-1 text-xs font-semibold"
            >
              {PATIENT_CARE_STAGES.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name} ({s.short})
                </option>
              ))}
            </select>
            {updateStage.isPending ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-slate-400" />
            ) : null}
          </div>

          <div className="co-row" style={{ gap: 8 }}>
            {displayPhone ? (
              <a className="co-chip co-c-p" href={`tel:${p.phone}`}>
                <Phone className="h-3 w-3" /> Call {displayPhone}
              </a>
            ) : null}
            {p.phone ? (
              <a
                className="co-chip co-c-p"
                href={`https://wa.me/${p.phone.replace(/[^0-9]/g, '')}`}
                target="_blank"
                rel="noreferrer"
              >
                <MessageCircle className="h-3 w-3" /> WhatsApp
              </a>
            ) : null}
            {displayEmail ? (
              <a className="co-chip co-c-n" href={`mailto:${displayEmail}`}>
                <Mail className="h-3 w-3" /> {displayEmail}
              </a>
            ) : null}
            <Link href="/clinic/appointments" className="co-chip co-c-n">
              <CalendarDays className="h-3 w-3" /> Book consultation
            </Link>
            <Link href="/clinic/dialer" className="co-chip co-c-n">
              <PhoneCall className="h-3 w-3" /> AI Dialer
            </Link>
          </div>

          <div className="co-tabs">
            {(
              [
                { value: 'overview', label: 'Overview' },
                { value: 'visits', label: `Visits (${visits.length})` },
                { value: 'appointments', label: `Appointments (${appts.length})` },
                { value: 'packages', label: `Packages (${packages.length})` },
                { value: 'notes', label: `Notes (${notes.length})` },
              ] as Array<{ value: DrawerTab; label: string }>
            ).map((item) => (
              <button
                key={item.value}
                type="button"
                className={`co-tab ${tab === item.value ? 'on' : ''}`}
                onClick={() => setTab(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tab === 'overview' ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="co-label">Upcoming Appointment</div>
                {appts.length > 0 ? (
                  <div className="co-card p-3">
                    <div className="font-semibold text-slate-900">
                      {appts[0]!.treatment || 'Consultation'}
                    </div>
                    <div className="co-xs co-mut mt-0.5">
                      {dateLabel(appts[0]!.startsAt)} · {timeLabel(appts[0]!.startsAt)}
                      {appts[0]!.branchName ? ` · ${appts[0]!.branchName}` : ''}
                    </div>
                  </div>
                ) : (
                  <p className="co-sm co-mut">No upcoming appointments.</p>
                )}
              </div>

              <div className="space-y-2">
                <div className="co-label">Last Visit</div>
                {visits.length > 0 ? (
                  <div className="co-card p-3">
                    <div className="font-semibold text-slate-900">
                      {datetimeLabel(visits[0]!.visitDate)}
                    </div>
                    <div className="co-xs co-mut mt-0.5">
                      {visits[0]!.visitType}
                      {visits[0]!.provider ? ` · ${visits[0]!.provider}` : ''}
                    </div>
                  </div>
                ) : (
                  <p className="co-sm co-mut">No recorded clinic visits yet.</p>
                )}
              </div>

              <ConsentDndCard
                contactId={p.id}
                email={p.email}
                phone={p.phone}
                phoneE164={p.phoneE164}
                doNotCall={p.doNotCall}
                initialConsent={p.consent}
                compact
              />
            </div>
          ) : null}

          {tab === 'visits' ? (
            <div className="space-y-3">
              <div className="co-spread">
                <span className="co-xs co-mut">
                  Record clinic visits &amp; what the patient discussed at each visit.
                </span>
                <button
                  type="button"
                  className="co-btn co-btn-primary co-btn-sm"
                  onClick={() => setShowAddVisit((v) => !v)}
                >
                  <Plus className="h-3.5 w-3.5" /> {showAddVisit ? 'Close' : 'Add Visit'}
                </button>
              </div>

              {showAddVisit ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!visitDate) return;
                    createVisit.mutate();
                  }}
                  className="space-y-3 rounded-xl border border-[#F3D9E5] bg-[#FFF9FC] p-3.5"
                >
                  <div className="co-form-grid">
                    <div className="co-field">
                      <label className="co-label">Visit Date &amp; Time *</label>
                      <input
                        type="datetime-local"
                        className="co-input"
                        value={visitDate}
                        onChange={(e) => setVisitDate(e.target.value)}
                        required
                      />
                    </div>
                    <div className="co-field">
                      <label className="co-label">Visit Type</label>
                      <select
                        className="co-input"
                        value={visitType}
                        onChange={(e) => setVisitType(e.target.value)}
                      >
                        <option value="Consultation">Consultation</option>
                        <option value="Follow-up">Follow-up</option>
                        <option value="Treatment Session">Treatment Session</option>
                        <option value="Procedure">Procedure</option>
                        <option value="Review">Review</option>
                      </select>
                    </div>
                    <div className="co-field">
                      <label className="co-label">Doctor / Provider</label>
                      <input
                        className="co-input"
                        value={provider}
                        onChange={(e) => setProvider(e.target.value)}
                        placeholder="Dr. Aditya Shah"
                      />
                    </div>
                    <div className="co-field">
                      <label className="co-label">Branch</label>
                      <select
                        className="co-input"
                        value={visitBranch}
                        onChange={(e) => setVisitBranch(e.target.value)}
                      >
                        {branchOptions.map((bName) => (
                          <option key={bName} value={bName}>
                            {bName}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="co-field co-span-2">
                      <label className="co-label">Visit Note</label>
                      <textarea
                        rows={2}
                        value={visitNotes}
                        onChange={(e) => setVisitNotes(e.target.value)}
                        placeholder="What was discussed / patient feedback…"
                      />
                    </div>
                    <div className="co-field">
                      <label className="co-label">Outcome</label>
                      <select
                        className="co-input"
                        value={outcome}
                        onChange={(e) => setOutcome(e.target.value)}
                      >
                        <option value="completed">Completed</option>
                        <option value="scheduled">Scheduled</option>
                        <option value="no_show">No Show</option>
                      </select>
                    </div>
                    <div className="co-field">
                      <label className="co-label">Next Steps</label>
                      <input
                        className="co-input"
                        value={nextSteps}
                        onChange={(e) => setNextSteps(e.target.value)}
                        placeholder="Follow up in 7 days"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      className="co-btn co-btn-sm"
                      onClick={() => setShowAddVisit(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="co-btn co-btn-primary co-btn-sm"
                      disabled={createVisit.isPending}
                    >
                      {createVisit.isPending ? 'Saving…' : 'Save Visit'}
                    </button>
                  </div>
                </form>
              ) : null}

              {visits.length === 0 ? (
                <p className="co-sm co-mut">No visits recorded yet.</p>
              ) : (
                <div className="co-list">
                  {visits.map((v) => {
                    const isEditingThis = editingVisitId === v.id;
                    return (
                      <div
                        key={v.id}
                        className="co-list-item flex-col items-stretch gap-1.5"
                        style={{ flexDirection: 'column', alignItems: 'stretch' }}
                      >
                        <div className="co-spread">
                          <span className="text-[13px] font-semibold text-slate-900">
                            {v.visitType || 'Visit'}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <StatusChip status={v.outcome || 'completed'} />
                            <button
                              type="button"
                              className="co-btn co-btn-sm co-btn-ghost"
                              onClick={() => {
                                if (isEditingThis) {
                                  setEditingVisitId(null);
                                } else {
                                  setEditingVisitId(v.id);
                                  setEditVisitNotes(v.notes || '');
                                  setEditVisitNextSteps(v.nextSteps || '');
                                }
                              }}
                            >
                              <Pencil className="h-3 w-3" /> {v.notes ? 'Edit' : 'Note'}
                            </button>
                            <button
                              type="button"
                              className="co-btn co-btn-sm co-btn-ghost text-red-600"
                              onClick={() => deleteVisit.mutate(v.id)}
                              title="Delete visit"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>

                        <div className="co-xs co-mut">
                          {v.visitDate ? datetimeLabel(v.visitDate) : 'Date not set'}
                          {v.branchName ? ` · ${v.branchName}` : ''}
                          {v.provider ? ` · ${v.provider}` : ''}
                        </div>

                        {isEditingThis ? (
                          <div className="mt-1 space-y-2">
                            <textarea
                              rows={2}
                              value={editVisitNotes}
                              onChange={(e) => setEditVisitNotes(e.target.value)}
                              placeholder="What was discussed during this visit…"
                            />
                            <input
                              className="co-input"
                              value={editVisitNextSteps}
                              onChange={(e) => setEditVisitNextSteps(e.target.value)}
                              placeholder="Next steps (optional)"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                className="co-btn co-btn-sm"
                                onClick={() => setEditingVisitId(null)}
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                className="co-btn co-btn-primary co-btn-sm"
                                disabled={updateVisit.isPending}
                                onClick={() =>
                                  updateVisit.mutate({
                                    id: v.id,
                                    notes: editVisitNotes.trim() || null,
                                    next: editVisitNextSteps.trim() || null,
                                  })
                                }
                              >
                                {updateVisit.isPending ? 'Saving…' : 'Save Note'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            {v.notes ? (
                              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-800 whitespace-pre-wrap">
                                <span className="mb-0.5 block text-[10px] font-bold uppercase text-slate-500">
                                  Visit Note
                                </span>
                                {v.notes}
                              </div>
                            ) : null}
                            {v.nextSteps ? (
                              <div className="co-xs co-mut">Next: {v.nextSteps}</div>
                            ) : null}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}

          {tab === 'appointments' ? (
            <div className="co-list">
              {appts.length === 0 ? (
                <p className="co-sm co-mut">No appointments booked.</p>
              ) : (
                appts.map((a) => (
                  <div key={a.id} className="co-list-item items-center">
                    <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#A4285E]" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-semibold text-slate-900">
                        {a.treatment || 'Appointment'}
                      </div>
                      <div className="co-xs co-mut">
                        {datetimeLabel(a.startsAt)}
                        {a.branchName ? ` · ${a.branchName}` : ''}
                      </div>
                    </div>
                    <StatusChip status={a.status} />
                  </div>
                ))
              )}
            </div>
          ) : null}

          {tab === 'packages' ? (
            <TreatmentPackagesSection contactId={p.id} packages={packages} />
          ) : null}

          {tab === 'notes' ? (
            <ClinicNotesTimeline contactId={p.id} notes={notes} />
          ) : null}
        </>
      )}
    </Drawer>
  );
}
