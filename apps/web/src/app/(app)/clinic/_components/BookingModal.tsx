'use client';

import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, RefreshCw, Search, UserCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '@/components/common';
import { useBranch } from '@/contexts/BranchContext';
import { ApiClientError, apiClient } from '@/lib/api-client';
import {
  type AppointmentDto,
  type ContactLookupDto,
  TREATMENT_OPTIONS,
  getContactFullName,
  toDateInput,
  toTimeInput,
} from './types';

export interface BookingModalProps {
  initialStartsAt?: string;
  initialCategory?: 'ria' | 'misha';
  onClose: () => void;
  onCreated?: (appointment: AppointmentDto) => void;
}

export function BookingModal({
  initialStartsAt,
  initialCategory = 'ria',
  onClose,
  onCreated,
}: BookingModalProps) {
  const qc = useQueryClient();
  const { branches, selectedBranchId, selectedBranch } = useBranch();

  const baseDate = useMemo(
    () => (initialStartsAt ? new Date(initialStartsAt) : new Date()),
    [initialStartsAt],
  );

  const [contactSearch, setContactSearch] = useState('');
  const [selectedContact, setSelectedContact] = useState<ContactLookupDto | null>(null);
  const [showContactList, setShowContactList] = useState(false);

  const [category, setCategory] = useState<'ria' | 'misha'>(initialCategory);
  const [patientName, setPatientName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [treatment, setTreatment] = useState<string>(
    initialCategory === 'misha' ? 'Partnership' : 'Routine Skin & Hair Treatment',
  );
  const [branchId, setBranchId] = useState<string>(
    selectedBranchId ? String(selectedBranchId) : '',
  );
  const [date, setDate] = useState<string>(toDateInput(baseDate));
  const [time, setTime] = useState<string>(initialStartsAt ? toTimeInput(baseDate) : '10:00');
  const [durationMin, setDurationMin] = useState<string>('30');
  const [amount, setAmount] = useState<string>('0');
  const [notes, setNotes] = useState<string>('');
  const [syncToCal, setSyncToCal] = useState<boolean>(false);

  const contactsQuery = useQuery({
    queryKey: ['clinic', 'contacts-lookup', contactSearch, selectedBranchId],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: '25' });
      if (contactSearch.trim()) params.set('search', contactSearch.trim());
      if (selectedBranchId) params.set('branchId', String(selectedBranchId));
      return apiClient.get<ContactLookupDto[]>(`/contacts?${params.toString()}`);
    },
    staleTime: 30_000,
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const chosenBranch = branches.find((b) => String(b.id) === branchId) ?? null;
      const startsAt = new Date(`${date}T${time}:00`);
      if (Number.isNaN(startsAt.getTime())) {
        throw new Error('Please enter a valid appointment date and time.');
      }

      const provider = category === 'misha' ? 'Vishw' : 'Dr. Aditya Shah';
      const noteSuffix =
        category === 'misha'
          ? '[Skinnonest Makeup Artist Partnership · Vishw]'
          : '[Aura Clinic Consultation · Dr. Aditya Shah]';
      const combinedNotes = [notes.trim(), noteSuffix].filter(Boolean).join(' ');

      return apiClient.post<AppointmentDto>('/clinic/appointments', {
        contactId: selectedContact ? selectedContact.id : null,
        branchId: chosenBranch ? chosenBranch.id : null,
        branchName: chosenBranch?.name ?? (selectedBranch || null),
        patientName: patientName.trim(),
        phone: phone.trim() || null,
        email: email.trim() || null,
        treatment: treatment || 'Clinical Consultation',
        provider,
        concern: treatment || null,
        source: 'Manual',
        startsAt: startsAt.toISOString(),
        durationMin: Number(durationMin) || 30,
        status: 'booked',
        notes: combinedNotes || null,
        amount: Number(amount) || 0,
        syncToCal,
        calCategory: category,
      });
    },
    onSuccess: (created) => {
      toast.success(`Appointment booked for ${created.patientName}`);
      void qc.invalidateQueries({ queryKey: ['clinic'] });
      onCreated?.(created);
      onClose();
    },
    onError: (err) => {
      const msg =
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : 'Failed to create appointment';
      toast.error(msg);
    },
  });

  function pickContact(contact: ContactLookupDto) {
    setSelectedContact(contact);
    setPatientName(getContactFullName(contact));
    setPhone(contact.phone || contact.phoneE164 || '');
    setEmail(contact.email || '');
    if (contact.branchId) {
      setBranchId(String(contact.branchId));
    }
    if (contact.concern) {
      setTreatment(contact.concern);
    }
    setShowContactList(false);
    setContactSearch('');
  }

  function clearPickedContact() {
    setSelectedContact(null);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!patientName.trim()) {
      toast.error('Patient name is required');
      return;
    }
    createMutation.mutate();
  }

  const contacts = contactsQuery.data ?? [];

  return (
    <Modal
      title="New appointment"
      subtitle="Schedule a patient consultation or partnership slot."
      onClose={onClose}
      width={640}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
        {/* Patient Lookup */}
        <div className="rounded-xl border border-[#F3D9E5] bg-[#FDF7FA] p-3">
          <div className="mb-1.5 flex items-center justify-between">
            <label className="co-label text-[11px] text-[#A4285E]">
              Select Existing Patient / Lead (optional)
            </label>
            {selectedContact ? (
              <button
                type="button"
                onClick={clearPickedContact}
                className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#A4285E] hover:underline"
              >
                <X size={12} /> Unlink #{selectedContact.id}
              </button>
            ) : null}
          </div>

          {selectedContact ? (
            <div className="flex items-center justify-between rounded-lg border border-[#F3D9E5] bg-white px-3 py-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-slate-800">
                <UserCheck size={14} className="text-[#15803D]" />
                <span>{getContactFullName(selectedContact)}</span>
                {selectedContact.phone ? (
                  <span className="font-normal text-slate-500">· {selectedContact.phone}</span>
                ) : null}
              </div>
              <span className="co-chip co-c-p text-[10px]">{selectedContact.pipelineStage}</span>
            </div>
          ) : (
            <div className="relative">
              <Search
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                className="co-input pl-8 text-[13px]"
                placeholder="Search existing patients by name, phone, or email…"
                value={contactSearch}
                onFocus={() => setShowContactList(true)}
                onChange={(e) => {
                  setContactSearch(e.target.value);
                  setShowContactList(true);
                }}
              />
              {showContactList && (contactSearch.trim().length > 0 || contacts.length > 0) ? (
                <div className="mt-1.5 max-h-40 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
                  {contactsQuery.isLoading ? (
                    <div className="px-3 py-2 text-xs text-slate-500">Searching contacts…</div>
                  ) : contacts.length === 0 ? (
                    <div className="px-3 py-2 text-xs text-slate-500">
                      No matching patients — fill in details below to book directly.
                    </div>
                  ) : (
                    contacts.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => pickContact(c)}
                        className="flex w-full items-center justify-between border-b border-slate-100 px-3 py-2 text-left text-xs last:border-b-0 hover:bg-[#FDF3F8]"
                      >
                        <div>
                          <div className="font-semibold text-slate-900">
                            {getContactFullName(c)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {[c.phone, c.email].filter(Boolean).join(' · ') || 'No phone/email'}
                          </div>
                        </div>
                        <span className="co-chip co-c-n text-[10px]">{c.contactType}</span>
                      </button>
                    ))
                  )}
                </div>
              ) : null}
            </div>
          )}
        </div>

        <div className="co-form-grid">
          <div className="co-field co-span-2">
            <label className="co-label" htmlFor="co-category">
              Appointment Calendar *
            </label>
            <select
              id="co-category"
              className="co-input font-medium"
              value={category}
              onChange={(e) => {
                const next = e.target.value === 'misha' ? 'misha' : 'ria';
                setCategory(next);
                setTreatment(next === 'misha' ? 'Partnership' : 'Routine Skin & Hair Treatment');
              }}
            >
              <option value="ria">Clinic Consultation · Dr. Aditya Shah</option>
              <option value="misha">Makeup Artist Partnership · Skinnonest Vishw</option>
            </select>
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="co-name">
              Patient name *
            </label>
            <input
              id="co-name"
              className="co-input"
              value={patientName}
              onChange={(e) => setPatientName(e.target.value)}
              placeholder="Full name"
              required
            />
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="co-phone">
              Phone
            </label>
            <input
              id="co-phone"
              className="co-input"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 …"
            />
          </div>

          <div className="co-field co-span-2">
            <label className="co-label" htmlFor="co-email">
              Email (optional)
            </label>
            <input
              id="co-email"
              type="email"
              className="co-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="patient@example.com"
            />
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="co-treatment">
              Treatment / Purpose *
            </label>
            <select
              id="co-treatment"
              className="co-input"
              value={treatment}
              onChange={(e) => setTreatment(e.target.value)}
              required
            >
              {!TREATMENT_OPTIONS.includes(treatment as (typeof TREATMENT_OPTIONS)[number]) &&
              treatment ? (
                <option value={treatment}>{treatment}</option>
              ) : null}
              {TREATMENT_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="co-branch">
              Branch
            </label>
            <select
              id="co-branch"
              className="co-input"
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
            >
              <option value="">Unassigned / Online</option>
              {branches.map((b) => (
                <option key={b.id} value={String(b.id)}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="co-date">
              Date *
            </label>
            <input
              id="co-date"
              type="date"
              className="co-input"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="co-time">
              Start Time *
            </label>
            <input
              id="co-time"
              type="time"
              className="co-input"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              required
            />
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="co-duration">
              Duration (min)
            </label>
            <input
              id="co-duration"
              type="number"
              min={5}
              max={480}
              step={5}
              className="co-input"
              value={durationMin}
              onChange={(e) => setDurationMin(e.target.value)}
            />
          </div>

          <div className="co-field">
            <label className="co-label" htmlFor="co-amount">
              Estimated Value (₹)
            </label>
            <input
              id="co-amount"
              type="number"
              min={0}
              className="co-input"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>

          <div className="co-field co-span-2">
            <label className="co-label" htmlFor="co-notes">
              Notes
            </label>
            <textarea
              id="co-notes"
              className="co-input h-auto py-2.5"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Anything the front desk or doctor should know"
            />
          </div>

          <div className="co-field co-span-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={syncToCal}
                onChange={(e) => setSyncToCal(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-[#A4285E]"
              />
              <span>Sync booking to Cal.com calendar (when configured)</span>
            </label>
          </div>
        </div>

        <div className="co-row justify-end pt-1">
          <button
            type="button"
            className="co-btn"
            onClick={onClose}
            disabled={createMutation.isPending}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="co-btn co-btn-primary"
            disabled={createMutation.isPending}
          >
            {createMutation.isPending ? (
              <RefreshCw size={14} className="animate-spin" />
            ) : (
              <Plus size={14} />
            )}
            {createMutation.isPending ? 'Booking…' : 'Book appointment'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
