export type ContactType = 'lead' | 'patient' | 'both';

export interface ContactDto {
  id: number;
  organizationId: number;
  branchId: number | null;
  assignedUserId: number | null;
  contactType: ContactType;
  firstName: string;
  lastName: string;
  nameOriginal: string | null;
  nameEnglish: string | null;
  email: string | null;
  phone: string | null;
  phoneE164: string | null;
  whatsapp: string | null;
  company: string | null;
  designation: string | null;
  website: string | null;
  industry: string | null;
  city: string | null;
  country: string | null;
  status: string;
  pipelineStage: string;
  dealValue: string;
  source: string | null;
  concern: string | null;
  campaignId: number | null;
  campaignName: string | null;
  doNotCall: boolean;
  notes: string | null;
  lastAiCallStatus: string | null;
  lastAiCallAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ContactConsentDto {
  id: number;
  organizationId: number;
  email: string | null;
  phoneE164: string | null;
  emailOptIn: boolean;
  whatsappOptIn: boolean;
  voiceOptIn: boolean;
  dnd: boolean;
  unsubscribeToken: string;
  source: string;
  createdAt: string;
  updatedAt: string;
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

export interface ClinicPackageDto {
  id: number;
  organizationId: number;
  contactId: number;
  name: string;
  totalSessions: number;
  usedSessions: number;
  amount: string;
  paidAmount: string;
  status: 'active' | 'completed' | 'cancelled' | string;
  createdAt: string;
}

export interface AppointmentDto {
  id: number;
  organizationId: number;
  branchId: number | null;
  contactId: number | null;
  patientName: string;
  phone: string | null;
  email: string | null;
  treatment: string | null;
  branchName: string | null;
  provider: string | null;
  concern: string | null;
  source: string | null;
  startsAt: string;
  durationMin: number;
  status: string;
  notes: string | null;
  amount: string;
  createdAt: string;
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
}

export interface ContactDetailDto extends ContactDto {
  clinicNotes: ClinicNoteDto[];
  clinicPackages: ClinicPackageDto[];
  appointments: AppointmentDto[];
  clinicVisits: ClinicVisitDto[];
  consent: ContactConsentDto | null;
}

export interface ContactListSummaryDto {
  id: number;
  organizationId: number;
  name: string;
  description: string | null;
  createdByUserId: number | null;
  createdAt: string;
  itemCount: number;
}

export interface ContactListDetailDto extends ContactListSummaryDto {
  items: ContactDto[];
}

export interface OrgUserOption {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  isActive: boolean;
}

export const LEAD_PIPELINE_STAGES = [
  'Lead In',
  'Qualified',
  'Discovery Call',
  'Quote Sent',
  'Follow Up',
  'Won',
  'Lost',
] as const;

export const LEAD_STATUS_OPTIONS: Array<{ value: string; label: string; dot: string; chipClass: string }> = [
  { value: 'new', label: 'New Lead', dot: '#3B82F6', chipClass: 'bg-blue-50 text-blue-700 border-blue-200' },
  { value: 'new_enquiry', label: 'New Enquiry', dot: '#3B82F6', chipClass: 'bg-blue-50 text-blue-700 border-blue-200' },
  { value: 'enquiry_qualified', label: 'Qualified', dot: '#CB3273', chipClass: 'bg-pink-50 text-pink-700 border-pink-200' },
  { value: 'discovery_call', label: 'Discovery Call', dot: '#0D9488', chipClass: 'bg-teal-50 text-teal-700 border-teal-200' },
  { value: 'quote_sent', label: 'Quote Sent', dot: '#DE377C', chipClass: 'bg-amber-50 text-amber-700 border-amber-200' },
  { value: 'follow_up', label: 'Follow Up', dot: '#F97316', chipClass: 'bg-orange-50 text-orange-700 border-orange-200' },
  { value: 'project_won', label: 'Won', dot: '#16A34A', chipClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { value: 'project_lost', label: 'Lost', dot: '#EF4444', chipClass: 'bg-red-50 text-red-700 border-red-200' },
];

export const STAGE_DOT_COLORS: Record<string, string> = {
  all: '#9CA3AF',
  'Lead In': '#3B82F6',
  Qualified: '#CB3273',
  'Discovery Call': '#0D9488',
  'Quote Sent': '#DE377C',
  'Follow Up': '#F97316',
  Won: '#16A34A',
  Lost: '#EF4444',
  Patient: '#A4285E',
};

export interface PatientCareStage {
  id: number;
  key: string;
  name: string;
  short: string;
  chipLabel: string;
  color: string;
  bg: string;
  desc: string;
}

export const PATIENT_CARE_STAGES: PatientCareStage[] = [
  { id: 1, key: 'discover', name: 'Stage 1: Discover', short: 'Enquiry', chipLabel: 'Stage 1 · Enquiry', color: '#6366F1', bg: '#EEF2FF', desc: 'New inquiry from ad, web, or social' },
  { id: 2, key: 'engage', name: 'Stage 2: Engage', short: 'Engaged', chipLabel: 'Stage 2 · Engaged', color: '#0EA5E9', bg: '#F0F9FF', desc: 'Engaged on WhatsApp, web chat or skin scan' },
  { id: 3, key: 'capture', name: 'Stage 3: Capture and route', short: 'Captured', chipLabel: 'Stage 3 · Captured', color: '#F59E0B', bg: '#FFFBEB', desc: 'Contact details verified & branch assigned' },
  { id: 4, key: 'qualify', name: 'Stage 4: Qualify', short: 'Qualified', chipLabel: 'Stage 4 · Qualified', color: '#D97706', bg: '#FEF3C7', desc: 'Screened by AI / clinic coordinator' },
  { id: 5, key: 'book', name: 'Stage 5: Book', short: 'Booked', chipLabel: 'Stage 5 · Booked Consult', color: '#10B981', bg: '#ECFDF5', desc: 'Consultation booked online or at the clinic' },
  { id: 6, key: 'consult', name: 'Stage 6: Consult and convert', short: 'Consulted', chipLabel: 'Stage 6 · Consulted', color: '#8B5CF6', bg: '#F5F3FF', desc: 'Doctor consultation completed & quote sent' },
  { id: 7, key: 'treat', name: 'Stage 7: Treat and complete', short: 'In Treatment', chipLabel: 'Stage 7 · In Treatment', color: '#EC4899', bg: '#FDF2F8', desc: 'Active treatment sessions under clinic specialist' },
  { id: 8, key: 'delight', name: 'Stage 8: Delight and review', short: 'Delight', chipLabel: 'Stage 8 · Delight & Review', color: '#14B8A6', bg: '#F0FDFA', desc: 'Treatment completed & review collected' },
  { id: 9, key: 'retain', name: 'Stage 9: Retain and expand', short: 'Retained', chipLabel: 'Stage 9 · Retain & Expand', color: '#3B82F6', bg: '#EFF6FF', desc: 'Maintenance follow-ups & festive packages' },
  { id: 10, key: 'refer', name: 'Stage 10: Refer and advocate', short: 'Advocate', chipLabel: 'Stage 10 · VIP & Referrals', color: '#A855F7', bg: '#FAF5FF', desc: 'Advocate sharing referrals and stories' },
];

export function getPatientCareStage(
  patient: Pick<ContactDto, 'pipelineStage'>,
  packageCount = 0,
  appointmentCount = 0,
): PatientCareStage {
  const stageStr = (patient.pipelineStage || '').trim().toLowerCase();
  for (const s of PATIENT_CARE_STAGES) {
    if (
      stageStr === s.name.toLowerCase() ||
      stageStr.includes(s.key) ||
      stageStr.startsWith(`stage ${s.id}`)
    ) {
      return s;
    }
  }
  if (packageCount > 0) return PATIENT_CARE_STAGES[6]!;
  if (appointmentCount > 0) return PATIENT_CARE_STAGES[4]!;
  if (stageStr.includes('consult')) return PATIENT_CARE_STAGES[5]!;
  if (stageStr.includes('engage')) return PATIENT_CARE_STAGES[1]!;
  if (stageStr.includes('qualif')) return PATIENT_CARE_STAGES[3]!;
  if (stageStr === 'patient' || stageStr === 'active patient') return PATIENT_CARE_STAGES[0]!;
  return PATIENT_CARE_STAGES[4]!;
}

export function isPlaceholderEmail(email?: string | null): boolean {
  if (!email) return true;
  const lower = email.trim().toLowerCase();
  return (
    !lower ||
    lower.endsWith('@placeholder.local') ||
    lower.endsWith('@whatsapp.local') ||
    lower.endsWith('@clinic.local') ||
    lower.endsWith('@aura.local') ||
    lower.startsWith('noemail')
  );
}

export function contactDisplayName(
  c: Pick<ContactDto, 'firstName' | 'lastName' | 'nameEnglish' | 'nameOriginal' | 'company' | 'phone'>,
): string {
  const full = [c.firstName, c.lastName].filter((v) => v && v.trim() && v.trim() !== '-').join(' ').trim();
  if (full) return full;
  if (c.nameEnglish?.trim()) return c.nameEnglish.trim();
  if (c.nameOriginal?.trim()) return c.nameOriginal.trim();
  if (c.company?.trim()) return c.company.trim();
  if (c.phone?.trim()) return c.phone.trim();
  return 'Unnamed Contact';
}

export function formatPhoneDisplay(phone?: string | null): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return phone;
}

export function getStageChipStyle(stage?: string | null): { bg: string; color: string; border: string } {
  const s = (stage || '').toLowerCase();
  if (s.includes('won') || s.includes('complete')) {
    return { bg: '#DCFCE7', color: '#15803D', border: '#BBF7D0' };
  }
  if (s.includes('lost') || s.includes('cancel')) {
    return { bg: '#FEE2E2', color: '#B91C1C', border: '#FECACA' };
  }
  if (s.includes('qualified') || s.includes('quote')) {
    return { bg: '#FDF2F8', color: '#A4285E', border: '#FBCFE8' };
  }
  if (s.includes('discovery') || s.includes('call')) {
    return { bg: '#CCFBF1', color: '#0F766E', border: '#99F6E4' };
  }
  if (s.includes('follow')) {
    return { bg: '#FFEDD5', color: '#C2410C', border: '#FED7AA' };
  }
  if (s.includes('patient') || s.includes('stage')) {
    return { bg: '#FBE9F1', color: '#A4285E', border: '#F3D9E5' };
  }
  return { bg: '#EFF6FF', color: '#1D4ED8', border: '#BFDBFE' };
}

export function isPatientContact(c: Pick<ContactDto, 'contactType'>): boolean {
  return c.contactType === 'patient' || c.contactType === 'both';
}
