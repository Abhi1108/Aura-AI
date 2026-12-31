export interface AppointmentDto {
  id: number;
  organizationId: number;
  branchId: number | null;
  contactId: number | null;
  patientName: string;
  patientNameOriginal: string | null;
  patientNameEnglish: string | null;
  patientNameSource: string | null;
  phone: string | null;
  email: string | null;
  treatment: string | null;
  branchName: string | null;
  provider: string | null;
  concern: string | null;
  source: string | null;
  callId: number | null;
  externalUri: string | null;
  calUid: string | null;
  bookingMetadata: Record<string, unknown> | null;
  bookingCreatedAt: string | null;
  startsAt: string;
  durationMin: number;
  status: string;
  notes: string | null;
  amount: string;
  reminderSentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ClinicVisitDto {
  id: number;
  organizationId: number;
  branchId: number | null;
  contactId: number | null;
  appointmentId: number | null;
  patientName: string | null;
  phone: string | null;
  branchName: string | null;
  provider: string | null;
  visitType: string;
  visitDate: string;
  notes: string | null;
  outcome: string | null;
  nextSteps: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ClinicTaskDto {
  id: number;
  organizationId: number;
  branchId: number | null;
  contactId: number | null;
  assignedUserId: number | null;
  title: string;
  detail: string | null;
  priority: 'low' | 'normal' | 'high' | 'urgent' | string;
  status: 'open' | 'in_progress' | 'completed' | 'done' | 'cancelled' | string;
  dueAt: string | null;
  href: string | null;
  createdAt: string;
}

export interface ClinicNoteDto {
  id: number;
  organizationId: number;
  contactId: number;
  authorUserId: number | null;
  kind: string;
  title: string | null;
  body: string | null;
  meta: Record<string, unknown> | null;
  createdAt: string;
}

export interface ClinicOverviewDto {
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
  today: AppointmentDto[];
  upcoming: AppointmentDto[];
  statusBreakdown: Array<{ status: string; count: number }>;
  tasks: ClinicTaskDto[];
  attention: Array<{
    kind: 'task' | 'appointment';
    id: number;
    title: string;
    detail: string | null;
    href: string;
  }>;
  activity: ClinicNoteDto[];
}

export interface JourneyStatsDto {
  total: number;
  stages: Array<{ stage: string; count: number }>;
}

export interface ContactLookupDto {
  id: number;
  branchId: number | null;
  contactType: 'lead' | 'patient' | 'both';
  firstName: string;
  lastName: string;
  nameOriginal: string | null;
  nameEnglish: string | null;
  email: string | null;
  phone: string | null;
  phoneE164: string | null;
  concern: string | null;
  pipelineStage: string;
}

export const TREATMENT_OPTIONS = [
  'Routine Skin & Hair Treatment',
  'Hydrafacial',
  'Hair Transplant',
  'PRP, GFC, Exosomes',
  'Botox, Fillers & Thread Lift',
  'Acne And Acne Scar Treatment',
  'Chemical Peel',
  'Microneedling',
  'Fractional Co2 & Face',
  'Dermatosurgery:Wart/Skin tag/Mole Removal',
  'Partnership',
  'Others',
] as const;

export const APPOINTMENT_STATUS_ACTIONS: ReadonlyArray<readonly [string, string]> = [
  ['booked', 'Booked'],
  ['confirmed', 'Confirmed'],
  ['arrived', 'Arrived'],
  ['in_consult', 'In consult'],
  ['completed', 'Completed'],
  ['no_show', 'No show'],
  ['cancelled', 'Cancelled'],
];

/** Returns a clean English-first display name for a patient or contact. */
export function getAppointmentPatientName(
  appt: Pick<AppointmentDto, 'patientName' | 'patientNameEnglish' | 'patientNameOriginal'>,
): string {
  const english = appt.patientNameEnglish?.trim();
  if (english) return english;
  const primary = appt.patientName?.trim();
  if (primary) return primary;
  const original = appt.patientNameOriginal?.trim();
  return original || 'Unnamed Patient';
}

/** Returns clean display name for a CRM contact. */
export function getContactFullName(c: ContactLookupDto): string {
  if (c.nameEnglish?.trim()) return c.nameEnglish.trim();
  const full = `${c.firstName || ''} ${c.lastName || ''}`.trim();
  if (full) return full;
  if (c.nameOriginal?.trim()) return c.nameOriginal.trim();
  return c.phone || c.email || `Contact #${c.id}`;
}

/** Strips noisy non-ASCII prefixes or keeps readable treatment labels. */
export function cleanTreatmentLabel(raw: string | null | undefined): string {
  const value = (raw || '').trim();
  if (!value) return 'Clinical Consultation';
  return value;
}

/** Classifies an appointment between Clinic Consultation (ria) and Partnership (misha). */
export function getAppointmentCategory(appt: AppointmentDto): 'ria' | 'misha' {
  const md = appt.bookingMetadata ?? {};
  const coordinator = typeof md.coordinator === 'string' ? md.coordinator : '';
  const eventSlug = typeof md.event_slug === 'string' ? md.event_slug : '';
  const agentType = typeof md.agent_type === 'string' ? md.agent_type : '';

  if (coordinator === 'Misha' || eventSlug === 'skinnonest' || agentType === 'makeup_artist') {
    return 'misha';
  }
  if (coordinator === 'Ria' || agentType === 'consultation') {
    return 'ria';
  }
  if (/vishw/i.test(appt.provider || '')) return 'misha';
  if (/aditya/i.test(appt.provider || '')) return 'ria';

  const tr = (appt.treatment || appt.concern || '').toLowerCase();
  if (tr.includes('makeup') || tr.includes('partnership') || tr.includes('skinnonest')) {
    return 'misha';
  }
  return 'ria';
}

/** Formats a Date as YYYY-MM-DD in local time for HTML date inputs. */
export function toDateInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Formats a Date as HH:mm in local time for HTML time inputs. */
export function toTimeInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Normalizes a phone string into digits for WhatsApp/Inbox links. */
export function digitsOnly(phone: string | null | undefined): string {
  return (phone || '').replace(/[^0-9]/g, '');
}
