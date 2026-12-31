'use client';

import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Package, Plus, RefreshCw, StickyNote } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, StatusChip } from '@/components/common';
import { apiClient } from '@/lib/api-client';
import { datetimeLabel, money } from '@/lib/utils';
import type { ClinicNoteDto, ClinicPackageDto } from './types';

interface ClinicNotesTimelineProps {
  contactId: number;
  notes: ClinicNoteDto[];
}

export function ClinicNotesTimeline({ contactId, notes }: ClinicNotesTimelineProps) {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState('note');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');

  const addNote = useMutation({
    mutationFn: () =>
      apiClient.post<ClinicNoteDto>(`/contacts/${contactId}/notes`, {
        kind,
        title: title.trim() || null,
        body: body.trim(),
      }),
    onSuccess: () => {
      setTitle('');
      setBody('');
      toast.success('Clinical note added to timeline');
      void queryClient.invalidateQueries({ queryKey: ['contact', contactId] });
      void queryClient.invalidateQueries({ queryKey: ['clinic'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to add note');
    },
  });

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!body.trim()) {
            toast.error('Please enter note details');
            return;
          }
          addNote.mutate();
        }}
        className="space-y-3 rounded-xl border border-[#F3D9E5] bg-[#FFF9FC] p-3.5"
      >
        <div className="co-form-grid" style={{ gridTemplateColumns: '130px minmax(0, 1fr)' }}>
          <div className="co-field">
            <label className="co-label" htmlFor={`note-kind-${contactId}`}>
              Type
            </label>
            <select
              id={`note-kind-${contactId}`}
              className="co-input"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              <option value="note">Note</option>
              <option value="call">Call</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="consult">Consult</option>
            </select>
          </div>
          <div className="co-field">
            <label className="co-label" htmlFor={`note-title-${contactId}`}>
              Title (Optional)
            </label>
            <input
              id={`note-title-${contactId}`}
              className="co-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Short summary…"
            />
          </div>
        </div>

        <div className="co-field">
          <label className="co-label" htmlFor={`note-body-${contactId}`}>
            Details *
          </label>
          <textarea
            id={`note-body-${contactId}`}
            rows={2}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Record discussion, follow-up plan, or clinical observation…"
          />
        </div>

        <button
          type="submit"
          className="co-btn co-btn-primary co-btn-sm"
          disabled={addNote.isPending || !body.trim()}
        >
          {addNote.isPending ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Plus className="h-3.5 w-3.5" />
          )}
          Add to timeline
        </button>
      </form>

      {notes.length === 0 ? (
        <EmptyState title="No clinical or CRM notes yet">
          <p className="co-xs co-mut mt-1">
            Add a note above to build this contact&apos;s consultation timeline.
          </p>
        </EmptyState>
      ) : (
        <div className="co-list">
          {notes.map((n) => (
            <div key={n.id} className="co-list-item">
              <span
                className={`co-dot ${n.kind === 'consult' ? 'ok' : n.kind === 'call' ? 'warn' : ''}`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF2F8] px-2 py-0.5 text-[10.5px] font-bold uppercase text-[#A4285E]">
                      <StickyNote className="h-2.5 w-2.5" />
                      {n.kind}
                    </span>
                    {n.title ? (
                      <span className="text-[13px] font-semibold text-slate-900">{n.title}</span>
                    ) : null}
                  </div>
                  <span className="text-[11px] text-slate-400">{datetimeLabel(n.createdAt)}</span>
                </div>
                {n.body ? (
                  <p className="mt-1 whitespace-pre-wrap text-[12.5px] leading-relaxed text-slate-700">
                    {n.body}
                  </p>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface TreatmentPackagesSectionProps {
  contactId: number;
  packages: ClinicPackageDto[];
}

export function TreatmentPackagesSection({ contactId, packages }: TreatmentPackagesSectionProps) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [totalSessions, setTotalSessions] = useState('6');
  const [amount, setAmount] = useState('');
  const [paidAmount, setPaidAmount] = useState('');
  const [redeemingId, setRedeemingId] = useState<number | null>(null);

  const createPackage = useMutation({
    mutationFn: () =>
      apiClient.post<ClinicPackageDto>(`/contacts/${contactId}/packages`, {
        name: name.trim(),
        totalSessions: Math.max(1, Number(totalSessions) || 1),
        amount: amount.trim() ? Number(amount) : 0,
        paidAmount: paidAmount.trim() ? Number(paidAmount) : 0,
      }),
    onSuccess: () => {
      setName('');
      setTotalSessions('6');
      setAmount('');
      setPaidAmount('');
      toast.success('Treatment package added');
      void queryClient.invalidateQueries({ queryKey: ['contact', contactId] });
      void queryClient.invalidateQueries({ queryKey: ['clinic'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to create treatment package');
    },
  });

  const useSession = useMutation({
    mutationFn: async (packageId: number) => {
      setRedeemingId(packageId);
      return apiClient.post<ClinicPackageDto>(`/packages/${packageId}/use`, {
        sessions: 1,
      });
    },
    onSuccess: (pkg) => {
      toast.success(
        pkg.status === 'completed'
          ? `${pkg.name} completed (${pkg.usedSessions}/${pkg.totalSessions} sessions)`
          : `Session recorded (${pkg.usedSessions}/${pkg.totalSessions} used)`,
      );
      void queryClient.invalidateQueries({ queryKey: ['contact', contactId] });
      void queryClient.invalidateQueries({ queryKey: ['clinic'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Could not redeem session');
    },
    onSettled: () => {
      setRedeemingId(null);
    },
  });

  return (
    <div className="space-y-4">
      {packages.length === 0 ? (
        <EmptyState title="No treatment packages yet">
          <p className="co-xs co-mut mt-1">
            Add a multi-session treatment package below to track sittings and payments.
          </p>
        </EmptyState>
      ) : (
        <div className="co-list">
          {packages.map((pkg) => {
            const pct =
              pkg.totalSessions > 0
                ? Math.round((pkg.usedSessions / pkg.totalSessions) * 100)
                : 0;
            const exhausted = pkg.usedSessions >= pkg.totalSessions || pkg.status === 'completed';
            const isBusy = useSession.isPending && redeemingId === pkg.id;

            return (
              <div
                key={pkg.id}
                className="co-list-item flex-col items-stretch gap-2"
                style={{ flexDirection: 'column', alignItems: 'stretch' }}
              >
                <div className="co-spread">
                  <span className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-slate-900">
                    <Package className="h-3.5 w-3.5 text-[#A4285E]" />
                    {pkg.name}
                  </span>
                  <StatusChip status={pkg.status} />
                </div>

                <div className="co-xs co-mut">
                  {pkg.usedSessions}/{pkg.totalSessions} sessions used · {money(pkg.paidAmount)} paid
                  of {money(pkg.amount)}
                </div>

                <div className="co-bar-track h-2">
                  <div className="co-bar-fill" style={{ width: `${Math.max(3, pct)}%` }} />
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-400">
                    {Math.max(0, pkg.totalSessions - pkg.usedSessions)} session(s) remaining
                  </span>
                  <button
                    type="button"
                    className="co-btn co-btn-sm"
                    disabled={exhausted || pkg.status === 'cancelled' || isBusy}
                    onClick={() => useSession.mutate(pkg.id)}
                  >
                    {isBusy ? (
                      <RefreshCw className="h-3 w-3 animate-spin" />
                    ) : (
                      <Check className="h-3 w-3" />
                    )}
                    {exhausted ? 'All sessions used' : '+1 Session Used'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) {
            toast.error('Enter a package name');
            return;
          }
          createPackage.mutate();
        }}
        className="rounded-xl border border-[#F3D9E5] bg-[#FFF9FC] p-3.5"
      >
        <div className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-600">
          Add Treatment Package
        </div>
        <div className="co-form-grid">
          <div className="co-field co-span-2">
            <label className="co-label" htmlFor={`pkg-name-${contactId}`}>
              Package Name *
            </label>
            <input
              id={`pkg-name-${contactId}`}
              className="co-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Full Body Laser – 6 Sittings"
            />
          </div>
          <div className="co-field">
            <label className="co-label" htmlFor={`pkg-sessions-${contactId}`}>
              Total Sessions
            </label>
            <input
              id={`pkg-sessions-${contactId}`}
              type="number"
              min={1}
              max={1000}
              className="co-input"
              value={totalSessions}
              onChange={(e) => setTotalSessions(e.target.value)}
            />
          </div>
          <div className="co-field">
            <label className="co-label" htmlFor={`pkg-amount-${contactId}`}>
              Package Value (₹)
            </label>
            <input
              id={`pkg-amount-${contactId}`}
              type="number"
              min={0}
              step="0.01"
              className="co-input"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
            />
          </div>
          <div className="co-field">
            <label className="co-label" htmlFor={`pkg-paid-${contactId}`}>
              Paid Amount (₹)
            </label>
            <input
              id={`pkg-paid-${contactId}`}
              type="number"
              min={0}
              step="0.01"
              className="co-input"
              value={paidAmount}
              onChange={(e) => setPaidAmount(e.target.value)}
              placeholder="0"
            />
          </div>
          <div className="co-field justify-end">
            <button
              type="submit"
              className="co-btn co-btn-primary co-btn-sm"
              disabled={createPackage.isPending || !name.trim()}
            >
              {createPackage.isPending ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              Add Package
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
