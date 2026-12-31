'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Bot,
  Brain,
  Building2,
  CalendarCheck,
  Check,
  Clock,
  Globe,
  KeyRound,
  Lock,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Shield,
  Stethoscope,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Card,
  CardHead,
  ConfirmDialog,
  EmptyState,
  KpiCard,
  Modal,
  PageHead,
  PillTabs,
  Spinner,
} from '@/components/common';
import { useAuth } from '@/contexts/AuthContext';
import { useBranch } from '@/contexts/BranchContext';
import { ApiClientError, apiClient } from '@/lib/api-client';

type SettingsTab =
  | 'general'
  | 'branches'
  | 'treatments'
  | 'hours'
  | 'ai'
  | 'consent'
  | 'integrations';

type DayKey =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';

const DAYS: DayKey[] = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];

interface DayHours {
  open: string;
  close: string;
  closed: boolean;
}

type HoursMap = Record<DayKey, DayHours>;

const DEFAULT_HOURS: HoursMap = {
  monday: { open: '09:00', close: '19:00', closed: false },
  tuesday: { open: '09:00', close: '19:00', closed: false },
  wednesday: { open: '09:00', close: '19:00', closed: false },
  thursday: { open: '09:00', close: '19:00', closed: false },
  friday: { open: '09:00', close: '19:00', closed: false },
  saturday: { open: '10:00', close: '16:00', closed: false },
  sunday: { open: '10:00', close: '14:00', closed: true },
};

interface BranchConfigItem {
  name: string;
  code: string;
  city: string;
  address: string;
  phone: string;
  isDefault: boolean;
}

interface TreatmentItem {
  name: string;
  duration: number;
  price: number;
  category: string;
}

interface CalIntegrationConfig {
  enabled: boolean;
  bookingUrl: string;
  riaEventTypeId: string;
  mishaEventTypeId: string;
  apiKeyConfigured: boolean;
  apiKeyMask: string;
}

interface MetaWhatsappIntegrationConfig {
  enabled: boolean;
  phoneNumberId: string;
  wabaId: string;
  webhookVerifyToken: string;
  hookTemplateName: string;
  accessTokenConfigured: boolean;
  accessTokenMask: string;
  appSecretConfigured: boolean;
  appSecretMask: string;
}

interface SarvamIntegrationConfig {
  enabled: boolean;
  orgId: string;
  workspaceId: string;
  agentName: string;
  apiKeyConfigured: boolean;
  apiKeyMask: string;
  webhookSecretConfigured: boolean;
  webhookSecretMask: string;
}

interface AiProviderIntegrationConfig {
  enabled: boolean;
  provider: 'gemini';
  fastModel: string;
  smartModel: string;
  apiKeyConfigured: boolean;
  apiKeyMask: string;
}

interface IntegrationsConfig {
  cal: CalIntegrationConfig;
  metaWhatsapp: MetaWhatsappIntegrationConfig;
  sarvam: SarvamIntegrationConfig;
  ai: AiProviderIntegrationConfig;
}

interface ConsentConfig {
  marketing: boolean;
  treatment: boolean;
  recording: boolean;
  privacyPolicyUrl: string;
  integrations: IntegrationsConfig;
}

interface ClinicSettingsDto {
  id?: number;
  organizationId: number;
  clinicName: string | null;
  tagline: string | null;
  contactInfo: string | null;
  website: string | null;
  phone: string | null;
  branchesConfig: unknown[] | null;
  treatments: unknown[] | null;
  hours: Record<string, unknown> | null;
  aiNotes: string | null;
  consentConfig: Record<string, unknown> | null;
  updatedAt?: string;
}

interface UpdateClinicSettingsPayload {
  clinicName?: string | null;
  tagline?: string | null;
  contactInfo?: string | null;
  website?: string | null;
  phone?: string | null;
  branchesConfig?: Record<string, unknown>[];
  treatments?: TreatmentItem[];
  hours?: Record<string, unknown>;
  aiNotes?: string | null;
  consentConfig?: Record<string, unknown>;
}

const DEFAULT_INTEGRATIONS: IntegrationsConfig = {
  cal: {
    enabled: false,
    bookingUrl: '',
    riaEventTypeId: '',
    mishaEventTypeId: '',
    apiKeyConfigured: false,
    apiKeyMask: '',
  },
  metaWhatsapp: {
    enabled: false,
    phoneNumberId: '',
    wabaId: '',
    webhookVerifyToken: '',
    hookTemplateName: '',
    accessTokenConfigured: false,
    accessTokenMask: '',
    appSecretConfigured: false,
    appSecretMask: '',
  },
  sarvam: {
    enabled: false,
    orgId: '',
    workspaceId: '',
    agentName: '',
    apiKeyConfigured: false,
    apiKeyMask: '',
    webhookSecretConfigured: false,
    webhookSecretMask: '',
  },
  ai: {
    enabled: true,
    provider: 'gemini',
    fastModel: 'gemini-2.5-flash',
    smartModel: 'gemini-2.5-pro',
    apiKeyConfigured: false,
    apiKeyMask: '',
  },
};

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function asString(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val : fallback;
}

function asBoolean(val: unknown, fallback = false): boolean {
  return typeof val === 'boolean' ? val : fallback;
}

function asNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function maskSecretHint(secret: string): string {
  const trimmed = secret.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 4) return '••••';
  return `••••${trimmed.slice(-4)}`;
}

function normalizeBranches(raw: unknown[] | null | undefined): BranchConfigItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).map((item) => ({
    name: asString(item.name),
    code: asString(item.code),
    city: asString(item.city),
    address: asString(item.address),
    phone: asString(item.phone),
    isDefault: asBoolean(item.isDefault, false),
  }));
}

function normalizeTreatments(raw: unknown[] | null | undefined): TreatmentItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isRecord).map((item) => ({
    name: asString(item.name),
    duration: Math.max(5, asNumber(item.duration, 45)),
    price: Math.max(0, asNumber(item.price, 0)),
    category: asString(item.category),
  }));
}

function normalizeHours(raw: Record<string, unknown> | null | undefined): HoursMap {
  const next: HoursMap = { ...DEFAULT_HOURS };
  if (!isRecord(raw)) return next;
  for (const day of DAYS) {
    const val = raw[day];
    if (isRecord(val)) {
      next[day] = {
        open: asString(val.open, DEFAULT_HOURS[day].open),
        close: asString(val.close, DEFAULT_HOURS[day].close),
        closed: asBoolean(val.closed, DEFAULT_HOURS[day].closed),
      };
    }
  }
  return next;
}

function normalizeConsentConfig(raw: Record<string, unknown> | null | undefined): ConsentConfig {
  const rec = isRecord(raw) ? raw : {};
  const rawInt = isRecord(rec.integrations) ? rec.integrations : {};
  const rawCal = isRecord(rawInt.cal) ? rawInt.cal : {};
  const rawMeta = isRecord(rawInt.metaWhatsapp) ? rawInt.metaWhatsapp : {};
  const rawSarvam = isRecord(rawInt.sarvam) ? rawInt.sarvam : {};
  const rawAi = isRecord(rawInt.ai) ? rawInt.ai : {};

  return {
    marketing: asBoolean(rec.marketing, false),
    treatment: asBoolean(rec.treatment, true),
    recording: asBoolean(rec.recording, true),
    privacyPolicyUrl: asString(rec.privacyPolicyUrl),
    integrations: {
      cal: {
        enabled: asBoolean(rawCal.enabled, DEFAULT_INTEGRATIONS.cal.enabled),
        bookingUrl: asString(rawCal.bookingUrl),
        riaEventTypeId: asString(rawCal.riaEventTypeId),
        mishaEventTypeId: asString(rawCal.mishaEventTypeId),
        apiKeyConfigured: asBoolean(rawCal.apiKeyConfigured, false),
        apiKeyMask: asString(rawCal.apiKeyMask),
      },
      metaWhatsapp: {
        enabled: asBoolean(rawMeta.enabled, DEFAULT_INTEGRATIONS.metaWhatsapp.enabled),
        phoneNumberId: asString(rawMeta.phoneNumberId),
        wabaId: asString(rawMeta.wabaId),
        webhookVerifyToken: asString(rawMeta.webhookVerifyToken),
        hookTemplateName: asString(rawMeta.hookTemplateName),
        accessTokenConfigured: asBoolean(rawMeta.accessTokenConfigured, false),
        accessTokenMask: asString(rawMeta.accessTokenMask),
        appSecretConfigured: asBoolean(rawMeta.appSecretConfigured, false),
        appSecretMask: asString(rawMeta.appSecretMask),
      },
      sarvam: {
        enabled: asBoolean(rawSarvam.enabled, DEFAULT_INTEGRATIONS.sarvam.enabled),
        orgId: asString(rawSarvam.orgId),
        workspaceId: asString(rawSarvam.workspaceId),
        agentName: asString(rawSarvam.agentName),
        apiKeyConfigured: asBoolean(rawSarvam.apiKeyConfigured, false),
        apiKeyMask: asString(rawSarvam.apiKeyMask),
        webhookSecretConfigured: asBoolean(rawSarvam.webhookSecretConfigured, false),
        webhookSecretMask: asString(rawSarvam.webhookSecretMask),
      },
      ai: {
        enabled: asBoolean(rawAi.enabled, DEFAULT_INTEGRATIONS.ai.enabled),
        provider: 'gemini',
        fastModel: asString(rawAi.fastModel, DEFAULT_INTEGRATIONS.ai.fastModel),
        smartModel: asString(rawAi.smartModel, DEFAULT_INTEGRATIONS.ai.smartModel),
        apiKeyConfigured: asBoolean(rawAi.apiKeyConfigured, false),
        apiKeyMask: asString(rawAi.apiKeyMask),
      },
    },
  };
}

function serializeConsentConfig(config: ConsentConfig): Record<string, unknown> {
  return {
    marketing: config.marketing,
    treatment: config.treatment,
    recording: config.recording,
    privacyPolicyUrl: config.privacyPolicyUrl,
    integrations: {
      cal: { ...config.integrations.cal },
      metaWhatsapp: { ...config.integrations.metaWhatsapp },
      sarvam: { ...config.integrations.sarvam },
      ai: { ...config.integrations.ai },
    },
  };
}

// ── General Form ───────────────────────────────────────────────────────────────

function GeneralTab({
  settings,
  isAdmin,
  saving,
  onSave,
}: {
  settings: ClinicSettingsDto;
  isAdmin: boolean;
  saving: boolean;
  onSave: (payload: UpdateClinicSettingsPayload) => void;
}) {
  const [clinicName, setClinicName] = useState(settings.clinicName ?? '');
  const [tagline, setTagline] = useState(settings.tagline ?? '');
  const [website, setWebsite] = useState(settings.website ?? '');
  const [phone, setPhone] = useState(settings.phone ?? '');
  const [contactInfo, setContactInfo] = useState(settings.contactInfo ?? '');

  useEffect(() => {
    setClinicName(settings.clinicName ?? '');
    setTagline(settings.tagline ?? '');
    setWebsite(settings.website ?? '');
    setPhone(settings.phone ?? '');
    setContactInfo(settings.contactInfo ?? '');
  }, [settings]);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    onSave({
      clinicName: clinicName.trim() || null,
      tagline: tagline.trim() || null,
      website: website.trim() || null,
      phone: phone.trim() || null,
      contactInfo: contactInfo.trim() || null,
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 mt-4">
      <div className="co-form-grid">
        <div className="co-field co-span-2">
          <label className="co-label" htmlFor="co-cname">
            Clinic Name *
          </label>
          <input
            id="co-cname"
            className="co-input"
            value={clinicName}
            onChange={(e) => setClinicName(e.target.value)}
            placeholder="Aura Laser & Cosmetic Clinic"
            maxLength={200}
            required
            disabled={!isAdmin}
          />
        </div>

        <div className="co-field co-span-2">
          <label className="co-label" htmlFor="co-tagline">
            Tagline
          </label>
          <input
            id="co-tagline"
            className="co-input"
            value={tagline}
            onChange={(e) => setTagline(e.target.value)}
            placeholder="Advanced Laser & Cosmetic Dermatology"
            maxLength={512}
            disabled={!isAdmin}
          />
        </div>

        <div className="co-field">
          <label className="co-label" htmlFor="co-website">
            <Globe size={11} className="inline mr-1" />
            Website
          </label>
          <input
            id="co-website"
            type="url"
            className="co-input"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            placeholder="https://auralaser.co.in"
            maxLength={255}
            disabled={!isAdmin}
          />
        </div>

        <div className="co-field">
          <label className="co-label" htmlFor="co-phone">
            <Phone size={11} className="inline mr-1" />
            Clinic Phone
          </label>
          <input
            id="co-phone"
            type="tel"
            className="co-input"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+91 98250 12345"
            maxLength={40}
            disabled={!isAdmin}
          />
        </div>

        <div className="co-field co-span-2">
          <label className="co-label" htmlFor="co-contact-info">
            Clinic Locations &amp; Contact Notes
          </label>
          <textarea
            id="co-contact-info"
            rows={3}
            value={contactInfo}
            onChange={(e) => setContactInfo(e.target.value)}
            placeholder="Alkapuri &amp; Karelibaug, Vadodara · WhatsApp concierge &amp; booking desk details"
            maxLength={5000}
            disabled={!isAdmin}
          />
        </div>
      </div>

      <div className="flex justify-end">
        <button type="submit" className="co-btn co-btn-primary" disabled={!isAdmin || saving}>
          <Save size={13} />
          {saving ? 'Saving…' : 'Save general settings'}
        </button>
      </div>
    </form>
  );
}

// ── Branches Tab ───────────────────────────────────────────────────────────────

function BranchesTab({
  branches,
  isAdmin,
  saving,
  onSave,
}: {
  branches: BranchConfigItem[];
  isAdmin: boolean;
  saving: boolean;
  onSave: (next: BranchConfigItem[]) => void;
}) {
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [deleteIndex, setDeleteIndex] = useState<number | null>(null);
  const [form, setForm] = useState<BranchConfigItem>({
    name: '',
    code: '',
    city: '',
    address: '',
    phone: '',
    isDefault: false,
  });

  function openNew() {
    setForm({
      name: '',
      code: '',
      city: '',
      address: '',
      phone: '',
      isDefault: branches.length === 0,
    });
    setEditing('new');
  }

  function openEdit(index: number) {
    const target = branches[index];
    if (!target) return;
    setForm({ ...target });
    setEditing(index);
  }

  function handleModalSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cleaned: BranchConfigItem = {
      name: form.name.trim(),
      code: form.code.trim(),
      city: form.city.trim(),
      address: form.address.trim(),
      phone: form.phone.trim(),
      isDefault: form.isDefault,
    };
    if (!cleaned.name) return;

    let next: BranchConfigItem[];
    if (editing === 'new') {
      next = [...branches, cleaned];
    } else if (typeof editing === 'number') {
      next = branches.map((b, i) => (i === editing ? cleaned : b));
    } else {
      return;
    }

    if (cleaned.isDefault) {
      const targetIdx = editing === 'new' ? next.length - 1 : editing;
      next = next.map((b, i) => ({ ...b, isDefault: i === targetIdx }));
    }

    onSave(next);
    setEditing(null);
  }

  return (
    <div className="mt-4">
      <div className="co-row justify-between items-center mb-3">
        <CardHead
          title="Branches"
          hint={`${branches.length} configured location${branches.length === 1 ? '' : 's'}`}
        />
        {isAdmin ? (
          <button type="button" className="co-btn co-btn-primary co-btn-sm" onClick={openNew}>
            <Plus size={13} /> Add branch
          </button>
        ) : null}
      </div>

      {branches.length === 0 ? (
        <p className="co-sm co-mut">No branches configured in settings yet. Add your first location.</p>
      ) : (
        <div className="grid gap-2.5">
          {branches.map((b, i) => (
            <div key={`${b.name}-${i}`} className="co-card" style={{ padding: 12 }}>
              <div className="co-row justify-between items-center">
                <div className="co-row gap-2.5 min-w-0">
                  <Building2
                    size={20}
                    style={{ color: b.isDefault ? '#A4285E' : '#94A3B8', flexShrink: 0 }}
                  />
                  <div className="min-w-0">
                    <div className="co-strong flex items-center gap-2 flex-wrap">
                      <span>{b.name}</span>
                      {b.isDefault ? <span className="co-chip co-c-p">Default</span> : null}
                      {b.code ? <span className="co-xs co-mut font-mono">({b.code})</span> : null}
                    </div>
                    <div className="co-xs co-mut truncate">
                      {[b.city, b.address, b.phone].filter(Boolean).join(' · ') || 'No address added'}
                    </div>
                  </div>
                </div>
                {isAdmin ? (
                  <div className="co-row gap-1.5">
                    <button
                      type="button"
                      className="co-btn co-btn-sm co-btn-ghost"
                      onClick={() => openEdit(i)}
                      disabled={saving}
                    >
                      <Pencil size={12} /> Edit
                    </button>
                    <button
                      type="button"
                      className="co-btn co-btn-sm co-btn-ghost text-[#B91C1C]"
                      onClick={() => setDeleteIndex(i)}
                      disabled={saving}
                      aria-label={`Remove ${b.name}`}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {isAdmin ? (
        <div className="mt-4 rounded-xl border border-[#F3D9E5] bg-[#FDF3F8]/60 px-3.5 py-2.5 text-xs text-[#475569] flex items-center justify-between gap-3 flex-wrap">
          <span>Need to provision system-level branch routing IDs?</span>
          <Link href="/admin" className="font-semibold text-[#A4285E] hover:underline">
            Manage branches in Administration →
          </Link>
        </div>
      ) : null}

      {editing !== null ? (
        <Modal
          title={editing === 'new' ? 'Add Branch' : 'Edit Branch'}
          subtitle="Branch details for appointments and patient routing."
          onClose={() => setEditing(null)}
          width={560}
        >
          <form onSubmit={handleModalSubmit} className="flex flex-col gap-3">
            <div className="co-form-grid">
              <div className="co-field">
                <label className="co-label" htmlFor="co-bname">
                  Name *
                </label>
                <input
                  id="co-bname"
                  className="co-input"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Alkapuri"
                  required
                />
              </div>
              <div className="co-field">
                <label className="co-label" htmlFor="co-bcode">
                  Code
                </label>
                <input
                  id="co-bcode"
                  className="co-input"
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  placeholder="alkapuri"
                />
              </div>
              <div className="co-field">
                <label className="co-label" htmlFor="co-bcity">
                  City
                </label>
                <input
                  id="co-bcity"
                  className="co-input"
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  placeholder="Vadodara"
                />
              </div>
              <div className="co-field">
                <label className="co-label" htmlFor="co-bphone">
                  Phone
                </label>
                <input
                  id="co-bphone"
                  className="co-input"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="+91 98250 12345"
                />
              </div>
              <div className="co-field co-span-2">
                <label className="co-label" htmlFor="co-baddr">
                  Address
                </label>
                <input
                  id="co-baddr"
                  className="co-input"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="R.C. Dutt Road, Alkapuri"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-[#1E293B] cursor-pointer">
              <input
                type="checkbox"
                checked={form.isDefault}
                onChange={(e) => setForm({ ...form, isDefault: e.target.checked })}
              />
              Set as default branch
            </label>

            <div className="co-row justify-end pt-2">
              <button type="button" className="co-btn" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="submit" className="co-btn co-btn-primary">
                <Save size={13} /> Save
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {deleteIndex !== null ? (
        <ConfirmDialog
          title="Remove branch"
          description={`Remove "${branches[deleteIndex]?.name ?? 'this branch'}" from clinic settings?`}
          confirmLabel="Remove"
          loading={saving}
          onConfirm={() => {
            onSave(branches.filter((_, idx) => idx !== deleteIndex));
            setDeleteIndex(null);
          }}
          onCancel={() => setDeleteIndex(null)}
        />
      ) : null}
    </div>
  );
}

// ── Treatments Menu Tab ────────────────────────────────────────────────────────

function TreatmentsTab({
  treatments,
  isAdmin,
  saving,
  onSave,
}: {
  treatments: TreatmentItem[];
  isAdmin: boolean;
  saving: boolean;
  onSave: (next: TreatmentItem[]) => void;
}) {
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [deleteIndex, setDeleteIndex] = useState<number | null>(null);
  const [form, setForm] = useState<TreatmentItem>({
    name: '',
    duration: 45,
    price: 0,
    category: '',
  });

  function openNew() {
    setForm({ name: '', duration: 45, price: 0, category: '' });
    setEditing('new');
  }

  function openEdit(index: number) {
    const target = treatments[index];
    if (!target) return;
    setForm({ ...target });
    setEditing(index);
  }

  function handleModalSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cleaned: TreatmentItem = {
      name: form.name.trim(),
      duration: Math.max(5, Number(form.duration) || 45),
      price: Math.max(0, Number(form.price) || 0),
      category: form.category.trim(),
    };
    if (!cleaned.name) return;

    if (editing === 'new') {
      onSave([...treatments, cleaned]);
    } else if (typeof editing === 'number') {
      onSave(treatments.map((t, i) => (i === editing ? cleaned : t)));
    }
    setEditing(null);
  }

  return (
    <div className="mt-4">
      <div className="co-row justify-between items-center mb-3">
        <CardHead
          title="Treatments Menu"
          hint={`${treatments.length} service${treatments.length === 1 ? '' : 's'} · synced with booking & packages`}
        />
        {isAdmin ? (
          <button type="button" className="co-btn co-btn-primary co-btn-sm" onClick={openNew}>
            <Plus size={13} /> Add treatment
          </button>
        ) : null}
      </div>

      {treatments.length === 0 ? (
        <p className="co-sm co-mut">No treatments configured yet. Add services and pricing above.</p>
      ) : (
        <div className="grid gap-2.5">
          {treatments.map((t, i) => (
            <div key={`${t.name}-${i}`} className="co-card" style={{ padding: 12 }}>
              <div className="co-row justify-between items-center">
                <div className="co-row gap-2.5 min-w-0">
                  <Stethoscope size={20} style={{ color: '#A4285E', flexShrink: 0 }} />
                  <div className="min-w-0">
                    <div className="co-strong truncate">{t.name}</div>
                    <div className="co-xs co-mut">
                      {t.category ? `${t.category} · ` : ''}
                      {t.duration} min · ₹{Number(t.price).toLocaleString('en-IN')}
                    </div>
                  </div>
                </div>
                {isAdmin ? (
                  <div className="co-row gap-1.5">
                    <button
                      type="button"
                      className="co-btn co-btn-sm co-btn-ghost"
                      onClick={() => openEdit(i)}
                      disabled={saving}
                    >
                      <Pencil size={12} /> Edit
                    </button>
                    <button
                      type="button"
                      className="co-btn co-btn-sm co-btn-ghost text-[#B91C1C]"
                      onClick={() => setDeleteIndex(i)}
                      disabled={saving}
                      aria-label={`Remove ${t.name}`}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {editing !== null ? (
        <Modal
          title={editing === 'new' ? 'Add Treatment' : 'Edit Treatment'}
          subtitle="Service details for booking, quotes, and packages."
          onClose={() => setEditing(null)}
          width={560}
        >
          <form onSubmit={handleModalSubmit} className="flex flex-col gap-3">
            <div className="co-field">
              <label className="co-label" htmlFor="co-tname">
                Treatment Name *
              </label>
              <input
                id="co-tname"
                className="co-input"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Laser Hair Reduction — Full Body"
                required
              />
            </div>
            <div className="co-form-grid">
              <div className="co-field">
                <label className="co-label" htmlFor="co-tdur">
                  Duration (min)
                </label>
                <input
                  id="co-tdur"
                  type="number"
                  min={5}
                  max={480}
                  className="co-input"
                  value={form.duration}
                  onChange={(e) => setForm({ ...form, duration: Number(e.target.value) })}
                />
              </div>
              <div className="co-field">
                <label className="co-label" htmlFor="co-tprice">
                  Price (₹)
                </label>
                <input
                  id="co-tprice"
                  type="number"
                  min={0}
                  step="1"
                  className="co-input"
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: Number(e.target.value) })}
                />
              </div>
              <div className="co-field co-span-2">
                <label className="co-label" htmlFor="co-tcat">
                  Category
                </label>
                <input
                  id="co-tcat"
                  className="co-input"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  placeholder="e.g. Laser, Facial, Injectables"
                />
              </div>
            </div>
            <div className="co-row justify-end pt-2">
              <button type="button" className="co-btn" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="submit" className="co-btn co-btn-primary">
                <Save size={13} /> Save
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {deleteIndex !== null ? (
        <ConfirmDialog
          title="Remove treatment"
          description={`Remove "${treatments[deleteIndex]?.name ?? 'this treatment'}" from the treatments menu?`}
          confirmLabel="Remove"
          loading={saving}
          onConfirm={() => {
            onSave(treatments.filter((_, idx) => idx !== deleteIndex));
            setDeleteIndex(null);
          }}
          onCancel={() => setDeleteIndex(null)}
        />
      ) : null}
    </div>
  );
}

// ── Operating Hours Tab ────────────────────────────────────────────────────────

function HoursTab({
  hours,
  isAdmin,
  saving,
  onSave,
}: {
  hours: HoursMap;
  isAdmin: boolean;
  saving: boolean;
  onSave: (next: HoursMap) => void;
}) {
  const [form, setForm] = useState<HoursMap>(hours);

  useEffect(() => {
    setForm(hours);
  }, [hours]);

  return (
    <div className="mt-4">
      <CardHead title="Operating Hours" hint="Shown on your public booking page and AI concierge" />
      <div className="grid gap-2.5">
        {DAYS.map((day) => (
          <div key={day} className="co-row items-center gap-3">
            <span className="co-strong capitalize min-w-[100px]">{day}</span>
            <div className="co-row gap-2 flex-1">
              <input
                type="checkbox"
                id={`co-${day}-closed`}
                checked={form[day].closed}
                disabled={!isAdmin}
                onChange={(e) =>
                  setForm({
                    ...form,
                    [day]: { ...form[day], closed: e.target.checked },
                  })
                }
              />
              <label htmlFor={`co-${day}-closed`} className="co-sm co-mut cursor-pointer">
                Closed
              </label>
              {!form[day].closed ? (
                <>
                  <input
                    type="time"
                    className="co-input"
                    style={{ width: 118 }}
                    value={form[day].open}
                    disabled={!isAdmin}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        [day]: { ...form[day], open: e.target.value },
                      })
                    }
                  />
                  <span>–</span>
                  <input
                    type="time"
                    className="co-input"
                    style={{ width: 118 }}
                    value={form[day].close}
                    disabled={!isAdmin}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        [day]: { ...form[day], close: e.target.value },
                      })
                    }
                  />
                </>
              ) : (
                <span className="co-xs co-mut">Closed all day</span>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="co-row justify-end mt-4">
        <button
          type="button"
          className="co-btn co-btn-primary"
          disabled={!isAdmin || saving}
          onClick={() => onSave(form)}
        >
          <Save size={13} /> {saving ? 'Saving…' : 'Save hours'}
        </button>
      </div>
    </div>
  );
}

// ── AI Agent Notes Tab ─────────────────────────────────────────────────────────

function AiNotesTab({
  notes,
  isAdmin,
  saving,
  onSave,
}: {
  notes: string;
  isAdmin: boolean;
  saving: boolean;
  onSave: (nextNotes: string) => void;
}) {
  const [text, setText] = useState(notes);

  useEffect(() => {
    setText(notes);
  }, [notes]);

  return (
    <div className="mt-4 space-y-3">
      <CardHead
        title="AI Prompt & Concierge Notes"
        hint="Instructions injected into Aura AI chat concierge and Sarvam AI voice agent calls."
      />
      <textarea
        rows={8}
        maxLength={10000}
        value={text}
        disabled={!isAdmin}
        onChange={(e) => setText(e.target.value)}
        placeholder="e.g. Always confirm the Alkapuri or Karelibaug branch location. Mention complimentary skin analysis for first-time laser consultations. Screen for recent sun exposure before recommending laser toning…"
      />
      <div className="flex items-center justify-between gap-3">
        <span className="co-xs co-mut">{text.length} / 10,000 characters</span>
        <button
          type="button"
          className="co-btn co-btn-primary"
          disabled={!isAdmin || saving}
          onClick={() => onSave(text)}
        >
          <Save size={13} /> {saving ? 'Saving…' : 'Save AI notes'}
        </button>
      </div>
    </div>
  );
}

// ── Consent & Privacy Tab ──────────────────────────────────────────────────────

function ConsentTab({
  consentConfig,
  isAdmin,
  saving,
  onSave,
}: {
  consentConfig: ConsentConfig;
  isAdmin: boolean;
  saving: boolean;
  onSave: (next: ConsentConfig) => void;
}) {
  const [marketing, setMarketing] = useState(consentConfig.marketing);
  const [treatment, setTreatment] = useState(consentConfig.treatment);
  const [recording, setRecording] = useState(consentConfig.recording);
  const [privacyPolicyUrl, setPrivacyPolicyUrl] = useState(consentConfig.privacyPolicyUrl);

  useEffect(() => {
    setMarketing(consentConfig.marketing);
    setTreatment(consentConfig.treatment);
    setRecording(consentConfig.recording);
    setPrivacyPolicyUrl(consentConfig.privacyPolicyUrl);
  }, [consentConfig]);

  return (
    <div className="mt-4 space-y-3">
      <CardHead
        title="Consent & Privacy"
        hint="Configure patient consent defaults during booking, check-in, and voice calls."
      />

      <label className="flex items-center gap-2.5 text-sm text-[#1E293B] cursor-pointer">
        <input
          type="checkbox"
          checked={marketing}
          disabled={!isAdmin}
          onChange={(e) => setMarketing(e.target.checked)}
        />
        <span>Marketing communications (WhatsApp / SMS / Email opt-in default)</span>
      </label>

      <label className="flex items-center gap-2.5 text-sm text-[#1E293B] cursor-pointer">
        <input
          type="checkbox"
          checked={treatment}
          disabled={!isAdmin}
          onChange={(e) => setTreatment(e.target.checked)}
        />
        <span>Treatment &amp; clinical consultation consent</span>
      </label>

      <label className="flex items-center gap-2.5 text-sm text-[#1E293B] cursor-pointer">
        <input
          type="checkbox"
          checked={recording}
          disabled={!isAdmin}
          onChange={(e) => setRecording(e.target.checked)}
        />
        <span>Call recording &amp; quality review consent</span>
      </label>

      <div className="co-field pt-1">
        <label className="co-label" htmlFor="co-cpriv">
          Privacy Policy URL
        </label>
        <input
          id="co-cpriv"
          type="url"
          className="co-input"
          value={privacyPolicyUrl}
          disabled={!isAdmin}
          onChange={(e) => setPrivacyPolicyUrl(e.target.value)}
          placeholder="https://auralaser.co.in/privacy"
        />
      </div>

      <div className="flex justify-end pt-1">
        <button
          type="button"
          className="co-btn co-btn-primary"
          disabled={!isAdmin || saving}
          onClick={() =>
            onSave({
              ...consentConfig,
              marketing,
              treatment,
              recording,
              privacyPolicyUrl: privacyPolicyUrl.trim(),
            })
          }
        >
          <Save size={13} /> {saving ? 'Saving…' : 'Save consent settings'}
        </button>
      </div>
    </div>
  );
}

// ── Integrations Tab (Masked Credentials & Provider Routing) ───────────────────

function IntegrationsTab({
  consentConfig,
  isAdmin,
  saving,
  onSave,
}: {
  consentConfig: ConsentConfig;
  isAdmin: boolean;
  saving: boolean;
  onSave: (next: ConsentConfig, rotatedSecrets: boolean) => void;
}) {
  const [form, setForm] = useState<IntegrationsConfig>(consentConfig.integrations);

  // Ephemeral write-only secret inputs — never prefilled or echoed from API responses.
  const [calApiKeyInput, setCalApiKeyInput] = useState('');
  const [metaAccessTokenInput, setMetaAccessTokenInput] = useState('');
  const [metaAppSecretInput, setMetaAppSecretInput] = useState('');
  const [sarvamApiKeyInput, setSarvamApiKeyInput] = useState('');
  const [sarvamWebhookSecretInput, setSarvamWebhookSecretInput] = useState('');
  const [aiApiKeyInput, setAiApiKeyInput] = useState('');

  useEffect(() => {
    setForm(consentConfig.integrations);
  }, [consentConfig]);

  function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    const rotatedSecrets = Boolean(
      calApiKeyInput.trim() ||
        metaAccessTokenInput.trim() ||
        metaAppSecretInput.trim() ||
        sarvamApiKeyInput.trim() ||
        sarvamWebhookSecretInput.trim() ||
        aiApiKeyInput.trim(),
    );

    const nextIntegrations: IntegrationsConfig = {
      cal: {
        enabled: form.cal.enabled,
        bookingUrl: form.cal.bookingUrl.trim(),
        riaEventTypeId: form.cal.riaEventTypeId.trim(),
        mishaEventTypeId: form.cal.mishaEventTypeId.trim(),
        apiKeyConfigured: form.cal.apiKeyConfigured || Boolean(calApiKeyInput.trim()),
        apiKeyMask: calApiKeyInput.trim()
          ? maskSecretHint(calApiKeyInput)
          : form.cal.apiKeyMask,
      },
      metaWhatsapp: {
        enabled: form.metaWhatsapp.enabled,
        phoneNumberId: form.metaWhatsapp.phoneNumberId.trim(),
        wabaId: form.metaWhatsapp.wabaId.trim(),
        webhookVerifyToken: form.metaWhatsapp.webhookVerifyToken.trim(),
        hookTemplateName: form.metaWhatsapp.hookTemplateName.trim(),
        accessTokenConfigured:
          form.metaWhatsapp.accessTokenConfigured || Boolean(metaAccessTokenInput.trim()),
        accessTokenMask: metaAccessTokenInput.trim()
          ? maskSecretHint(metaAccessTokenInput)
          : form.metaWhatsapp.accessTokenMask,
        appSecretConfigured:
          form.metaWhatsapp.appSecretConfigured || Boolean(metaAppSecretInput.trim()),
        appSecretMask: metaAppSecretInput.trim()
          ? maskSecretHint(metaAppSecretInput)
          : form.metaWhatsapp.appSecretMask,
      },
      sarvam: {
        enabled: form.sarvam.enabled,
        orgId: form.sarvam.orgId.trim(),
        workspaceId: form.sarvam.workspaceId.trim(),
        agentName: form.sarvam.agentName.trim(),
        apiKeyConfigured: form.sarvam.apiKeyConfigured || Boolean(sarvamApiKeyInput.trim()),
        apiKeyMask: sarvamApiKeyInput.trim()
          ? maskSecretHint(sarvamApiKeyInput)
          : form.sarvam.apiKeyMask,
        webhookSecretConfigured:
          form.sarvam.webhookSecretConfigured || Boolean(sarvamWebhookSecretInput.trim()),
        webhookSecretMask: sarvamWebhookSecretInput.trim()
          ? maskSecretHint(sarvamWebhookSecretInput)
          : form.sarvam.webhookSecretMask,
      },
      ai: {
        enabled: form.ai.enabled,
        provider: 'gemini',
        fastModel: form.ai.fastModel.trim() || 'gemini-2.5-flash',
        smartModel: form.ai.smartModel.trim() || 'gemini-2.5-pro',
        apiKeyConfigured: form.ai.apiKeyConfigured || Boolean(aiApiKeyInput.trim()),
        apiKeyMask: aiApiKeyInput.trim() ? maskSecretHint(aiApiKeyInput) : form.ai.apiKeyMask,
      },
    };

    // Never store raw secret values in clinicSettings JSON; only store masked status & routing metadata.
    onSave(
      {
        ...consentConfig,
        integrations: nextIntegrations,
      },
      rotatedSecrets,
    );

    setCalApiKeyInput('');
    setMetaAccessTokenInput('');
    setMetaAppSecretInput('');
    setSarvamApiKeyInput('');
    setSarvamWebhookSecretInput('');
    setAiApiKeyInput('');
  }

  return (
    <form onSubmit={handleSave} className="mt-4 space-y-4">
      <div className="rounded-xl border border-[#F3D9E5] bg-[#FDF3F8] px-3.5 py-2.5 text-xs text-[#7C1B4A] flex items-start gap-2.5">
        <Lock size={15} className="shrink-0 mt-0.5 text-[#A4285E]" />
        <span>
          Existing API secrets are masked and never returned in browser responses. Enter a new key
          only when rotating credentials; routing identifiers and connection status sync with
          Clinic Settings.
        </span>
      </div>

      {/* 1. Cal.com */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3">
        <div className="co-row justify-between items-center">
          <div className="flex items-center gap-2.5">
            <CalendarCheck size={17} className="text-[#A4285E]" />
            <div>
              <div className="text-sm font-semibold text-[#0F172A]">Cal.com Booking Sync</div>
              <div className="co-xs co-mut">Sync clinic appointments with Cal.com calendars</div>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-[#334155] cursor-pointer">
            <input
              type="checkbox"
              checked={form.cal.enabled}
              disabled={!isAdmin}
              onChange={(e) =>
                setForm({ ...form, cal: { ...form.cal, enabled: e.target.checked } })
              }
            />
            Enabled
          </label>
        </div>

        <div className="co-form-grid">
          <div className="co-field">
            <label className="co-label" htmlFor="int-cal-url">
              Cal.com Booking URL
            </label>
            <input
              id="int-cal-url"
              type="url"
              className="co-input"
              value={form.cal.bookingUrl}
              disabled={!isAdmin}
              onChange={(e) =>
                setForm({ ...form, cal: { ...form.cal, bookingUrl: e.target.value } })
              }
              placeholder="https://cal.com/aura-clinic"
            />
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="int-cal-key">
              Cal.com API Key{' '}
              {form.cal.apiKeyConfigured ? (
                <span className="text-[#15803D] normal-case font-semibold">
                  ({form.cal.apiKeyMask || '••••'} configured)
                </span>
              ) : null}
            </label>
            <input
              id="int-cal-key"
              type="password"
              autoComplete="new-password"
              className="co-input font-mono"
              value={calApiKeyInput}
              disabled={!isAdmin}
              onChange={(e) => setCalApiKeyInput(e.target.value)}
              placeholder={
                form.cal.apiKeyConfigured
                  ? '•••••••• (masked — enter new key to rotate)'
                  : 'cal_live_…'
              }
            />
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="int-cal-ria">
              Ria Event Type ID
            </label>
            <input
              id="int-cal-ria"
              className="co-input font-mono"
              value={form.cal.riaEventTypeId}
              disabled={!isAdmin}
              onChange={(e) =>
                setForm({ ...form, cal: { ...form.cal, riaEventTypeId: e.target.value } })
              }
              placeholder="e.g. 123456"
            />
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="int-cal-misha">
              Misha Event Type ID
            </label>
            <input
              id="int-cal-misha"
              className="co-input font-mono"
              value={form.cal.mishaEventTypeId}
              disabled={!isAdmin}
              onChange={(e) =>
                setForm({ ...form, cal: { ...form.cal, mishaEventTypeId: e.target.value } })
              }
              placeholder="e.g. 123457"
            />
          </div>
        </div>
      </div>

      {/* 2. Meta / WhatsApp */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3">
        <div className="co-row justify-between items-center">
          <div className="flex items-center gap-2.5">
            <MessageCircle size={17} className="text-[#15803D]" />
            <div>
              <div className="text-sm font-semibold text-[#0F172A]">
                Meta &amp; WhatsApp Cloud API
              </div>
              <div className="co-xs co-mut">
                WhatsApp messaging, Instagram DMs, and Meta comment replies
              </div>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-[#334155] cursor-pointer">
            <input
              type="checkbox"
              checked={form.metaWhatsapp.enabled}
              disabled={!isAdmin}
              onChange={(e) =>
                setForm({
                  ...form,
                  metaWhatsapp: { ...form.metaWhatsapp, enabled: e.target.checked },
                })
              }
            />
            Enabled
          </label>
        </div>

        <div className="co-form-grid">
          <div className="co-field">
            <label className="co-label" htmlFor="int-wa-phone-id">
              Phone Number ID
            </label>
            <input
              id="int-wa-phone-id"
              className="co-input font-mono"
              value={form.metaWhatsapp.phoneNumberId}
              disabled={!isAdmin}
              onChange={(e) =>
                setForm({
                  ...form,
                  metaWhatsapp: { ...form.metaWhatsapp, phoneNumberId: e.target.value },
                })
              }
              placeholder="123456789012345"
            />
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="int-wa-waba">
              WABA / Business ID
            </label>
            <input
              id="int-wa-waba"
              className="co-input font-mono"
              value={form.metaWhatsapp.wabaId}
              disabled={!isAdmin}
              onChange={(e) =>
                setForm({
                  ...form,
                  metaWhatsapp: { ...form.metaWhatsapp, wabaId: e.target.value },
                })
              }
              placeholder="987654321098765"
            />
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="int-wa-token">
              Access Token{' '}
              {form.metaWhatsapp.accessTokenConfigured ? (
                <span className="text-[#15803D] normal-case font-semibold">
                  ({form.metaWhatsapp.accessTokenMask || '••••'} configured)
                </span>
              ) : null}
            </label>
            <input
              id="int-wa-token"
              type="password"
              autoComplete="new-password"
              className="co-input font-mono"
              value={metaAccessTokenInput}
              disabled={!isAdmin}
              onChange={(e) => setMetaAccessTokenInput(e.target.value)}
              placeholder={
                form.metaWhatsapp.accessTokenConfigured
                  ? '•••••••• (masked — enter new token to rotate)'
                  : 'EAAx…'
              }
            />
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="int-wa-secret">
              App Secret{' '}
              {form.metaWhatsapp.appSecretConfigured ? (
                <span className="text-[#15803D] normal-case font-semibold">
                  ({form.metaWhatsapp.appSecretMask || '••••'} configured)
                </span>
              ) : null}
            </label>
            <input
              id="int-wa-secret"
              type="password"
              autoComplete="new-password"
              className="co-input font-mono"
              value={metaAppSecretInput}
              disabled={!isAdmin}
              onChange={(e) => setMetaAppSecretInput(e.target.value)}
              placeholder={
                form.metaWhatsapp.appSecretConfigured
                  ? '•••••••• (masked — enter new secret to rotate)'
                  : 'Meta app secret'
              }
            />
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="int-wa-verify">
              Webhook Verify Token
            </label>
            <input
              id="int-wa-verify"
              className="co-input font-mono"
              value={form.metaWhatsapp.webhookVerifyToken}
              disabled={!isAdmin}
              onChange={(e) =>
                setForm({
                  ...form,
                  metaWhatsapp: { ...form.metaWhatsapp, webhookVerifyToken: e.target.value },
                })
              }
              placeholder="aura-verify-token"
            />
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="int-wa-tpl">
              Default Hook Template
            </label>
            <input
              id="int-wa-tpl"
              className="co-input"
              value={form.metaWhatsapp.hookTemplateName}
              disabled={!isAdmin}
              onChange={(e) =>
                setForm({
                  ...form,
                  metaWhatsapp: { ...form.metaWhatsapp, hookTemplateName: e.target.value },
                })
              }
              placeholder="aura_consult_welcome"
            />
          </div>
        </div>
      </div>

      {/* 3. Sarvam AI */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3">
        <div className="co-row justify-between items-center">
          <div className="flex items-center gap-2.5">
            <Bot size={17} className="text-[#A4285E]" />
            <div>
              <div className="text-sm font-semibold text-[#0F172A]">Sarvam AI Voice &amp; STT</div>
              <div className="co-xs co-mut">
                Automated outbound voice campaigns and multilingual call transcription
              </div>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-[#334155] cursor-pointer">
            <input
              type="checkbox"
              checked={form.sarvam.enabled}
              disabled={!isAdmin}
              onChange={(e) =>
                setForm({ ...form, sarvam: { ...form.sarvam, enabled: e.target.checked } })
              }
            />
            Enabled
          </label>
        </div>

        <div className="co-form-grid">
          <div className="co-field">
            <label className="co-label" htmlFor="int-sarvam-org">
              Sarvam Org ID
            </label>
            <input
              id="int-sarvam-org"
              className="co-input font-mono"
              value={form.sarvam.orgId}
              disabled={!isAdmin}
              onChange={(e) =>
                setForm({ ...form, sarvam: { ...form.sarvam, orgId: e.target.value } })
              }
              placeholder="org_..."
            />
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="int-sarvam-ws">
              Sarvam Workspace ID
            </label>
            <input
              id="int-sarvam-ws"
              className="co-input font-mono"
              value={form.sarvam.workspaceId}
              disabled={!isAdmin}
              onChange={(e) =>
                setForm({ ...form, sarvam: { ...form.sarvam, workspaceId: e.target.value } })
              }
              placeholder="ws_..."
            />
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="int-sarvam-key">
              Sarvam API Key{' '}
              {form.sarvam.apiKeyConfigured ? (
                <span className="text-[#15803D] normal-case font-semibold">
                  ({form.sarvam.apiKeyMask || '••••'} configured)
                </span>
              ) : null}
            </label>
            <input
              id="int-sarvam-key"
              type="password"
              autoComplete="new-password"
              className="co-input font-mono"
              value={sarvamApiKeyInput}
              disabled={!isAdmin}
              onChange={(e) => setSarvamApiKeyInput(e.target.value)}
              placeholder={
                form.sarvam.apiKeyConfigured
                  ? '•••••••• (masked — enter new key to rotate)'
                  : 'Sarvam API key'
              }
            />
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="int-sarvam-wh">
              Webhook Secret{' '}
              {form.sarvam.webhookSecretConfigured ? (
                <span className="text-[#15803D] normal-case font-semibold">
                  ({form.sarvam.webhookSecretMask || '••••'} configured)
                </span>
              ) : null}
            </label>
            <input
              id="int-sarvam-wh"
              type="password"
              autoComplete="new-password"
              className="co-input font-mono"
              value={sarvamWebhookSecretInput}
              disabled={!isAdmin}
              onChange={(e) => setSarvamWebhookSecretInput(e.target.value)}
              placeholder={
                form.sarvam.webhookSecretConfigured
                  ? '•••••••• (masked — enter new secret to rotate)'
                  : 'Webhook signing secret'
              }
            />
          </div>
        </div>
      </div>

      {/* 4. AI Provider (Google Gemini + LangChain) */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3">
        <div className="co-row justify-between items-center">
          <div className="flex items-center gap-2.5">
            <Brain size={17} className="text-[#A4285E]" />
            <div>
              <div className="text-sm font-semibold text-[#0F172A]">Google Gemini &amp; LangChain Routing</div>
              <div className="co-xs co-mut">
                Unified AI gateway for Sales Brain, Visibility Audit, Workflows &amp; Call Summaries
              </div>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-[#334155] cursor-pointer">
            <input
              type="checkbox"
              checked={form.ai.enabled}
              disabled={!isAdmin}
              onChange={(e) => setForm({ ...form, ai: { ...form.ai, enabled: e.target.checked } })}
            />
            Enabled
          </label>
        </div>

        <div className="co-form-grid">
          <div className="co-field">
            <label className="co-label" htmlFor="int-ai-provider">
              Primary Provider
            </label>
            <select id="int-ai-provider" value="gemini" disabled>
              <option value="gemini">Google Gemini (LangChain)</option>
            </select>
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="int-ai-key">
              Gemini API Key{' '}
              {form.ai.apiKeyConfigured ? (
                <span className="text-[#15803D] normal-case font-semibold">
                  ({form.ai.apiKeyMask || '••••'} configured)
                </span>
              ) : null}
            </label>
            <input
              id="int-ai-key"
              type="password"
              autoComplete="new-password"
              className="co-input font-mono"
              value={aiApiKeyInput}
              disabled={!isAdmin}
              onChange={(e) => setAiApiKeyInput(e.target.value)}
              placeholder={
                form.ai.apiKeyConfigured
                  ? '•••••••• (masked — enter new key to rotate)'
                  : 'AIza…'
              }
            />
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="int-ai-fast">
              Fast Tier Model
            </label>
            <input
              id="int-ai-fast"
              className="co-input font-mono"
              value={form.ai.fastModel}
              disabled={!isAdmin}
              onChange={(e) => setForm({ ...form, ai: { ...form.ai, fastModel: e.target.value } })}
              placeholder="gemini-2.5-flash"
            />
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="int-ai-smart">
              Smart Tier Model
            </label>
            <input
              id="int-ai-smart"
              className="co-input font-mono"
              value={form.ai.smartModel}
              disabled={!isAdmin}
              onChange={(e) => setForm({ ...form, ai: { ...form.ai, smartModel: e.target.value } })}
              placeholder="gemini-2.5-pro"
            />
          </div>
        </div>
      </div>

      <div className="flex justify-end">
        <button type="submit" className="co-btn co-btn-primary" disabled={!isAdmin || saving}>
          <Save size={13} /> {saving ? 'Saving…' : 'Save integration config'}
        </button>
      </div>
    </form>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────────

export default function ClinicSettingsPage() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { branches: liveBranches } = useBranch();
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [savedNotice, setSavedNotice] = useState(false);

  const isAdmin = user?.role === 'admin';

  const settingsQuery = useQuery({
    queryKey: ['clinic', 'settings'],
    queryFn: () => apiClient.get<ClinicSettingsDto>('/clinic/settings'),
    staleTime: 30_000,
  });

  const saveSettingsMut = useMutation({
    mutationFn: (payload: UpdateClinicSettingsPayload) =>
      apiClient.put<ClinicSettingsDto>('/clinic/settings', payload),
    onSuccess: (updated) => {
      qc.setQueryData(['clinic', 'settings'], updated);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
      toast.success('Clinic settings saved');
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to save clinic settings');
    },
  });

  const settings = settingsQuery.data;

  const branchesConfig = useMemo(
    () => normalizeBranches(settings?.branchesConfig),
    [settings?.branchesConfig],
  );
  const treatments = useMemo(() => normalizeTreatments(settings?.treatments), [settings?.treatments]);
  const hours = useMemo(() => normalizeHours(settings?.hours), [settings?.hours]);
  const consentConfig = useMemo(
    () => normalizeConsentConfig(settings?.consentConfig),
    [settings?.consentConfig],
  );

  const integrations = consentConfig.integrations;
  const branchCount = branchesConfig.length || liveBranches.length;

  return (
    <div className="clinic-os">
      <PageHead
        title="Clinic Settings"
        subtitle="Branches, treatments menu, operating hours, AI concierge behavior, consent, and integration status."
      >
        <button
          type="button"
          className="co-btn co-btn-sm"
          onClick={() => void settingsQuery.refetch()}
          disabled={settingsQuery.isFetching}
        >
          <RefreshCw size={13} className={settingsQuery.isFetching ? 'animate-spin' : ''} />
          Refresh
        </button>
        {savedNotice ? (
          <span className="co-row items-center gap-1.5 text-[#15803D] text-xs font-semibold">
            <Check size={14} /> Saved!
          </span>
        ) : null}
      </PageHead>

      {!isAdmin ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 flex items-center gap-2">
          <AlertCircle size={15} className="shrink-0" />
          <span>Read-only view — only Workspace Admins can modify clinic settings.</span>
        </div>
      ) : null}

      {settingsQuery.isLoading ? (
        <Card>
          <Spinner label="Loading clinic settings…" />
        </Card>
      ) : settingsQuery.isError || !settings ? (
        <Card>
          <EmptyState title="Unable to load clinic settings">
            <p className="co-sm co-mut mt-1">
              {settingsQuery.error instanceof ApiClientError
                ? settingsQuery.error.message
                : 'An unexpected error occurred while loading settings.'}
            </p>
            <button
              type="button"
              className="co-btn co-btn-primary mt-4"
              onClick={() => void settingsQuery.refetch()}
            >
              Retry
            </button>
          </EmptyState>
        </Card>
      ) : (
        <div className="co-split">
          <div>
            <Card rise="co-rise co-rise-1">
              <PillTabs<SettingsTab>
                value={activeTab}
                onChange={setActiveTab}
                items={[
                  { value: 'general', label: 'General', icon: <Building2 size={13} /> },
                  { value: 'branches', label: 'Branches', badge: branchCount },
                  { value: 'treatments', label: 'Treatments', badge: treatments.length },
                  { value: 'hours', label: 'Hours', icon: <Clock size={13} /> },
                  { value: 'ai', label: 'AI Agent', icon: <Brain size={13} /> },
                  { value: 'consent', label: 'Consent', icon: <Shield size={13} /> },
                  { value: 'integrations', label: 'Integrations', icon: <KeyRound size={13} /> },
                ]}
              />

              {activeTab === 'general' ? (
                <GeneralTab
                  settings={settings}
                  isAdmin={isAdmin}
                  saving={saveSettingsMut.isPending}
                  onSave={(payload) => saveSettingsMut.mutate(payload)}
                />
              ) : null}

              {activeTab === 'branches' ? (
                <BranchesTab
                  branches={branchesConfig}
                  isAdmin={isAdmin}
                  saving={saveSettingsMut.isPending}
                  onSave={(next) =>
                    saveSettingsMut.mutate({
                      branchesConfig: next.map((b) => ({ ...b })),
                    })
                  }
                />
              ) : null}

              {activeTab === 'treatments' ? (
                <TreatmentsTab
                  treatments={treatments}
                  isAdmin={isAdmin}
                  saving={saveSettingsMut.isPending}
                  onSave={(next) => saveSettingsMut.mutate({ treatments: next })}
                />
              ) : null}

              {activeTab === 'hours' ? (
                <HoursTab
                  hours={hours}
                  isAdmin={isAdmin}
                  saving={saveSettingsMut.isPending}
                  onSave={(next) => saveSettingsMut.mutate({ hours: next })}
                />
              ) : null}

              {activeTab === 'ai' ? (
                <AiNotesTab
                  notes={settings.aiNotes ?? ''}
                  isAdmin={isAdmin}
                  saving={saveSettingsMut.isPending}
                  onSave={(nextNotes) => saveSettingsMut.mutate({ aiNotes: nextNotes })}
                />
              ) : null}

              {activeTab === 'consent' ? (
                <ConsentTab
                  consentConfig={consentConfig}
                  isAdmin={isAdmin}
                  saving={saveSettingsMut.isPending}
                  onSave={(nextConsent) =>
                    saveSettingsMut.mutate({ consentConfig: serializeConsentConfig(nextConsent) })
                  }
                />
              ) : null}

              {activeTab === 'integrations' ? (
                <IntegrationsTab
                  consentConfig={consentConfig}
                  isAdmin={isAdmin}
                  saving={saveSettingsMut.isPending}
                  onSave={(nextConsent, rotatedSecrets) => {
                    saveSettingsMut.mutate(
                      { consentConfig: serializeConsentConfig(nextConsent) },
                      {
                        onSuccess: () => {
                          if (rotatedSecrets) {
                            toast.info(
                              'Masked status & routing saved. Ensure encrypted server vault keys match in environment/integration store.',
                            );
                          }
                        },
                      },
                    );
                  }}
                />
              ) : null}
            </Card>
          </div>

          <div className="co-grid">
            <Card rise="co-rise co-rise-2">
              <CardHead title="Quick Stats" />
              <div className="co-kpis" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                <KpiCard label="Branches" value={branchCount} icon={Building2} />
                <KpiCard label="Treatments" value={treatments.length} icon={Stethoscope} />
              </div>
            </Card>

            <Card rise="co-rise co-rise-3">
              <CardHead title="Connected Apps" />
              <div className="co-list">
                <div className="co-list-item justify-between items-center">
                  <div className="flex items-center gap-2.5">
                    <span className={`co-dot ${integrations.sarvam.enabled ? 'ok' : ''}`} />
                    <span>Sarvam AI Voice</span>
                  </div>
                  <span className="co-xs co-mut">
                    {integrations.sarvam.apiKeyConfigured ? 'Key set' : 'Not set'}
                  </span>
                </div>

                <div className="co-list-item justify-between items-center">
                  <div className="flex items-center gap-2.5">
                    <span className={`co-dot ${integrations.metaWhatsapp.enabled ? 'ok' : ''}`} />
                    <span>WhatsApp &amp; Meta</span>
                  </div>
                  <span className="co-xs co-mut">
                    {integrations.metaWhatsapp.accessTokenConfigured ? 'Token set' : 'Not set'}
                  </span>
                </div>

                <div className="co-list-item justify-between items-center">
                  <div className="flex items-center gap-2.5">
                    <span className={`co-dot ${integrations.cal.enabled ? 'ok' : ''}`} />
                    <span>Cal.com Booking Sync</span>
                  </div>
                  <span className="co-xs co-mut">
                    {integrations.cal.apiKeyConfigured ? 'Key set' : 'Not set'}
                  </span>
                </div>

                <div className="co-list-item justify-between items-center">
                  <div className="flex items-center gap-2.5">
                    <span className={`co-dot ${integrations.ai.enabled ? 'ok' : ''}`} />
                    <span>Google Gemini (LangChain)</span>
                  </div>
                  <span className="co-xs co-mut">
                    {integrations.ai.apiKeyConfigured ? 'Key set' : 'Env default'}
                  </span>
                </div>
              </div>
            </Card>

            <Card rise="co-rise co-rise-4">
              <CardHead title="Data & Privacy" />
              <div className="co-list">
                <div className="co-list-item">
                  <span className="co-dot" />
                  <div>Organization-isolated MySQL database storage</div>
                </div>
                <div className="co-list-item">
                  <span className="co-dot" />
                  <div>Masked credentials with AES-256-GCM server encryption</div>
                </div>
                <div className="co-list-item">
                  <span className="co-dot" />
                  <div>Consent, DND &amp; PDPB/GDPR compliance ready</div>
                </div>
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
