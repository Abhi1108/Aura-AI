import {
  and,
  appointments,
  branches,
  clinicNotes,
  clinicPackages,
  clinicVisits,
  contactConsents,
  contactListItems,
  contactLists,
  contacts,
  count,
  desc,
  eq,
  inArray,
  or,
  sql,
  users,
  type Appointment,
  type AuraDatabase,
  type ClinicNote,
  type ClinicPackage,
  type ClinicVisit,
  type Contact,
  type ContactConsent,
  type ContactList,
} from '@aura/db';
import type { PaginationQuery } from '@aura/shared';
import { recordSecurityAudit } from '../../lib/audit';
import type { AuthActor } from '../../middleware/auth';
import { AppError } from '../../plugins/error-handler';
import {
  ensureConsentRecord,
  normalizeEmail,
  normalizePhoneE164,
} from '../consent/service';
import type {
  AddContactListItemsBody,
  BulkUpdateContactsBody,
  ConvertToPatientBody,
  CreateClinicNoteBody,
  CreateClinicPackageBody,
  CreateContactBody,
  CreateContactListBody,
  ListContactsQuery,
  UpdateContactBody,
  UsePackageSessionBody,
} from './schema';

export interface ContactDetailDto extends Contact {
  clinicNotes: ClinicNote[];
  clinicPackages: ClinicPackage[];
  appointments: Appointment[];
  clinicVisits: ClinicVisit[];
  consent: ContactConsent | null;
}

export interface ContactWithConsentDto extends Contact {
  consent: ContactConsent | null;
}

export interface ContactListSummaryDto extends ContactList {
  itemCount: number;
}

export interface ContactListDetailDto extends ContactListSummaryDto {
  items: Contact[];
}

function toMoneyString(value: number | string | undefined, fallback = '0.00'): string {
  if (value === undefined) return fallback;
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return num.toFixed(2);
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&').toLowerCase();
}

async function assertBranchInOrg(
  db: AuraDatabase,
  organizationId: number,
  branchId: number | null | undefined,
): Promise<void> {
  if (branchId === null || branchId === undefined) return;
  const [branch] = await db
    .select({ id: branches.id })
    .from(branches)
    .where(and(eq(branches.id, branchId), eq(branches.organizationId, organizationId)))
    .limit(1);
  if (!branch) {
    throw new AppError(400, 'INVALID_BRANCH', 'Branch does not belong to this organization');
  }
}

async function assertUserInOrg(
  db: AuraDatabase,
  organizationId: number,
  userId: number | null | undefined,
): Promise<void> {
  if (userId === null || userId === undefined) return;
  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, userId), eq(users.organizationId, organizationId)))
    .limit(1);
  if (!user) {
    throw new AppError(400, 'INVALID_ASSIGNED_USER', 'User does not belong to this organization');
  }
}

async function getContactOrThrow(
  db: AuraDatabase,
  organizationId: number,
  contactId: number,
): Promise<Contact> {
  const [contact] = await db
    .select()
    .from(contacts)
    .where(and(eq(contacts.id, contactId), eq(contacts.organizationId, organizationId)))
    .limit(1);

  if (!contact) {
    throw new AppError(404, 'CONTACT_NOT_FOUND', 'Contact not found');
  }
  return contact;
}

async function findConsentForContact(
  db: AuraDatabase,
  organizationId: number,
  contact: Pick<Contact, 'email' | 'phoneE164'>,
): Promise<ContactConsent | null> {
  const email = normalizeEmail(contact.email);
  const phoneE164 = normalizePhoneE164(contact.phoneE164);

  const filters = [];
  if (email) filters.push(eq(contactConsents.email, email));
  if (phoneE164) filters.push(eq(contactConsents.phoneE164, phoneE164));

  if (filters.length === 0) return null;

  const [consent] = await db
    .select()
    .from(contactConsents)
    .where(
      and(
        eq(contactConsents.organizationId, organizationId),
        filters.length === 1 ? filters[0]! : or(...filters)!,
      ),
    )
    .limit(1);

  return consent ?? null;
}

/** Lists contacts inside the organization with filtering and pagination. */
export async function listContacts(
  db: AuraDatabase,
  organizationId: number,
  query: ListContactsQuery,
): Promise<{ items: Contact[]; total: number }> {
  const conditions = [eq(contacts.organizationId, organizationId)];

  if (query.contactType) {
    conditions.push(eq(contacts.contactType, query.contactType));
  }
  if (query.branchId) {
    conditions.push(eq(contacts.branchId, query.branchId));
  }
  if (query.pipelineStage) {
    conditions.push(eq(contacts.pipelineStage, query.pipelineStage));
  }
  if (query.status) {
    conditions.push(eq(contacts.status, query.status));
  }
  if (query.search) {
    const pattern = `%${escapeLikePattern(query.search)}%`;
    conditions.push(
      or(
        sql`LOWER(${contacts.firstName}) LIKE ${pattern}`,
        sql`LOWER(${contacts.lastName}) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${contacts.email}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${contacts.phone}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${contacts.phoneE164}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${contacts.company}, '')) LIKE ${pattern}`,
        sql`LOWER(COALESCE(${contacts.concern}, '')) LIKE ${pattern}`,
      )!,
    );
  }

  const whereClause = and(...conditions);
  const offset = (query.page - 1) * query.limit;

  const [totalRow, items] = await Promise.all([
    db.select({ total: count() }).from(contacts).where(whereClause),
    db
      .select()
      .from(contacts)
      .where(whereClause)
      .orderBy(desc(contacts.createdAt), desc(contacts.id))
      .limit(query.limit)
      .offset(offset),
  ]);

  return {
    items,
    total: totalRow[0]?.total ?? 0,
  };
}

/** Retrieves a contact along with clinic notes, packages, appointments, visits, and consent status. */
export async function getContactDetail(
  db: AuraDatabase,
  organizationId: number,
  contactId: number,
): Promise<ContactDetailDto> {
  const contact = await getContactOrThrow(db, organizationId, contactId);

  const [notesList, packagesList, appointmentsList, visitsList, consent] = await Promise.all([
    db
      .select()
      .from(clinicNotes)
      .where(and(eq(clinicNotes.organizationId, organizationId), eq(clinicNotes.contactId, contactId)))
      .orderBy(desc(clinicNotes.createdAt), desc(clinicNotes.id)),
    db
      .select()
      .from(clinicPackages)
      .where(
        and(eq(clinicPackages.organizationId, organizationId), eq(clinicPackages.contactId, contactId)),
      )
      .orderBy(desc(clinicPackages.createdAt), desc(clinicPackages.id)),
    db
      .select()
      .from(appointments)
      .where(
        and(eq(appointments.organizationId, organizationId), eq(appointments.contactId, contactId)),
      )
      .orderBy(desc(appointments.startsAt), desc(appointments.id)),
    db
      .select()
      .from(clinicVisits)
      .where(
        and(eq(clinicVisits.organizationId, organizationId), eq(clinicVisits.contactId, contactId)),
      )
      .orderBy(desc(clinicVisits.visitDate), desc(clinicVisits.id)),
    findConsentForContact(db, organizationId, contact),
  ]);

  return {
    ...contact,
    clinicNotes: notesList,
    clinicPackages: packagesList,
    appointments: appointmentsList,
    clinicVisits: visitsList,
    consent,
  };
}

/** Creates a contact with normalized E.164 phone and ensures a corresponding consent registry row. */
export async function createContact(
  db: AuraDatabase,
  organizationId: number,
  input: CreateContactBody,
): Promise<ContactWithConsentDto> {
  await assertBranchInOrg(db, organizationId, input.branchId);
  await assertUserInOrg(db, organizationId, input.assignedUserId);

  const normalizedEmail = normalizeEmail(input.email);
  const normalizedPhoneE164 = normalizePhoneE164(input.phoneE164 ?? input.phone ?? input.whatsapp);
  const phoneDisplay = input.phone ?? normalizedPhoneE164 ?? null;

  const [inserted] = await db
    .insert(contacts)
    .values({
      organizationId,
      branchId: input.branchId ?? null,
      assignedUserId: input.assignedUserId ?? null,
      contactType: input.contactType,
      firstName: input.firstName,
      lastName: input.lastName,
      nameOriginal: input.nameOriginal ?? null,
      nameEnglish: input.nameEnglish ?? null,
      email: normalizedEmail,
      phone: phoneDisplay,
      phoneE164: normalizedPhoneE164,
      whatsapp: input.whatsapp ?? normalizedPhoneE164 ?? null,
      company: input.company ?? null,
      designation: input.designation ?? null,
      website: input.website ?? null,
      industry: input.industry ?? null,
      city: input.city ?? null,
      country: input.country,
      status: input.status,
      pipelineStage: input.pipelineStage,
      dealValue: toMoneyString(input.dealValue),
      source: input.source ?? null,
      concern: input.concern ?? null,
      campaignId: input.campaignId ?? null,
      campaignName: input.campaignName ?? null,
      doNotCall: input.doNotCall,
      notes: input.notes ?? null,
    })
    .$returningId();

  const created = await getContactOrThrow(db, organizationId, inserted!.id);
  const consent = await ensureConsentRecord(db, organizationId, {
    email: created.email,
    phoneE164: created.phoneE164,
    source: created.source ?? 'crm',
    voiceOptIn: !created.doNotCall,
  });

  return {
    ...created,
    consent,
  };
}

/** Updates a contact inside the organization and keeps normalized identifiers/consent in sync. */
export async function updateContact(
  db: AuraDatabase,
  organizationId: number,
  contactId: number,
  input: UpdateContactBody,
): Promise<Contact> {
  const existing = await getContactOrThrow(db, organizationId, contactId);

  if (input.branchId !== undefined) {
    await assertBranchInOrg(db, organizationId, input.branchId);
  }
  if (input.assignedUserId !== undefined) {
    await assertUserInOrg(db, organizationId, input.assignedUserId);
  }

  const patch: Partial<typeof contacts.$inferInsert> = {};

  if (input.branchId !== undefined) patch.branchId = input.branchId;
  if (input.assignedUserId !== undefined) patch.assignedUserId = input.assignedUserId;
  if (input.contactType !== undefined) patch.contactType = input.contactType;
  if (input.firstName !== undefined) patch.firstName = input.firstName;
  if (input.lastName !== undefined) patch.lastName = input.lastName;
  if (input.nameOriginal !== undefined) patch.nameOriginal = input.nameOriginal;
  if (input.nameEnglish !== undefined) patch.nameEnglish = input.nameEnglish;
  if (input.email !== undefined) patch.email = normalizeEmail(input.email);
  if (input.phone !== undefined) patch.phone = input.phone;
  if (input.whatsapp !== undefined) patch.whatsapp = input.whatsapp;
  if (input.company !== undefined) patch.company = input.company;
  if (input.designation !== undefined) patch.designation = input.designation;
  if (input.website !== undefined) patch.website = input.website;
  if (input.industry !== undefined) patch.industry = input.industry;
  if (input.city !== undefined) patch.city = input.city;
  if (input.country !== undefined) patch.country = input.country;
  if (input.status !== undefined) patch.status = input.status;
  if (input.pipelineStage !== undefined) patch.pipelineStage = input.pipelineStage;
  if (input.dealValue !== undefined) patch.dealValue = toMoneyString(input.dealValue);
  if (input.source !== undefined) patch.source = input.source;
  if (input.concern !== undefined) patch.concern = input.concern;
  if (input.campaignId !== undefined) patch.campaignId = input.campaignId;
  if (input.campaignName !== undefined) patch.campaignName = input.campaignName;
  if (input.doNotCall !== undefined) patch.doNotCall = input.doNotCall;
  if (input.notes !== undefined) patch.notes = input.notes;

  if (input.phoneE164 !== undefined || input.phone !== undefined) {
    const rawPhone = input.phoneE164 ?? input.phone;
    patch.phoneE164 = normalizePhoneE164(rawPhone);
    if (input.phone === undefined && patch.phoneE164) {
      patch.phone = patch.phoneE164;
    }
  }

  if (Object.keys(patch).length > 0) {
    await db
      .update(contacts)
      .set(patch)
      .where(and(eq(contacts.id, contactId), eq(contacts.organizationId, organizationId)));
  }

  const updated = await getContactOrThrow(db, organizationId, contactId);
  const nextEmail = updated.email ?? existing.email;
  const nextPhone = updated.phoneE164 ?? existing.phoneE164;
  if (nextEmail || nextPhone) {
    await ensureConsentRecord(db, organizationId, {
      email: nextEmail,
      phoneE164: nextPhone,
      source: updated.source ?? 'crm',
      voiceOptIn: !updated.doNotCall,
    });
  }

  return updated;
}

/** Deletes a contact inside the organization and writes a security audit log entry. */
export async function deleteContact(
  db: AuraDatabase,
  actor: AuthActor,
  contactId: number,
  ipAddress?: string,
): Promise<{ deleted: true; id: number }> {
  const contact = await getContactOrThrow(db, actor.organizationId, contactId);

  await db
    .delete(contacts)
    .where(and(eq(contacts.id, contactId), eq(contacts.organizationId, actor.organizationId)));

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'contact.deleted',
    resourceType: 'contact',
    resourceId: contact.id,
    ipAddress,
    metadata: {
      contactType: contact.contactType,
      pipelineStage: contact.pipelineStage,
    },
  });

  return { deleted: true, id: contact.id };
}

/** Bulk-updates selected contacts scoped strictly to the caller's organization. */
export async function bulkUpdateContacts(
  db: AuraDatabase,
  organizationId: number,
  input: BulkUpdateContactsBody,
): Promise<{ updatedCount: number; ids: number[] }> {
  const uniqueIds = [...new Set(input.ids)];
  if (input.updates.branchId !== undefined) {
    await assertBranchInOrg(db, organizationId, input.updates.branchId);
  }
  if (input.updates.assignedUserId !== undefined) {
    await assertUserInOrg(db, organizationId, input.updates.assignedUserId);
  }

  const matching = await db
    .select({ id: contacts.id })
    .from(contacts)
    .where(and(eq(contacts.organizationId, organizationId), inArray(contacts.id, uniqueIds)));

  const matchedIds = matching.map((row) => row.id);
  if (matchedIds.length === 0) {
    return { updatedCount: 0, ids: [] };
  }

  const patch: Partial<typeof contacts.$inferInsert> = {};
  if (input.updates.contactType !== undefined) patch.contactType = input.updates.contactType;
  if (input.updates.branchId !== undefined) patch.branchId = input.updates.branchId;
  if (input.updates.assignedUserId !== undefined) patch.assignedUserId = input.updates.assignedUserId;
  if (input.updates.status !== undefined) patch.status = input.updates.status;
  if (input.updates.pipelineStage !== undefined) patch.pipelineStage = input.updates.pipelineStage;
  if (input.updates.doNotCall !== undefined) patch.doNotCall = input.updates.doNotCall;

  await db
    .update(contacts)
    .set(patch)
    .where(and(eq(contacts.organizationId, organizationId), inArray(contacts.id, matchedIds)));

  return { updatedCount: matchedIds.length, ids: matchedIds };
}

/** Converts a CRM lead into a clinic patient (or dual lead/patient) and updates pipeline stage. */
export async function convertContactToPatient(
  db: AuraDatabase,
  organizationId: number,
  contactId: number,
  input: ConvertToPatientBody,
): Promise<Contact> {
  await getContactOrThrow(db, organizationId, contactId);
  if (input.branchId !== undefined) {
    await assertBranchInOrg(db, organizationId, input.branchId);
  }

  const patch: Partial<typeof contacts.$inferInsert> = {
    contactType: input.contactType,
    pipelineStage: input.pipelineStage,
  };
  if (input.status !== undefined) patch.status = input.status;
  if (input.branchId !== undefined) patch.branchId = input.branchId;
  if (input.concern !== undefined) patch.concern = input.concern;

  await db
    .update(contacts)
    .set(patch)
    .where(and(eq(contacts.id, contactId), eq(contacts.organizationId, organizationId)));

  return getContactOrThrow(db, organizationId, contactId);
}

/** Adds a clinical or operational note to an organization-owned contact. */
export async function addContactNote(
  db: AuraDatabase,
  actor: AuthActor,
  contactId: number,
  input: CreateClinicNoteBody,
): Promise<ClinicNote> {
  await getContactOrThrow(db, actor.organizationId, contactId);

  const [inserted] = await db
    .insert(clinicNotes)
    .values({
      organizationId: actor.organizationId,
      contactId,
      authorUserId: actor.id,
      kind: input.kind,
      title: input.title ?? null,
      body: input.body,
      meta: input.meta ?? null,
    })
    .$returningId();

  const [note] = await db
    .select()
    .from(clinicNotes)
    .where(
      and(eq(clinicNotes.id, inserted!.id), eq(clinicNotes.organizationId, actor.organizationId)),
    )
    .limit(1);

  return note!;
}

/** Creates a treatment package for a patient/contact inside the organization. */
export async function createContactPackage(
  db: AuraDatabase,
  organizationId: number,
  contactId: number,
  input: CreateClinicPackageBody,
): Promise<ClinicPackage> {
  await getContactOrThrow(db, organizationId, contactId);

  const resolvedStatus =
    input.status ?? (input.usedSessions >= input.totalSessions ? 'completed' : 'active');

  const [inserted] = await db
    .insert(clinicPackages)
    .values({
      organizationId,
      contactId,
      name: input.name,
      totalSessions: input.totalSessions,
      usedSessions: input.usedSessions,
      amount: toMoneyString(input.amount),
      paidAmount: toMoneyString(input.paidAmount),
      status: resolvedStatus,
    })
    .$returningId();

  const [pkg] = await db
    .select()
    .from(clinicPackages)
    .where(
      and(eq(clinicPackages.id, inserted!.id), eq(clinicPackages.organizationId, organizationId)),
    )
    .limit(1);

  return pkg!;
}

/**
 * Atomically redeems package sessions inside a MySQL transaction and marks the package
 * completed once usedSessions reaches totalSessions.
 */
export async function usePackageSessions(
  db: AuraDatabase,
  actor: AuthActor,
  packageId: number,
  input: UsePackageSessionBody,
): Promise<ClinicPackage> {
  const sessionsToUse = input.sessions ?? 1;

  return db.transaction(async (tx) => {
    const [pkg] = await tx
      .select()
      .from(clinicPackages)
      .where(
        and(eq(clinicPackages.id, packageId), eq(clinicPackages.organizationId, actor.organizationId)),
      )
      .for('update')
      .limit(1);

    if (!pkg) {
      throw new AppError(404, 'PACKAGE_NOT_FOUND', 'Package not found');
    }

    if (pkg.status === 'cancelled') {
      throw new AppError(400, 'PACKAGE_CANCELLED', 'Cancelled packages cannot be redeemed');
    }

    if (pkg.status === 'completed' || pkg.usedSessions >= pkg.totalSessions) {
      throw new AppError(400, 'PACKAGE_EXHAUSTED', 'Package has no remaining sessions');
    }

    const nextUsed = pkg.usedSessions + sessionsToUse;
    if (nextUsed > pkg.totalSessions) {
      throw new AppError(
        400,
        'INSUFFICIENT_SESSIONS',
        `Only ${pkg.totalSessions - pkg.usedSessions} session(s) remaining`,
      );
    }

    const nextStatus = nextUsed >= pkg.totalSessions ? 'completed' : pkg.status;

    await tx
      .update(clinicPackages)
      .set({ usedSessions: nextUsed, status: nextStatus })
      .where(
        and(eq(clinicPackages.id, packageId), eq(clinicPackages.organizationId, actor.organizationId)),
      );

    if (input.note) {
      await tx.insert(clinicNotes).values({
        organizationId: actor.organizationId,
        contactId: pkg.contactId,
        authorUserId: actor.id,
        kind: 'package_session',
        title: `Redeemed ${sessionsToUse} session(s) — ${pkg.name}`,
        body: input.note,
        meta: { packageId: pkg.id, usedSessions: nextUsed, totalSessions: pkg.totalSessions },
      });
    }

    const [updated] = await tx
      .select()
      .from(clinicPackages)
      .where(
        and(eq(clinicPackages.id, packageId), eq(clinicPackages.organizationId, actor.organizationId)),
      )
      .limit(1);

    return updated!;
  });
}

async function getContactListOrThrow(
  db: AuraDatabase,
  organizationId: number,
  listId: number,
): Promise<ContactList> {
  const [list] = await db
    .select()
    .from(contactLists)
    .where(and(eq(contactLists.id, listId), eq(contactLists.organizationId, organizationId)))
    .limit(1);

  if (!list) {
    throw new AppError(404, 'CONTACT_LIST_NOT_FOUND', 'Contact list not found');
  }
  return list;
}

/** Lists segmented contact lists in the organization along with item counts. */
export async function listContactLists(
  db: AuraDatabase,
  organizationId: number,
  pagination: PaginationQuery,
): Promise<{ items: ContactListSummaryDto[]; total: number }> {
  const offset = (pagination.page - 1) * pagination.limit;
  const whereClause = eq(contactLists.organizationId, organizationId);

  const [totalRow, lists] = await Promise.all([
    db.select({ total: count() }).from(contactLists).where(whereClause),
    db
      .select()
      .from(contactLists)
      .where(whereClause)
      .orderBy(desc(contactLists.createdAt), desc(contactLists.id))
      .limit(pagination.limit)
      .offset(offset),
  ]);

  if (lists.length === 0) {
    return { items: [], total: totalRow[0]?.total ?? 0 };
  }

  const listIds = lists.map((list) => list.id);
  const countRows = await db
    .select({
      listId: contactListItems.listId,
      itemCount: count(),
    })
    .from(contactListItems)
    .where(inArray(contactListItems.listId, listIds))
    .groupBy(contactListItems.listId);

  const countMap = new Map<number, number>(countRows.map((r) => [r.listId, r.itemCount]));

  return {
    items: lists.map((list) => ({
      ...list,
      itemCount: countMap.get(list.id) ?? 0,
    })),
    total: totalRow[0]?.total ?? 0,
  };
}

/** Creates a named contact list and optionally seeds it with organization-owned contacts. */
export async function createContactList(
  db: AuraDatabase,
  actor: AuthActor,
  input: CreateContactListBody,
): Promise<ContactListSummaryDto> {
  const uniqueContactIds = input.contactIds ? [...new Set(input.contactIds)] : [];

  if (uniqueContactIds.length > 0) {
    const owned = await db
      .select({ id: contacts.id })
      .from(contacts)
      .where(
        and(eq(contacts.organizationId, actor.organizationId), inArray(contacts.id, uniqueContactIds)),
      );
    if (owned.length !== uniqueContactIds.length) {
      throw new AppError(400, 'INVALID_CONTACTS', 'One or more contacts do not belong to this org');
    }
  }

  const [inserted] = await db
    .insert(contactLists)
    .values({
      organizationId: actor.organizationId,
      name: input.name,
      description: input.description ?? null,
      createdByUserId: actor.id,
    })
    .$returningId();

  if (uniqueContactIds.length > 0) {
    await db.insert(contactListItems).values(
      uniqueContactIds.map((contactId) => ({
        listId: inserted!.id,
        contactId,
      })),
    );
  }

  const list = await getContactListOrThrow(db, actor.organizationId, inserted!.id);
  return {
    ...list,
    itemCount: uniqueContactIds.length,
  };
}

/** Retrieves a contact list and all member contacts scoped to the organization. */
export async function getContactListDetail(
  db: AuraDatabase,
  organizationId: number,
  listId: number,
): Promise<ContactListDetailDto> {
  const list = await getContactListOrThrow(db, organizationId, listId);

  const rows = await db
    .select({ contact: contacts })
    .from(contactListItems)
    .innerJoin(contacts, eq(contactListItems.contactId, contacts.id))
    .where(
      and(eq(contactListItems.listId, listId), eq(contacts.organizationId, organizationId)),
    )
    .orderBy(desc(contactListItems.createdAt), desc(contactListItems.id));

  const items = rows.map((row) => row.contact);
  return {
    ...list,
    itemCount: items.length,
    items,
  };
}

/** Deletes a contact list owned by the organization. */
export async function deleteContactList(
  db: AuraDatabase,
  organizationId: number,
  listId: number,
): Promise<{ deleted: true; id: number }> {
  await getContactListOrThrow(db, organizationId, listId);

  await db
    .delete(contactLists)
    .where(and(eq(contactLists.id, listId), eq(contactLists.organizationId, organizationId)));

  return { deleted: true, id: listId };
}

/** Adds contacts to an organization-owned contact list idempotently. */
export async function addContactsToList(
  db: AuraDatabase,
  organizationId: number,
  listId: number,
  input: AddContactListItemsBody,
): Promise<{ listId: number; addedCount: number; totalItems: number }> {
  await getContactListOrThrow(db, organizationId, listId);

  const requestedIds = [
    ...new Set([
      ...(input.contactId ? [input.contactId] : []),
      ...(input.contactIds ?? []),
    ]),
  ];

  const ownedContacts = await db
    .select({ id: contacts.id })
    .from(contacts)
    .where(and(eq(contacts.organizationId, organizationId), inArray(contacts.id, requestedIds)));

  if (ownedContacts.length !== requestedIds.length) {
    throw new AppError(400, 'INVALID_CONTACTS', 'One or more contacts do not belong to this org');
  }

  const existingItems = await db
    .select({ contactId: contactListItems.contactId })
    .from(contactListItems)
    .where(
      and(eq(contactListItems.listId, listId), inArray(contactListItems.contactId, requestedIds)),
    );

  const existingSet = new Set(existingItems.map((row) => row.contactId));
  const toInsert = requestedIds.filter((id) => !existingSet.has(id));

  if (toInsert.length > 0) {
    await db.insert(contactListItems).values(
      toInsert.map((contactId) => ({
        listId,
        contactId,
      })),
    );
  }

  const [countRow] = await db
    .select({ total: count() })
    .from(contactListItems)
    .where(eq(contactListItems.listId, listId));

  return {
    listId,
    addedCount: toInsert.length,
    totalItems: countRow?.total ?? 0,
  };
}

/** Removes a contact from an organization-owned contact list. */
export async function removeContactFromList(
  db: AuraDatabase,
  organizationId: number,
  listId: number,
  contactId: number,
): Promise<{ deleted: true; listId: number; contactId: number }> {
  await getContactListOrThrow(db, organizationId, listId);

  const [existing] = await db
    .select({ id: contactListItems.id })
    .from(contactListItems)
    .where(and(eq(contactListItems.listId, listId), eq(contactListItems.contactId, contactId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'LIST_ITEM_NOT_FOUND', 'Contact is not a member of this list');
  }

  await db
    .delete(contactListItems)
    .where(and(eq(contactListItems.listId, listId), eq(contactListItems.contactId, contactId)));

  return { deleted: true, listId, contactId };
}
