'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BellOff,
  Building2,
  CalendarDays,
  CalendarPlus,
  Check,
  Clock,
  Globe,
  HeartPulse,
  IndianRupee,
  Mail,
  MapPin,
  MessageCircle,
  Package,
  Pencil,
  Phone,
  PhoneCall,
  StickyNote,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Avatar,
  Card,
  CardHead,
  ConfirmDialog,
  EmptyState,
  PageHead,
  PillTabs,
  Spinner,
  StatusChip,
} from '@/components/common';
import { useAuthUser } from '@/contexts/AuthContext';
import { useBranch } from '@/contexts/BranchContext';
import { apiClient } from '@/lib/api-client';
import { dateLabel, datetimeLabel, money } from '@/lib/utils';
import { ConsentDndCard } from '../_components/ConsentDndCard';
import { ClinicNotesTimeline, TreatmentPackagesSection } from '../_components/LeadPackagesNotes';
import {
  LEAD_PIPELINE_STAGES,
  LEAD_STATUS_OPTIONS,
  PATIENT_CARE_STAGES,
  contactDisplayName,
  formatPhoneDisplay,
  getStageChipStyle,
  isPatientContact,
  isPlaceholderEmail,
  type ContactDetailDto,
  type ContactDto,
  type OrgUserOption,
} from '../_components/types';

type DetailTab = 'overview' | 'packages' | 'visits';

interface EditDraft {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  whatsapp: string;
  company: string;
  designation: string;
  website: string;
  industry: string;
  city: string;
  country: string;
  concern: string;
  source: string;
  dealValue: string;
  notes: string;
}

export default function LeadDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const authUser = useAuthUser();
  const { branches } = useBranch();

  const contactId = Number(params?.id);
  const isValidId = Number.isInteger(contactId) && contactId > 0;
  const isAdmin = authUser?.role === 'admin';
  const canDelete = authUser?.role === 'admin' || authUser?.role === 'leader';

  const [tab, setTab] = useState<DetailTab>('overview');
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<EditDraft | null>(null);
  const [showConvertConfirm, setShowConvertConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const detailQuery = useQuery({
    queryKey: ['contact', contactId],
    enabled: isValidId,
    staleTime: 30_000,
    queryFn: () => apiClient.get<ContactDetailDto>(`/contacts/${contactId}`),
  });

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', 'for-lead-detail'],
    enabled: isAdmin,
    staleTime: 60_000,
    queryFn: () => apiClient.get<OrgUserOption[]>('/admin/users'),
  });

  const updateContact = useMutation({
    mutationFn: (patch: Record<string, unknown>) =>
      apiClient.patch<ContactDto>(`/contacts/${contactId}`, patch),
    onSuccess: () => {
      setIsEditing(false);
      setDraft(null);
      toast.success('Contact updated');
      void queryClient.invalidateQueries({ queryKey: ['contact', contactId] });
      void queryClient.invalidateQueries({ queryKey: ['contacts'] });
      void queryClient.invalidateQueries({ queryKey: ['clinic'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to update contact');
    },
  });

  const convertToPatient = useMutation({
    mutationFn: () =>
      apiClient.post<ContactDto>(`/contacts/${contactId}/convert-to-patient`, {
        contactType: 'patient',
        pipelineStage: 'Stage 1: Discover',
      }),
    onSuccess: (updated) => {
      setShowConvertConfirm(false);
      toast.success(`${contactDisplayName(updated)} converted to Clinic Patient`);
      void queryClient.invalidateQueries({ queryKey: ['contact', contactId] });
      void queryClient.invalidateQueries({ queryKey: ['contacts'] });
      void queryClient.invalidateQueries({ queryKey: ['clinic'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Could not convert to patient');
    },
  });

  const deleteContact = useMutation({
    mutationFn: () => apiClient.delete(`/contacts/${contactId}`),
    onSuccess: () => {
      toast.success('Contact deleted');
      void queryClient.invalidateQueries({ queryKey: ['contacts'] });
      router.push('/leads');
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to delete contact');
    },
  });

  const ownerOptions = useMemo(() => {
    const list = usersQuery.data ?? [];
    if (list.length > 0) return list;
    if (authUser) {
      return [
        {
          id: authUser.id,
          firstName: authUser.firstName,
          lastName: authUser.lastName,
          email: authUser.email,
          role: authUser.role,
          isActive: authUser.isActive,
        },
      ];
    }
    return [];
  }, [usersQuery.data, authUser]);

  if (!isValidId) {
    return (
      <div className="clinic-os">
        <Card>
          <EmptyState title="Invalid contact ID">
            <Link href="/leads" className="co-btn co-btn-primary co-btn-sm mt-3">
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Leads
            </Link>
          </EmptyState>
        </Card>
      </div>
    );
  }

  if (detailQuery.isLoading) {
    return (
      <div className="clinic-os">
        <Card>
          <Spinner label="Loading contact profile…" />
        </Card>
      </div>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <div className="clinic-os">
        <Card>
          <EmptyState title="Contact not found">
            <p className="co-sm co-mut mt-1">
              {detailQuery.error instanceof Error
                ? detailQuery.error.message
                : 'This contact does not exist or belongs to another workspace.'}
            </p>
            <Link href="/leads" className="co-btn co-btn-primary co-btn-sm mt-3">
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Leads
            </Link>
          </EmptyState>
        </Card>
      </div>
    );
  }

  const contact = detailQuery.data;
  const fullName = contactDisplayName(contact);
  const cleanEmail = !isPlaceholderEmail(contact.email) ? contact.email : null;
  const displayPhone = formatPhoneDisplay(contact.phone);
  const displayWhatsapp = formatPhoneDisplay(contact.whatsapp);
  const stageStyle = getStageChipStyle(contact.pipelineStage);
  const isPatient = isPatientContact(contact);
  const notes = contact.clinicNotes ?? [];
  const packages = contact.clinicPackages ?? [];
  const appointments = contact.appointments ?? [];
  const visits = contact.clinicVisits ?? [];

  const allStageOptions = isPatient
    ? [...PATIENT_CARE_STAGES.map((s) => s.name), ...LEAD_PIPELINE_STAGES]
    : [...LEAD_PIPELINE_STAGES, ...PATIENT_CARE_STAGES.map((s) => s.name)];
  const stageSelectOptions = Array.from(
    new Set([contact.pipelineStage, ...allStageOptions].filter(Boolean)),
  );

  const startEditing = () => {
    setDraft({
      firstName: contact.firstName ?? '',
      lastName: contact.lastName ?? '',
      email: cleanEmail ?? '',
      phone: contact.phone ?? '',
      whatsapp: contact.whatsapp ?? '',
      company: contact.company ?? '',
      designation: contact.designation ?? '',
      website: contact.website ?? '',
      industry: contact.industry ?? '',
      city: contact.city ?? '',
      country: contact.country ?? 'India',
      concern: contact.concern ?? '',
      source: contact.source ?? '',
      dealValue: contact.dealValue ?? '0.00',
      notes: contact.notes ?? '',
    });
    setIsEditing(true);
  };

  const saveEditing = () => {
    if (!draft) return;
    updateContact.mutate({
      firstName: draft.firstName.trim(),
      lastName: draft.lastName.trim(),
      email: draft.email.trim() || null,
      phone: draft.phone.trim() || null,
      whatsapp: draft.whatsapp.trim() || null,
      company: draft.company.trim() || null,
      designation: draft.designation.trim() || null,
      website: draft.website.trim() || null,
      industry: draft.industry.trim() || null,
      city: draft.city.trim() || null,
      country: draft.country.trim() || null,
      concern: draft.concern.trim() || null,
      source: draft.source.trim() || null,
      dealValue: draft.dealValue.trim() ? Number(draft.dealValue) : 0,
      notes: draft.notes.trim() || null,
    });
  };

  const updateField = (key: keyof EditDraft) => (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    setDraft((prev) => (prev ? { ...prev, [key]: e.target.value } : prev));
  };

  return (
    <div className="clinic-os">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Link
            href="/leads"
            className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:text-[#A4285E]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Leads &amp; Pipeline
          </Link>
          <span>/</span>
          <span className="font-semibold text-slate-900">{fullName}</span>
        </div>

        <div className="flex items-center gap-2">
          {isPatient ? (
            <Link href="/clinic/patients" className="co-btn co-btn-sm">
              <HeartPulse className="h-3.5 w-3.5 text-[#A4285E]" />
              View in Clinic Patients
            </Link>
          ) : (
            <button
              type="button"
              className="co-btn co-btn-primary co-btn-sm"
              onClick={() => setShowConvertConfirm(true)}
            >
              <HeartPulse className="h-3.5 w-3.5" />
              Convert to Patient
            </button>
          )}
        </div>
      </div>

      <PageHead
        title={fullName}
        subtitle={
          [
            contact.concern || contact.designation,
            contact.company,
            displayPhone || cleanEmail,
          ]
            .filter(Boolean)
            .join(' · ') || `Contact #${contact.id}`
        }
      >
        {isEditing ? (
          <>
            <button
              type="button"
              className="co-btn co-btn-sm"
              onClick={() => {
                setIsEditing(false);
                setDraft(null);
              }}
              disabled={updateContact.isPending}
            >
              <X className="h-3.5 w-3.5" /> Cancel
            </button>
            <button
              type="button"
              className="co-btn co-btn-primary co-btn-sm"
              onClick={saveEditing}
              disabled={updateContact.isPending}
            >
              <Check className="h-3.5 w-3.5" />
              {updateContact.isPending ? 'Saving…' : 'Save Changes'}
            </button>
          </>
        ) : (
          <>
            <Link href="/clinic/appointments" className="co-btn co-btn-sm">
              <CalendarPlus className="h-3.5 w-3.5" />
              Book Appointment
            </Link>
            <Link href="/clinic/dialer" className="co-btn co-btn-sm">
              <PhoneCall className="h-3.5 w-3.5" />
              Dialer
            </Link>
            <button type="button" className="co-btn co-btn-sm" onClick={startEditing}>
              <Pencil className="h-3.5 w-3.5" /> Edit
            </button>
          </>
        )}
      </PageHead>

      <div className="co-split">
        <div className="space-y-4">
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <Avatar first={contact.firstName} last={contact.lastName} size="lg" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="co-chip"
                      style={{
                        background: stageStyle.bg,
                        color: stageStyle.color,
                        border: `1px solid ${stageStyle.border}`,
                      }}
                    >
                      {contact.pipelineStage}
                    </span>
                    <span className={`co-chip capitalize ${isPatient ? 'co-c-p' : 'co-c-n'}`}>
                      {contact.contactType}
                    </span>
                    {contact.doNotCall ? (
                      <span className="co-chip co-c-r">
                        <BellOff className="h-3 w-3" /> Do Not Call
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-600">
                    {cleanEmail ? (
                      <a
                        href={`mailto:${cleanEmail}`}
                        className="inline-flex items-center gap-1 hover:text-[#A4285E]"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        {cleanEmail}
                      </a>
                    ) : null}
                    {displayPhone ? (
                      <a
                        href={`tel:${contact.phone}`}
                        className="inline-flex items-center gap-1 font-mono hover:text-[#A4285E]"
                      >
                        <Phone className="h-3.5 w-3.5" />
                        {displayPhone}
                      </a>
                    ) : null}
                    {displayWhatsapp ? (
                      <a
                        href={`https://wa.me/${(contact.whatsapp || '').replace(/[^0-9]/g, '')}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-700 hover:underline"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        {displayWhatsapp}
                      </a>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Pipeline Stage"
                  value={contact.pipelineStage}
                  disabled={updateContact.isPending}
                  onChange={(e) => updateContact.mutate({ pipelineStage: e.target.value })}
                  className="co-input h-9 text-xs font-semibold"
                  style={{ width: 'auto' }}
                >
                  {stageSelectOptions.map((st) => (
                    <option key={st} value={st}>
                      Stage: {st}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Lead Status"
                  value={contact.status}
                  disabled={updateContact.isPending}
                  onChange={(e) => updateContact.mutate({ status: e.target.value })}
                  className="co-input h-9 text-xs font-semibold"
                  style={{ width: 'auto' }}
                >
                  {!LEAD_STATUS_OPTIONS.some((s) => s.value === contact.status) ? (
                    <option value={contact.status}>{contact.status}</option>
                  ) : null}
                  {LEAD_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      Status: {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {isEditing && draft ? (
              <div className="mt-4 space-y-3 border-t border-[#F3D9E5] pt-4">
                <div className="co-form-grid">
                  <div className="co-field">
                    <label className="co-label">First Name</label>
                    <input
                      className="co-input"
                      value={draft.firstName}
                      onChange={updateField('firstName')}
                    />
                  </div>
                  <div className="co-field">
                    <label className="co-label">Last Name</label>
                    <input
                      className="co-input"
                      value={draft.lastName}
                      onChange={updateField('lastName')}
                    />
                  </div>
                  <div className="co-field">
                    <label className="co-label">Email</label>
                    <input
                      type="email"
                      className="co-input"
                      value={draft.email}
                      onChange={updateField('email')}
                    />
                  </div>
                  <div className="co-field">
                    <label className="co-label">Phone</label>
                    <input
                      className="co-input"
                      value={draft.phone}
                      onChange={updateField('phone')}
                    />
                  </div>
                  <div className="co-field">
                    <label className="co-label">WhatsApp</label>
                    <input
                      className="co-input"
                      value={draft.whatsapp}
                      onChange={updateField('whatsapp')}
                    />
                  </div>
                  <div className="co-field">
                    <label className="co-label">Treatment / Concern</label>
                    <input
                      className="co-input"
                      value={draft.concern}
                      onChange={updateField('concern')}
                    />
                  </div>
                  <div className="co-field">
                    <label className="co-label">Company</label>
                    <input
                      className="co-input"
                      value={draft.company}
                      onChange={updateField('company')}
                    />
                  </div>
                  <div className="co-field">
                    <label className="co-label">Designation</label>
                    <input
                      className="co-input"
                      value={draft.designation}
                      onChange={updateField('designation')}
                    />
                  </div>
                  <div className="co-field">
                    <label className="co-label">City</label>
                    <input
                      className="co-input"
                      value={draft.city}
                      onChange={updateField('city')}
                    />
                  </div>
                  <div className="co-field">
                    <label className="co-label">Country</label>
                    <input
                      className="co-input"
                      value={draft.country}
                      onChange={updateField('country')}
                    />
                  </div>
                  <div className="co-field">
                    <label className="co-label">Deal Value (₹)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      className="co-input"
                      value={draft.dealValue}
                      onChange={updateField('dealValue')}
                    />
                  </div>
                  <div className="co-field">
                    <label className="co-label">Source</label>
                    <input
                      className="co-input"
                      value={draft.source}
                      onChange={updateField('source')}
                    />
                  </div>
                  <div className="co-field co-span-2">
                    <label className="co-label">Website</label>
                    <input
                      className="co-input"
                      value={draft.website}
                      onChange={updateField('website')}
                    />
                  </div>
                  <div className="co-field co-span-2">
                    <label className="co-label">Summary Notes</label>
                    <textarea
                      rows={3}
                      value={draft.notes}
                      onChange={updateField('notes')}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-4 grid gap-3 border-t border-[#F3D9E5] pt-4 sm:grid-cols-3">
                <div className="flex items-center gap-2 text-xs text-slate-600">
                  <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>{contact.company || contact.industry || 'Aura Clinic Enquiry'}</span>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-600">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>
                    {[contact.city, contact.country].filter(Boolean).join(', ') || 'India'}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-600">
                  <IndianRupee className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>Value: {money(contact.dealValue)}</span>
                </div>
                {contact.website ? (
                  <div className="flex items-center gap-2 text-xs text-slate-600">
                    <Globe className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <a
                      href={
                        contact.website.startsWith('http')
                          ? contact.website
                          : `https://${contact.website}`
                      }
                      target="_blank"
                      rel="noreferrer"
                      className="truncate text-[#A4285E] hover:underline"
                    >
                      {contact.website}
                    </a>
                  </div>
                ) : null}
                {contact.notes ? (
                  <div className="sm:col-span-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                    <span className="mr-1.5 font-bold uppercase text-slate-500">Notes:</span>
                    {contact.notes}
                  </div>
                ) : null}
              </div>
            )}
          </Card>

          <PillTabs
            value={tab}
            onChange={setTab}
            items={[
              {
                value: 'overview',
                label: 'Clinic Notes & Timeline',
                icon: <StickyNote className="h-3.5 w-3.5" />,
                badge: notes.length,
              },
              {
                value: 'packages',
                label: 'Treatment Packages',
                icon: <Package className="h-3.5 w-3.5" />,
                badge: packages.length,
              },
              {
                value: 'visits',
                label: 'Visits & Appointments',
                icon: <CalendarDays className="h-3.5 w-3.5" />,
                badge: appointments.length + visits.length,
              },
            ]}
          />

          {tab === 'overview' ? (
            <Card>
              <CardHead
                title="Clinic Notes Timeline"
                hint="Consultation notes, call summaries & WhatsApp follow-ups"
              />
              <ClinicNotesTimeline contactId={contact.id} notes={notes} />
            </Card>
          ) : null}

          {tab === 'packages' ? (
            <Card>
              <CardHead
                title="Treatment Packages"
                hint="Track multi-sitting packages and redeem sessions"
              />
              <TreatmentPackagesSection contactId={contact.id} packages={packages} />
            </Card>
          ) : null}

          {tab === 'visits' ? (
            <div className="space-y-4">
              <Card>
                <CardHead
                  title="Appointments"
                  hint={`${appointments.length} scheduled booking(s)`}
                >
                  <Link href="/clinic/appointments" className="co-btn co-btn-sm">
                    <CalendarPlus className="h-3.5 w-3.5" /> Schedule
                  </Link>
                </CardHead>
                {appointments.length === 0 ? (
                  <EmptyState title="No appointments booked yet" />
                ) : (
                  <div className="co-list">
                    {appointments.map((a) => (
                      <div key={a.id} className="co-list-item items-center">
                        <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#A4285E]" />
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-semibold text-slate-900">
                            {a.treatment || 'Clinical Consultation'}
                          </div>
                          <div className="co-xs co-mut">
                            {datetimeLabel(a.startsAt)}
                            {a.branchName ? ` · ${a.branchName}` : ''}
                            {a.provider ? ` · ${a.provider}` : ''}
                          </div>
                        </div>
                        <StatusChip status={a.status} />
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card>
                <CardHead
                  title="Completed Clinic Visits"
                  hint={`${visits.length} recorded visit(s)`}
                />
                {visits.length === 0 ? (
                  <EmptyState title="No clinic visits recorded yet" />
                ) : (
                  <div className="co-list">
                    {visits.map((v) => (
                      <div key={v.id} className="co-list-item">
                        <span className="co-dot ok" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13px] font-semibold text-slate-900">
                              {v.visitType}
                            </span>
                            <StatusChip status={v.outcome || 'completed'} />
                          </div>
                          <div className="co-xs co-mut mt-0.5">
                            {datetimeLabel(v.visitDate)}
                            {v.branchName ? ` · ${v.branchName}` : ''}
                            {v.provider ? ` · ${v.provider}` : ''}
                          </div>
                          {v.notes ? (
                            <p className="mt-1 text-xs text-slate-700">{v.notes}</p>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          ) : null}
        </div>

        <div className="space-y-4">
          <ConsentDndCard
            contactId={contact.id}
            email={contact.email}
            phone={contact.phone}
            phoneE164={contact.phoneE164}
            doNotCall={contact.doNotCall}
            initialConsent={contact.consent}
          />

          <Card>
            <CardHead title="Owner & Branch" hint="Assignment and clinic location">
              <UserCheck className="h-4 w-4 text-[#A4285E]" />
            </CardHead>

            <div className="space-y-3">
              <div className="co-field">
                <label className="co-label" htmlFor="detail-owner-select">
                  Assigned Owner
                </label>
                <select
                  id="detail-owner-select"
                  className="co-input"
                  value={contact.assignedUserId ? String(contact.assignedUserId) : ''}
                  disabled={updateContact.isPending}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateContact.mutate({
                      assignedUserId: val ? Number(val) : null,
                    });
                  }}
                >
                  <option value="">— Unassigned —</option>
                  {ownerOptions.map((u) => (
                    <option key={u.id} value={String(u.id)}>
                      {[u.firstName, u.lastName].filter(Boolean).join(' ') || u.email}
                    </option>
                  ))}
                </select>
              </div>

              <div className="co-field">
                <label className="co-label" htmlFor="detail-branch-select">
                  Clinic Branch
                </label>
                <select
                  id="detail-branch-select"
                  className="co-input"
                  value={contact.branchId ? String(contact.branchId) : ''}
                  disabled={updateContact.isPending}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateContact.mutate({
                      branchId: val ? Number(val) : null,
                    });
                  }}
                >
                  <option value="">— No Branch Assigned —</option>
                  {branches.map((b) => (
                    <option key={b.id} value={String(b.id)}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5 border-t border-[#F3D9E5] pt-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Source</span>
                  <span className="font-medium capitalize text-slate-800">
                    {(contact.source || 'manual').replace(/_/g, ' ')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Created</span>
                  <span className="font-medium text-slate-800">
                    {dateLabel(contact.createdAt)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Updated</span>
                  <span className="font-medium text-slate-800">
                    {dateLabel(contact.updatedAt)}
                  </span>
                </div>
              </div>
            </div>
          </Card>

          <Card>
            <CardHead title="Quick Actions" />
            <div className="space-y-2">
              {!isPatient ? (
                <button
                  type="button"
                  onClick={() => setShowConvertConfirm(true)}
                  className="co-btn co-btn-primary w-full justify-between"
                >
                  <span>Convert to Clinic Patient</span>
                  <HeartPulse className="h-4 w-4" />
                </button>
              ) : (
                <Link
                  href="/clinic/patients"
                  className="co-btn w-full justify-between"
                >
                  <span>Open Patients Directory</span>
                  <HeartPulse className="h-4 w-4 text-[#A4285E]" />
                </Link>
              )}

              {canDelete ? (
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="co-btn w-full justify-between text-red-600"
                >
                  <span>Delete Contact</span>
                  <Trash2 className="h-4 w-4" />
                </button>
              ) : null}
            </div>
          </Card>
        </div>
      </div>

      {showConvertConfirm ? (
        <ConfirmDialog
          title="Convert Lead to Patient"
          description={`Convert ${fullName} into a registered clinic patient? Their contact type will update to Patient (Stage 1: Discover).`}
          confirmLabel="Convert to Patient"
          loading={convertToPatient.isPending}
          onConfirm={() => convertToPatient.mutate()}
          onCancel={() => setShowConvertConfirm(false)}
        />
      ) : null}

      {showDeleteConfirm ? (
        <ConfirmDialog
          title="Delete Contact"
          description={`Permanently delete ${fullName} and all associated notes, treatment packages, and records?`}
          confirmLabel="Delete Contact"
          loading={deleteContact.isPending}
          onConfirm={() => deleteContact.mutate()}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      ) : null}
    </div>
  );
}
