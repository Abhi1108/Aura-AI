'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, ListPlus, Plus, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import {
  Avatar,
  Card,
  CardHead,
  ConfirmDialog,
  EmptyState,
  Modal,
  Spinner,
} from '@/components/common';
import { apiClient } from '@/lib/api-client';
import { dateLabel } from '@/lib/utils';
import {
  contactDisplayName,
  formatPhoneDisplay,
  getStageChipStyle,
  isPlaceholderEmail,
  type ContactListDetailDto,
  type ContactListSummaryDto,
} from './types';

export function ContactListsPanel() {
  const queryClient = useQueryClient();
  const [selectedListId, setSelectedListId] = useState<number | null>(null);
  const [newListName, setNewListName] = useState('');
  const [newListDesc, setNewListDesc] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ContactListSummaryDto | null>(null);

  const listsQuery = useQuery({
    queryKey: ['contact-lists'],
    staleTime: 30_000,
    queryFn: () => apiClient.get<ContactListSummaryDto[]>('/contact-lists?page=1&limit=100'),
  });

  const detailQuery = useQuery({
    queryKey: ['contact-list', selectedListId],
    enabled: selectedListId !== null,
    staleTime: 30_000,
    queryFn: () => apiClient.get<ContactListDetailDto>(`/contact-lists/${selectedListId}`),
  });

  const createList = useMutation({
    mutationFn: () =>
      apiClient.post<ContactListSummaryDto>('/contact-lists', {
        name: newListName.trim(),
        description: newListDesc.trim() || null,
      }),
    onSuccess: (created) => {
      toast.success(`List "${created.name}" created`);
      setNewListName('');
      setNewListDesc('');
      setShowCreate(false);
      setSelectedListId(created.id);
      void queryClient.invalidateQueries({ queryKey: ['contact-lists'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to create contact list');
    },
  });

  const deleteList = useMutation({
    mutationFn: (listId: number) => apiClient.delete(`/contact-lists/${listId}`),
    onSuccess: (_res, listId) => {
      toast.success('Contact list deleted');
      if (selectedListId === listId) setSelectedListId(null);
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['contact-lists'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to delete contact list');
    },
  });

  const removeMember = useMutation({
    mutationFn: ({ listId, contactId }: { listId: number; contactId: number }) =>
      apiClient.delete(`/contact-lists/${listId}/items/${contactId}`),
    onSuccess: (_res, vars) => {
      toast.success('Contact removed from list');
      void queryClient.invalidateQueries({ queryKey: ['contact-list', vars.listId] });
      void queryClient.invalidateQueries({ queryKey: ['contact-lists'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to remove contact');
    },
  });

  const lists = listsQuery.data ?? [];
  const activeDetail = detailQuery.data;

  return (
    <div className="grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
      <Card>
        <CardHead title="Contact Lists" hint={`${lists.length} saved segment(s)`}>
          <button
            type="button"
            className="co-btn co-btn-primary co-btn-sm"
            onClick={() => setShowCreate(true)}
          >
            <Plus className="h-3.5 w-3.5" />
            New List
          </button>
        </CardHead>

        {listsQuery.isLoading ? (
          <Spinner label="Loading contact lists…" />
        ) : listsQuery.isError ? (
          <EmptyState title="Unable to load contact lists">
            <p className="co-xs co-mut mt-1">
              {listsQuery.error instanceof Error ? listsQuery.error.message : 'Request failed'}
            </p>
          </EmptyState>
        ) : lists.length === 0 ? (
          <EmptyState title="No contact lists yet">
            <p className="co-xs co-mut mt-1">
              Select leads in the directory or create a list to group contacts for campaigns.
            </p>
          </EmptyState>
        ) : (
          <div className="space-y-2">
            {lists.map((list) => {
              const active = selectedListId === list.id;
              return (
                <div
                  key={list.id}
                  onClick={() => setSelectedListId(list.id)}
                  className={`flex cursor-pointer items-start justify-between gap-2 rounded-xl border p-3 transition-colors ${
                    active
                      ? 'border-[#A4285E] bg-[#FDF3F8]'
                      : 'border-[#F3D9E5] bg-white hover:bg-[#FFF9FC]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold text-slate-900">
                      {list.name}
                    </div>
                    {list.description ? (
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">
                        {list.description}
                      </div>
                    ) : null}
                    <div className="mt-1.5 flex items-center gap-2 text-[11px] text-slate-500">
                      <span className="co-chip co-c-p">
                        <Users className="h-3 w-3" />
                        {list.itemCount} contact{list.itemCount === 1 ? '' : 's'}
                      </span>
                      <span>{dateLabel(list.createdAt)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteTarget(list);
                    }}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    title="Delete list"
                    aria-label={`Delete ${list.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card flush>
        {selectedListId === null ? (
          <div className="p-6">
            <EmptyState title="Select a contact list">
              <p className="co-xs co-mut mt-1">
                Choose a list on the left to view its contacts, or create a new segment.
              </p>
            </EmptyState>
          </div>
        ) : detailQuery.isLoading ? (
          <div className="p-6">
            <Spinner label="Loading list members…" />
          </div>
        ) : detailQuery.isError || !activeDetail ? (
          <div className="p-6">
            <EmptyState title="Could not load list details">
              <p className="co-xs co-mut mt-1">
                {detailQuery.error instanceof Error ? detailQuery.error.message : 'Not found'}
              </p>
            </EmptyState>
          </div>
        ) : (
          <>
            <div className="p-4 pb-0">
              <CardHead
                title={activeDetail.name}
                hint={
                  activeDetail.description ||
                  `${activeDetail.itemCount} contact(s) in this list`
                }
              />
            </div>

            {activeDetail.items.length === 0 ? (
              <div className="p-6">
                <EmptyState title="This list has no contacts yet">
                  <p className="co-xs co-mut mt-1">
                    Select contacts from the All Contacts tab and click &ldquo;Save to List&rdquo;.
                  </p>
                </EmptyState>
              </div>
            ) : (
              <div className="co-table-wrap">
                <table className="co-table">
                  <thead>
                    <tr>
                      <th>Contact</th>
                      <th>Phone</th>
                      <th>Stage</th>
                      <th>Type</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeDetail.items.map((c) => {
                      const stageStyle = getStageChipStyle(c.pipelineStage);
                      return (
                        <tr key={c.id}>
                          <td>
                            <div className="co-row">
                              <Avatar first={c.firstName} last={c.lastName} />
                              <div className="min-w-0">
                                <Link
                                  href={`/leads/${c.id}`}
                                  className="co-strong hover:text-[#A4285E]"
                                >
                                  {contactDisplayName(c)}
                                </Link>
                                <div className="co-xs co-mut">
                                  {!isPlaceholderEmail(c.email)
                                    ? c.email
                                    : formatPhoneDisplay(c.phone) || '—'}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td>{formatPhoneDisplay(c.phone) || '—'}</td>
                          <td>
                            <span
                              className="co-chip"
                              style={{
                                background: stageStyle.bg,
                                color: stageStyle.color,
                                border: `1px solid ${stageStyle.border}`,
                              }}
                            >
                              {c.pipelineStage}
                            </span>
                          </td>
                          <td>
                            <span className="co-chip co-c-n capitalize">{c.contactType}</span>
                          </td>
                          <td className="text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <Link
                                href={`/leads/${c.id}`}
                                className="co-btn co-btn-sm co-btn-ghost"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                                Open
                              </Link>
                              <button
                                type="button"
                                onClick={() =>
                                  removeMember.mutate({
                                    listId: activeDetail.id,
                                    contactId: c.id,
                                  })
                                }
                                className="co-btn co-btn-sm co-btn-ghost text-red-600"
                                title="Remove from list"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Card>

      {showCreate ? (
        <Modal
          title="Create Contact List"
          subtitle="Organize leads & patients into targeted segments"
          onClose={() => setShowCreate(false)}
          width={460}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newListName.trim()) {
                toast.error('Enter a list name');
                return;
              }
              createList.mutate();
            }}
            className="space-y-4"
          >
            <div className="co-field">
              <label className="co-label" htmlFor="new-list-name">
                List Name *
              </label>
              <input
                id="new-list-name"
                className="co-input"
                value={newListName}
                onChange={(e) => setNewListName(e.target.value)}
                placeholder="e.g. Laser Summer Campaign"
                autoFocus
              />
            </div>
            <div className="co-field">
              <label className="co-label" htmlFor="new-list-desc">
                Description
              </label>
              <textarea
                id="new-list-desc"
                rows={2}
                value={newListDesc}
                onChange={(e) => setNewListDesc(e.target.value)}
                placeholder="Optional segment description…"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="co-btn"
                onClick={() => setShowCreate(false)}
                disabled={createList.isPending}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="co-btn co-btn-primary"
                disabled={createList.isPending || !newListName.trim()}
              >
                {createList.isPending ? 'Creating…' : 'Create List'}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          title="Delete Contact List"
          description={`Delete "${deleteTarget.name}"? Contacts in this list will remain in your CRM.`}
          confirmLabel="Delete List"
          loading={deleteList.isPending}
          onConfirm={() => deleteList.mutate(deleteTarget.id)}
          onCancel={() => setDeleteTarget(null)}
        />
      ) : null}
    </div>
  );
}

interface SaveToListModalProps {
  selectedIds: number[];
  onClose: () => void;
  onSuccess?: () => void;
}

export function SaveToListModal({ selectedIds, onClose, onSuccess }: SaveToListModalProps) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [targetListId, setTargetListId] = useState('');
  const [listName, setListName] = useState('');

  const listsQuery = useQuery({
    queryKey: ['contact-lists'],
    staleTime: 30_000,
    queryFn: () => apiClient.get<ContactListSummaryDto[]>('/contact-lists?page=1&limit=100'),
  });

  const lists = listsQuery.data ?? [];

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (mode === 'new') {
        return apiClient.post<ContactListSummaryDto>('/contact-lists', {
          name: listName.trim(),
          contactIds: selectedIds,
        });
      }
      return apiClient.post<{ listId: number; addedCount: number; totalItems: number }>(
        `/contact-lists/${targetListId}/items`,
        { contactIds: selectedIds },
      );
    },
    onSuccess: () => {
      toast.success(`Saved ${selectedIds.length} contact(s) to list`);
      void queryClient.invalidateQueries({ queryKey: ['contact-lists'] });
      void queryClient.invalidateQueries({ queryKey: ['contact-list'] });
      onSuccess?.();
      onClose();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to save contacts to list');
    },
  });

  return (
    <Modal
      title="Save Contacts to List"
      subtitle={`Adding ${selectedIds.length} selected contact(s)`}
      onClose={onClose}
      width={460}
    >
      <div className="space-y-4">
        <div className="co-tabs">
          <button
            type="button"
            className={`co-tab ${mode === 'existing' ? 'on' : ''}`}
            onClick={() => setMode('existing')}
          >
            Existing List
          </button>
          <button
            type="button"
            className={`co-tab ${mode === 'new' ? 'on' : ''}`}
            onClick={() => setMode('new')}
          >
            Create New List
          </button>
        </div>

        {mode === 'existing' ? (
          listsQuery.isLoading ? (
            <Spinner label="Loading lists…" />
          ) : lists.length === 0 ? (
            <EmptyState title="No existing lists">
              <p className="co-xs co-mut mt-1">Switch to &ldquo;Create New List&rdquo; above.</p>
            </EmptyState>
          ) : (
            <div className="co-field">
              <label className="co-label" htmlFor="save-target-list">
                Select List *
              </label>
              <select
                id="save-target-list"
                className="co-input"
                value={targetListId}
                onChange={(e) => setTargetListId(e.target.value)}
              >
                <option value="">Choose a contact list…</option>
                {lists.map((l) => (
                  <option key={l.id} value={String(l.id)}>
                    {l.name} ({l.itemCount})
                  </option>
                ))}
              </select>
            </div>
          )
        ) : (
          <div className="co-field">
            <label className="co-label" htmlFor="save-new-list-name">
              New List Name *
            </label>
            <input
              id="save-new-list-name"
              className="co-input"
              value={listName}
              onChange={(e) => setListName(e.target.value)}
              placeholder="e.g. Qualified Hydrafacial Leads"
              autoFocus
            />
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            className="co-btn"
            onClick={onClose}
            disabled={saveMutation.isPending}
          >
            Cancel
          </button>
          <button
            type="button"
            className="co-btn co-btn-primary"
            disabled={
              saveMutation.isPending ||
              (mode === 'existing' ? !targetListId : !listName.trim())
            }
            onClick={() => saveMutation.mutate()}
          >
            <ListPlus className="h-4 w-4" />
            {saveMutation.isPending ? 'Saving…' : 'Save to List'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
