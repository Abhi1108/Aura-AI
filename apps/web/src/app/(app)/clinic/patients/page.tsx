'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  BellOff,
  ExternalLink,
  IndianRupee,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Avatar,
  Card,
  ConfirmDialog,
  EmptyState,
  FilterBar,
  KpiCard,
  Modal,
  PageHead,
  Spinner,
} from '@/components/common';
import { useAuthUser } from '@/contexts/AuthContext';
import { useBranch } from '@/contexts/BranchContext';
import { apiClient } from '@/lib/api-client';
import { dateLabel, money } from '@/lib/utils';
import { CreateLeadModal } from '../../leads/_components/CreateLeadModal';
import { PatientDrawer } from '../../leads/_components/PatientDrawer';
import {
  PATIENT_CARE_STAGES,
  contactDisplayName,
  formatPhoneDisplay,
  getPatientCareStage,
  isPlaceholderEmail,
  type ContactDto,
} from '../../leads/_components/types';

const PAGE_SIZE = 25;

interface EditPatientForm {
  id: number;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  concern: string;
  branchId: string;
}

export default function ClinicPatientsPage() {
  const queryClient = useQueryClient();
  const authUser = useAuthUser();
  const { branches, selectedBranchId, selectedBranch, setSelectedBranch } = useBranch();
  const canDelete = authUser?.role === 'admin' || authUser?.role === 'leader';

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [page, setPage] = useState(1);

  const [openPatientId, setOpenPatientId] = useState<number | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editForm, setEditForm] = useState<EditPatientForm | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ContactDto | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [selectedBranchId, stageFilter]);

  const patientsQuery = useQuery({
    queryKey: [
      'contacts',
      'patients',
      {
        page,
        limit: PAGE_SIZE,
        search: debouncedSearch,
        branchId: selectedBranchId ?? '',
        pipelineStage: stageFilter === 'all' ? '' : stageFilter,
      },
    ],
    staleTime: 30_000,
    queryFn: async () => {
      const params = new URLSearchParams({
        contactType: 'patient',
        page: String(page),
        limit: String(PAGE_SIZE),
      });
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (selectedBranchId) params.set('branchId', String(selectedBranchId));
      if (stageFilter !== 'all') params.set('pipelineStage', stageFilter);
      return apiClient.getWithMeta<ContactDto[]>(`/contacts?${params.toString()}`);
    },
  });

  const branchNameById = useMemo(
    () => new Map(branches.map((b) => [b.id, b.name])),
    [branches],
  );

  const updatePatientMutation = useMutation({
    mutationFn: (form: EditPatientForm) =>
      apiClient.patch<ContactDto>(`/contacts/${form.id}`, {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        concern: form.concern.trim() || null,
        branchId: form.branchId ? Number(form.branchId) : null,
      }),
    onSuccess: (updated) => {
      toast.success('Patient details updated');
      setEditForm(null);
      void queryClient.invalidateQueries({ queryKey: ['contacts'] });
      void queryClient.invalidateQueries({ queryKey: ['contact', updated.id] });
      void queryClient.invalidateQueries({ queryKey: ['clinic'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to update patient');
    },
  });

  const deletePatientMutation = useMutation({
    mutationFn: (id: number) => apiClient.delete(`/contacts/${id}`),
    onSuccess: (_res, deletedId) => {
      toast.success('Patient deleted');
      setDeleteTarget(null);
      if (openPatientId === deletedId) setOpenPatientId(null);
      void queryClient.invalidateQueries({ queryKey: ['contacts'] });
      void queryClient.invalidateQueries({ queryKey: ['clinic'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Could not delete patient');
    },
  });

  const startEdit = (patient: ContactDto) => {
    setEditForm({
      id: patient.id,
      firstName: patient.firstName ?? '',
      lastName: patient.lastName ?? '',
      phone: patient.phone ?? '',
      email: !isPlaceholderEmail(patient.email) ? patient.email ?? '' : '',
      concern: patient.concern ?? '',
      branchId: patient.branchId ? String(patient.branchId) : '',
    });
  };

  const patients = patientsQuery.data?.data ?? [];
  const total = patientsQuery.data?.meta?.total ?? patients.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const pageDealValue = patients.reduce((sum, p) => sum + (Number(p.dealValue) || 0), 0);
  const pageDndCount = patients.filter((p) => p.doNotCall).length;

  return (
    <div className="clinic-os">
      <PageHead
        title="Patients Directory"
        subtitle={
          selectedBranch
            ? `${selectedBranch} · Medical & cosmetic consultations, care stages, packages & consent`
            : 'All Branches · Medical & cosmetic consultations, care stages, packages & consent'
        }
      >
        <span className="co-chip co-c-p">{total.toLocaleString()} Registered Patients</span>
        <button
          type="button"
          className="co-btn co-btn-sm"
          onClick={() => void patientsQuery.refetch()}
          disabled={patientsQuery.isFetching}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${patientsQuery.isFetching ? 'animate-spin' : ''}`} />
          Refresh
        </button>
        <button
          type="button"
          className="co-btn co-btn-primary co-btn-sm"
          onClick={() => setShowAddModal(true)}
        >
          <Plus className="h-4 w-4" />
          Add Patient
        </button>
      </PageHead>

      <div
        className="co-kpis co-rise-1"
        style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}
      >
        <KpiCard
          label="Patients"
          value={total.toLocaleString()}
          foot={selectedBranch ? `Registered in ${selectedBranch}` : 'Registered clinic patients'}
          icon={Users}
        />
        <KpiCard
          label="Care Plan Value (Page)"
          value={money(pageDealValue)}
          foot="Estimated patient care value on page"
          icon={IndianRupee}
        />
        <KpiCard
          label="DND / Voice Opt-Out (Page)"
          value={pageDndCount}
          foot="Patients excluded from outbound voice calls"
          icon={BellOff}
          color="#B91C1C"
          bg="#FEE2E2"
          border="#FECACA"
        />
      </div>

      <Card flush rise="co-rise-2">
        <div className="space-y-3 border-b border-[#F3D9E5] p-4">
          <FilterBar
            search={search}
            onSearchChange={setSearch}
            placeholder="Search patient by name, phone, email, or treatment…"
          >
            <select
              aria-label="Filter patients by care stage"
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value)}
              className="co-input w-auto min-w-[190px]"
              style={{ width: 'auto' }}
            >
              <option value="all">All Care Stages</option>
              {PATIENT_CARE_STAGES.map((st) => (
                <option key={st.id} value={st.name}>
                  {st.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter patients by branch"
              value={selectedBranch}
              onChange={(e) => setSelectedBranch(e.target.value)}
              className="co-input w-auto min-w-[170px]"
              style={{ width: 'auto' }}
            >
              <option value="">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.name}>
                  {b.name}
                </option>
              ))}
            </select>

            {(search || stageFilter !== 'all' || selectedBranch) && (
              <button
                type="button"
                className="co-btn co-btn-sm"
                onClick={() => {
                  setSearch('');
                  setDebouncedSearch('');
                  setStageFilter('all');
                  setSelectedBranch('');
                }}
              >
                Clear
              </button>
            )}
          </FilterBar>
        </div>

        {patientsQuery.isLoading ? (
          <div className="p-6">
            <Spinner label="Loading patients…" />
          </div>
        ) : patientsQuery.isError ? (
          <div className="p-6">
            <EmptyState title="Could not load patients">
              <p className="co-sm co-mut mt-1">
                {patientsQuery.error instanceof Error
                  ? patientsQuery.error.message
                  : 'Request failed'}
              </p>
              <button
                type="button"
                className="co-btn co-btn-primary co-btn-sm mt-3"
                onClick={() => void patientsQuery.refetch()}
              >
                Retry
              </button>
            </EmptyState>
          </div>
        ) : patients.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title={
                debouncedSearch || stageFilter !== 'all'
                  ? 'No matching patients'
                  : 'No patients registered yet'
              }
            >
              <p className="co-sm co-mut mt-1">
                {debouncedSearch || stageFilter !== 'all'
                  ? 'Try adjusting your search or care stage filter.'
                  : 'Add a patient directly or convert a lead from the CRM Leads directory.'}
              </p>
              <button
                type="button"
                className="co-btn co-btn-primary co-btn-sm mt-3"
                onClick={() => setShowAddModal(true)}
              >
                <Plus className="h-3.5 w-3.5" /> Add your first patient
              </button>
            </EmptyState>
          </div>
        ) : (
          <>
            <div className="co-table-wrap">
              <table className="co-table">
                <thead>
                  <tr>
                    <th>Patient</th>
                    <th>Phone</th>
                    <th>Care Stage</th>
                    <th>Branch</th>
                    <th>Treatment / Concern</th>
                    <th>Consent / DND</th>
                    <th>Registered</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {patients.map((patient) => {
                    const name = contactDisplayName(patient);
                    const email = !isPlaceholderEmail(patient.email) ? patient.email : null;
                    const phone = formatPhoneDisplay(patient.phone || patient.whatsapp);
                    const stage = getPatientCareStage(patient);
                    const branchName = patient.branchId
                      ? branchNameById.get(patient.branchId) ?? `Branch #${patient.branchId}`
                      : 'Main';

                    return (
                      <tr
                        key={patient.id}
                        className="cursor-pointer"
                        onClick={() => setOpenPatientId(patient.id)}
                      >
                        <td>
                          <div className="co-row" style={{ flexWrap: 'nowrap' }}>
                            <Avatar first={patient.firstName} last={patient.lastName} />
                            <div className="min-w-0">
                              <div className="co-strong truncate">{name}</div>
                              <div className="co-xs co-mut truncate">
                                {email || phone || 'No email'}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="font-mono text-xs">{phone || '—'}</td>
                        <td>
                          <span
                            className="co-chip"
                            style={{
                              background: stage.bg,
                              color: stage.color,
                              border: `1px solid ${stage.color}40`,
                            }}
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ background: stage.color }}
                            />
                            {stage.chipLabel}
                          </span>
                        </td>
                        <td className="text-xs text-slate-700">{branchName}</td>
                        <td>
                          <div className="max-w-[180px] truncate text-xs font-medium text-slate-800">
                            {patient.concern || '—'}
                          </div>
                          {Number(patient.dealValue) > 0 ? (
                            <div className="text-[11px] text-slate-500">
                              {money(patient.dealValue)}
                            </div>
                          ) : null}
                        </td>
                        <td>
                          {patient.doNotCall ? (
                            <span className="co-chip co-c-r">
                              <BellOff className="h-3 w-3" /> DND
                            </span>
                          ) : (
                            <span className="co-chip co-c-g">
                              <ShieldCheck className="h-3 w-3" /> Active
                            </span>
                          )}
                        </td>
                        <td className="co-xs co-mut whitespace-nowrap">
                          {dateLabel(patient.createdAt)}
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              className="co-btn co-btn-sm co-btn-ghost"
                              style={{ padding: '0 8px' }}
                              onClick={() => startEdit(patient)}
                              title="Edit patient details"
                            >
                              <Pencil className="h-3.5 w-3.5" /> Edit
                            </button>
                            <button
                              type="button"
                              className="co-btn co-btn-sm co-btn-ghost"
                              style={{ padding: '0 8px' }}
                              onClick={() => setOpenPatientId(patient.id)}
                            >
                              Open <ArrowUpRight className="h-3.5 w-3.5" />
                            </button>
                            <Link
                              href={`/leads/${patient.id}`}
                              className="co-btn co-btn-sm co-btn-ghost"
                              style={{ padding: '0 8px' }}
                              title="Open Full CRM Profile"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </Link>
                            {canDelete ? (
                              <button
                                type="button"
                                className="co-btn co-btn-sm co-btn-ghost text-red-600"
                                style={{ padding: '0 8px' }}
                                onClick={() => setDeleteTarget(patient)}
                                title="Delete patient"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F3D9E5] px-4 py-3 text-xs text-slate-500">
              <span>
                Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} of{' '}
                {total.toLocaleString()} patients
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="co-btn co-btn-sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Prev
                </button>
                <span className="px-2 font-semibold text-slate-700">
                  Page {page} of {totalPages}
                </span>
                <button
                  type="button"
                  className="co-btn co-btn-sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </Card>

      {openPatientId !== null ? (
        <PatientDrawer
          contactId={openPatientId}
          onClose={() => setOpenPatientId(null)}
          onEditClick={(pat) => startEdit(pat)}
          onDeleteClick={(pat) => setDeleteTarget(pat)}
          canDelete={canDelete}
        />
      ) : null}

      <CreateLeadModal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        defaultContactType="patient"
        onCreated={(created) => setOpenPatientId(created.id)}
      />

      {editForm ? (
        <Modal
          title="Edit Patient Details"
          subtitle="Update contact info, treatment concern, and clinic branch"
          onClose={() => setEditForm(null)}
          width={520}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (
                !editForm.firstName.trim() &&
                !editForm.lastName.trim() &&
                !editForm.phone.trim()
              ) {
                toast.error('Provide at least a name or phone number');
                return;
              }
              updatePatientMutation.mutate(editForm);
            }}
            className="space-y-4"
          >
            <div className="co-form-grid">
              <div className="co-field">
                <label className="co-label">First Name *</label>
                <input
                  className="co-input"
                  required
                  value={editForm.firstName}
                  onChange={(e) =>
                    setEditForm((prev) => (prev ? { ...prev, firstName: e.target.value } : prev))
                  }
                />
              </div>
              <div className="co-field">
                <label className="co-label">Last Name</label>
                <input
                  className="co-input"
                  value={editForm.lastName}
                  onChange={(e) =>
                    setEditForm((prev) => (prev ? { ...prev, lastName: e.target.value } : prev))
                  }
                />
              </div>
              <div className="co-field">
                <label className="co-label">Phone Number</label>
                <input
                  className="co-input"
                  value={editForm.phone}
                  onChange={(e) =>
                    setEditForm((prev) => (prev ? { ...prev, phone: e.target.value } : prev))
                  }
                />
              </div>
              <div className="co-field">
                <label className="co-label">Email</label>
                <input
                  type="email"
                  className="co-input"
                  value={editForm.email}
                  onChange={(e) =>
                    setEditForm((prev) => (prev ? { ...prev, email: e.target.value } : prev))
                  }
                />
              </div>
              <div className="co-field">
                <label className="co-label">Treatment / Concern</label>
                <input
                  className="co-input"
                  value={editForm.concern}
                  onChange={(e) =>
                    setEditForm((prev) => (prev ? { ...prev, concern: e.target.value } : prev))
                  }
                />
              </div>
              <div className="co-field">
                <label className="co-label">Clinic Branch</label>
                <select
                  className="co-input"
                  value={editForm.branchId}
                  onChange={(e) =>
                    setEditForm((prev) => (prev ? { ...prev, branchId: e.target.value } : prev))
                  }
                >
                  <option value="">Unassigned</option>
                  {branches.map((b) => (
                    <option key={b.id} value={String(b.id)}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                className="co-btn"
                onClick={() => setEditForm(null)}
                disabled={updatePatientMutation.isPending}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="co-btn co-btn-primary"
                disabled={updatePatientMutation.isPending}
              >
                {updatePatientMutation.isPending ? 'Saving…' : 'Save Patient'}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          title="Delete Patient"
          description={`Permanently delete ${contactDisplayName(deleteTarget)} and all their associated appointment bookings, clinical notes, and treatment packages?`}
          confirmLabel="Delete Patient"
          loading={deletePatientMutation.isPending}
          onConfirm={() => deletePatientMutation.mutate(deleteTarget.id)}
          onCancel={() => setDeleteTarget(null)}
        />
      ) : null}
    </div>
  );
}
