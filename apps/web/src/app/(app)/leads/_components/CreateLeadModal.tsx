'use client';

import React, { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '@/components/common';
import { useBranch } from '@/contexts/BranchContext';
import { apiClient } from '@/lib/api-client';
import {
  LEAD_PIPELINE_STAGES,
  PATIENT_CARE_STAGES,
  type ContactDto,
  type ContactType,
} from './types';

interface CreateLeadModalProps {
  open: boolean;
  onClose: () => void;
  defaultContactType?: ContactType;
  onCreated?: (contact: ContactDto) => void;
}

export function CreateLeadModal({
  open,
  onClose,
  defaultContactType = 'lead',
  onCreated,
}: CreateLeadModalProps) {
  const queryClient = useQueryClient();
  const { branches, selectedBranchId } = useBranch();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [company, setCompany] = useState('');
  const [designation, setDesignation] = useState('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('India');
  const [concern, setConcern] = useState('');
  const [source, setSource] = useState('manual');
  const [contactType, setContactType] = useState<ContactType>(defaultContactType);
  const [pipelineStage, setPipelineStage] = useState(
    defaultContactType === 'patient' ? PATIENT_CARE_STAGES[0]!.name : 'Lead In',
  );
  const [branchId, setBranchId] = useState<string>(
    selectedBranchId ? String(selectedBranchId) : '',
  );
  const [dealValue, setDealValue] = useState('');
  const [notes, setNotes] = useState('');
  const [doNotCall, setDoNotCall] = useState(false);

  useEffect(() => {
    if (open && selectedBranchId) {
      setBranchId(String(selectedBranchId));
    }
  }, [open, selectedBranchId]);

  const resetForm = () => {
    setFirstName('');
    setLastName('');
    setEmail('');
    setPhone('');
    setWhatsapp('');
    setCompany('');
    setDesignation('');
    setCity('');
    setCountry('India');
    setConcern('');
    setSource('manual');
    setContactType(defaultContactType);
    setPipelineStage(defaultContactType === 'patient' ? PATIENT_CARE_STAGES[0]!.name : 'Lead In');
    setBranchId(selectedBranchId ? String(selectedBranchId) : '');
    setDealValue('');
    setNotes('');
    setDoNotCall(false);
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      const cleanEmail = email.trim() || null;
      const cleanPhone = phone.trim() || null;
      const cleanWhatsapp = whatsapp.trim() || null;
      return apiClient.post<ContactDto>('/contacts', {
        contactType,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: cleanEmail,
        phone: cleanPhone,
        whatsapp: cleanWhatsapp,
        company: company.trim() || null,
        designation: designation.trim() || null,
        city: city.trim() || null,
        country: country.trim() || 'India',
        concern: concern.trim() || null,
        source: source.trim() || 'manual',
        pipelineStage,
        status: contactType === 'patient' ? 'patient' : 'new',
        branchId: branchId ? Number(branchId) : null,
        dealValue: dealValue.trim() ? Number(dealValue) : undefined,
        notes: notes.trim() || null,
        doNotCall,
      });
    },
    onSuccess: (created) => {
      toast.success(
        contactType === 'patient' ? 'Patient registered successfully' : 'Lead created successfully',
      );
      void queryClient.invalidateQueries({ queryKey: ['contacts'] });
      void queryClient.invalidateQueries({ queryKey: ['clinic'] });
      resetForm();
      onCreated?.(created);
      onClose();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Could not create contact');
    },
  });

  if (!open) return null;

  const isPatientMode = defaultContactType === 'patient';
  const stageOptions =
    contactType === 'patient'
      ? PATIENT_CARE_STAGES.map((s) => s.name)
      : [...LEAD_PIPELINE_STAGES];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstName.trim() && !lastName.trim() && !email.trim() && !phone.trim()) {
      toast.error('Provide at least a name, email, or phone number');
      return;
    }
    createMutation.mutate();
  };

  return (
    <Modal
      title={isPatientMode ? 'Add New Patient' : 'Add New Lead'}
      subtitle={
        isPatientMode
          ? 'Register a clinic patient in Aura AI'
          : 'Add a new enquiry or contact to the Aura CRM pipeline'
      }
      onClose={onClose}
      width={620}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="co-form-grid">
          <div className="co-field">
            <label className="co-label" htmlFor="lead-first-name">
              First Name *
            </label>
            <input
              id="lead-first-name"
              className="co-input"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="e.g. Ananya"
              autoFocus
            />
          </div>
          <div className="co-field">
            <label className="co-label" htmlFor="lead-last-name">
              Last Name
            </label>
            <input
              id="lead-last-name"
              className="co-input"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder="e.g. Mehta"
            />
          </div>
        </div>

        <div className="co-form-grid">
          <div className="co-field">
            <label className="co-label" htmlFor="lead-phone">
              Phone Number
            </label>
            <input
              id="lead-phone"
              type="tel"
              className="co-input"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98765 43210"
            />
          </div>
          <div className="co-field">
            <label className="co-label" htmlFor="lead-whatsapp">
              WhatsApp Number
            </label>
            <input
              id="lead-whatsapp"
              type="tel"
              className="co-input"
              value={whatsapp}
              onChange={(e) => setWhatsapp(e.target.value)}
              placeholder="Same as phone if blank"
            />
          </div>
        </div>

        <div className="co-form-grid">
          <div className="co-field">
            <label className="co-label" htmlFor="lead-email">
              Email
            </label>
            <input
              id="lead-email"
              type="email"
              className="co-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="contact@example.com"
            />
          </div>
          <div className="co-field">
            <label className="co-label" htmlFor="lead-concern">
              Treatment / Concern
            </label>
            <input
              id="lead-concern"
              className="co-input"
              value={concern}
              onChange={(e) => setConcern(e.target.value)}
              placeholder="e.g. Laser Hair Reduction, HydraFacial"
            />
          </div>
        </div>

        <div className="co-form-grid">
          <div className="co-field">
            <label className="co-label" htmlFor="lead-type">
              Contact Type
            </label>
            <select
              id="lead-type"
              className="co-input"
              value={contactType}
              onChange={(e) => {
                const next = e.target.value as ContactType;
                setContactType(next);
                setPipelineStage(next === 'patient' ? PATIENT_CARE_STAGES[0]!.name : 'Lead In');
              }}
            >
              <option value="lead">Lead</option>
              <option value="patient">Patient</option>
              <option value="both">Both (Lead &amp; Patient)</option>
            </select>
          </div>
          <div className="co-field">
            <label className="co-label" htmlFor="lead-stage">
              Pipeline Stage
            </label>
            <select
              id="lead-stage"
              className="co-input"
              value={pipelineStage}
              onChange={(e) => setPipelineStage(e.target.value)}
            >
              {stageOptions.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="co-form-grid">
          <div className="co-field">
            <label className="co-label" htmlFor="lead-branch">
              Clinic Branch
            </label>
            <select
              id="lead-branch"
              className="co-input"
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
            >
              <option value="">All / Unassigned Branch</option>
              {branches.map((b) => (
                <option key={b.id} value={String(b.id)}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div className="co-field">
            <label className="co-label" htmlFor="lead-source">
              Source
            </label>
            <select
              id="lead-source"
              className="co-input"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            >
              <option value="manual">Manual Entry</option>
              <option value="website">Website / Booking</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="instagram">Instagram</option>
              <option value="meta_ads">Meta Ads</option>
              <option value="google_ads">Google Ads</option>
              <option value="referral">Referral</option>
              <option value="walk_in">Walk-In</option>
            </select>
          </div>
        </div>

        {!isPatientMode ? (
          <div className="co-form-grid">
            <div className="co-field">
              <label className="co-label" htmlFor="lead-company">
                Company / Clinic
              </label>
              <input
                id="lead-company"
                className="co-input"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="Optional company name"
              />
            </div>
            <div className="co-field">
              <label className="co-label" htmlFor="lead-deal">
                Estimated Value (₹)
              </label>
              <input
                id="lead-deal"
                type="number"
                min="0"
                step="0.01"
                className="co-input"
                value={dealValue}
                onChange={(e) => setDealValue(e.target.value)}
                placeholder="0.00"
              />
            </div>
          </div>
        ) : null}

        <div className="co-form-grid">
          <div className="co-field">
            <label className="co-label" htmlFor="lead-city">
              City
            </label>
            <input
              id="lead-city"
              className="co-input"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="e.g. Vadodara"
            />
          </div>
          <div className="co-field">
            <label className="co-label" htmlFor="lead-country">
              Country
            </label>
            <input
              id="lead-country"
              className="co-input"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="India"
            />
          </div>
        </div>

        <div className="co-field">
          <label className="co-label" htmlFor="lead-notes">
            Initial Notes
          </label>
          <textarea
            id="lead-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Treatment interest, call preference, or background…"
          />
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={doNotCall}
            onChange={(e) => setDoNotCall(e.target.checked)}
            className="h-4 w-4 rounded accent-[#A4285E]"
          />
          Mark Do Not Call (DNC) — exclude from voice dialer &amp; bulk calls
        </label>

        <div className="flex items-center justify-end gap-2 pt-2">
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
            <Plus className="h-4 w-4" />
            {createMutation.isPending
              ? 'Saving…'
              : isPatientMode
                ? 'Save Patient'
                : 'Create Lead'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
