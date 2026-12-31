import {
  and,
  asc,
  bulkAttempts,
  bulkCampaigns,
  bulkContacts,
  contacts,
  count,
  desc,
  eq,
  inArray,
  sql,
  workerJobs,
  type AuraDatabase,
  type BulkAttempt,
  type BulkCampaign,
  type BulkContact,
  type Contact,
} from '@aura/db';
import { recordSecurityAudit } from '../../lib/audit';
import { cleanEnglishName, normalizePhone } from '../../lib/phone-utils';
import type { AuthActor } from '../../middleware/auth';
import { AppError } from '../../plugins/error-handler';
import { canContactChannel, normalizeEmail, normalizePhoneE164 } from '../consent/service';
import type {
  CreateBulkCampaignBody,
  ListBulkCampaignsQuery,
  ListBulkContactsQuery,
  UpdateBulkCampaignSettingsBody,
} from './schema';

/** Result returned when creating a bulk calling campaign with DND/consent pre-filtering. */
export interface CreateBulkCampaignResult {
  campaign: BulkCampaign;
  skippedDndCount: number;
  callableCount: number;
  invalidCount: number;
}

/** Result returned when starting or pausing a bulk calling campaign. */
export interface ToggleBulkCampaignResult {
  campaign: BulkCampaign;
  jobId: number | null;
}

/** Lists bulk calling campaigns scoped to the authenticated organization. */
export async function listBulkCampaigns(
  db: AuraDatabase,
  organizationId: number,
  query: ListBulkCampaignsQuery,
): Promise<{ items: BulkCampaign[]; total: number }> {
  const filters = [eq(bulkCampaigns.organizationId, organizationId)];
  if (query.status) {
    filters.push(eq(bulkCampaigns.status, query.status));
  }

  const whereClause = and(...filters);
  const offset = (query.page - 1) * query.limit;

  const [items, totalRows] = await Promise.all([
    db
      .select()
      .from(bulkCampaigns)
      .where(whereClause)
      .orderBy(desc(bulkCampaigns.createdAt), desc(bulkCampaigns.id))
      .limit(query.limit)
      .offset(offset),
    db.select({ total: count() }).from(bulkCampaigns).where(whereClause),
  ]);

  return {
    items,
    total: totalRows[0]?.total ?? 0,
  };
}

/**
 * Creates a bulk calling campaign and enrolls target contacts while checking `contacts.doNotCall`
 * and `canContactChannel('voice')`. Opted-out or DND contacts are marked `skipped_dnd`.
 */
export async function createBulkCampaign(
  db: AuraDatabase,
  actor: AuthActor,
  body: CreateBulkCampaignBody,
  ipAddress?: string,
): Promise<CreateBulkCampaignResult> {
  const requestedContactIds = [
    ...new Set(
      body.contacts
        .map((c) => c.contactId)
        .filter((id): id is number => typeof id === 'number' && id > 0),
    ),
  ];

  const contactsById = new Map<number, Contact>();
  if (requestedContactIds.length > 0) {
    const matchedRows = await db
      .select()
      .from(contacts)
      .where(
        and(
          eq(contacts.organizationId, actor.organizationId),
          inArray(contacts.id, requestedContactIds),
        ),
      );
    for (const row of matchedRows) {
      contactsById.set(row.id, row);
    }
    if (contactsById.size !== requestedContactIds.length) {
      throw new AppError(
        400,
        'INVALID_CONTACT',
        'One or more contactId targets do not belong to this organization',
      );
    }
  }

  const candidatePhones = [
    ...new Set(
      body.contacts
        .map((item) => {
          const matched = item.contactId ? contactsById.get(item.contactId) : undefined;
          const raw = item.phone || matched?.phoneE164 || matched?.phone || null;
          return normalizePhoneE164(raw) ?? normalizePhone(raw)?.e164 ?? null;
        })
        .filter((p): p is string => Boolean(p)),
    ),
  ];

  const contactsByPhone = new Map<string, Contact>();
  if (candidatePhones.length > 0) {
    const phoneRows = await db
      .select()
      .from(contacts)
      .where(
        and(
          eq(contacts.organizationId, actor.organizationId),
          inArray(contacts.phoneE164, candidatePhones),
        ),
      )
      .orderBy(desc(contacts.id));
    for (const row of phoneRows) {
      if (row.phoneE164 && !contactsByPhone.has(row.phoneE164)) {
        contactsByPhone.set(row.phoneE164, row);
      }
    }
  }

  const [campaignInsert] = await db
    .insert(bulkCampaigns)
    .values({
      organizationId: actor.organizationId,
      createdByUserId: actor.id,
      name: body.name,
      enabled: false,
      status: 'draft',
      maxAttempts: body.maxAttempts,
      retryDelayMin: body.retryDelayMin,
      gapSeconds: body.gapSeconds,
      total: body.contacts.length,
      sarvamSettings: body.sarvamSettings ?? null,
    })
    .$returningId();

  const campaignId = campaignInsert!.id;
  const seenPhones = new Set<string>();
  const rowsToInsert: Array<typeof bulkContacts.$inferInsert> = [];

  let skippedDndCount = 0;
  let callableCount = 0;
  let invalidCount = 0;

  for (const item of body.contacts) {
    const matchedById = item.contactId ? contactsById.get(item.contactId) : undefined;
    const rawPhone = item.phone || matchedById?.phoneE164 || matchedById?.phone || null;
    const phoneE164 = normalizePhoneE164(rawPhone) ?? normalizePhone(rawPhone)?.e164 ?? null;
    const phone10 =
      normalizePhone(rawPhone)?.local ??
      (phoneE164 ? phoneE164.replace(/\D/g, '').slice(-10) : null);

    const matchedContact = matchedById ?? (phoneE164 ? contactsByPhone.get(phoneE164) : undefined);
    const resolvedEmail = normalizeEmail(item.email || matchedContact?.email);
    const rawName =
      item.name ||
      (matchedContact
        ? [matchedContact.firstName, matchedContact.lastName].filter(Boolean).join(' ').trim() ||
          matchedContact.nameEnglish ||
          matchedContact.nameOriginal
        : null);
    const cleanedName = cleanEnglishName(rawName, 'Patient');

    let status = 'pending';
    let lastSummary: string | null = null;

    if (!phoneE164) {
      status = 'invalid';
      lastSummary = 'No valid phone number';
      invalidCount += 1;
    } else if (seenPhones.has(phoneE164)) {
      status = 'invalid';
      lastSummary = 'Duplicate phone number in campaign';
      invalidCount += 1;
    } else {
      seenPhones.add(phoneE164);

      const isContactDnc = matchedContact?.doNotCall === true;
      const channelAllowed = isContactDnc
        ? false
        : await canContactChannel(db, actor.organizationId, 'voice', {
            email: resolvedEmail,
            phoneE164,
          });

      if (!channelAllowed) {
        status = 'skipped_dnd';
        lastSummary = 'Skipped: contact flagged Do-Not-Call or opted out of voice calls';
        skippedDndCount += 1;
      } else {
        callableCount += 1;
      }
    }

    rowsToInsert.push({
      organizationId: actor.organizationId,
      campaignId,
      contactId: matchedContact?.id ?? null,
      name: rawName ?? cleanedName,
      nameOriginal: rawName ?? null,
      nameEnglish: cleanedName,
      nameSource: 'import',
      company: item.company ?? matchedContact?.company ?? null,
      phoneE164,
      phone10,
      email: resolvedEmail,
      extraJson: item.extraJson ?? null,
      status,
      lastSummary,
    });
  }

  for (let i = 0; i < rowsToInsert.length; i += 100) {
    await db.insert(bulkContacts).values(rowsToInsert.slice(i, i + 100));
  }

  const [campaign] = await db
    .select()
    .from(bulkCampaigns)
    .where(
      and(eq(bulkCampaigns.id, campaignId), eq(bulkCampaigns.organizationId, actor.organizationId)),
    )
    .limit(1);

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'bulk_campaign.created',
    resourceType: 'bulk_campaign',
    resourceId: campaignId,
    ipAddress,
    metadata: {
      total: body.contacts.length,
      callableCount,
      skippedDndCount,
      invalidCount,
    },
  });

  return {
    campaign: campaign!,
    skippedDndCount,
    callableCount,
    invalidCount,
  };
}

/** Loads a single bulk campaign and aggregated contact status counts scoped to the organization. */
export async function getBulkCampaignDetail(
  db: AuraDatabase,
  organizationId: number,
  campaignId: number,
): Promise<{ campaign: BulkCampaign; stats: Record<string, number> }> {
  const [campaign] = await db
    .select()
    .from(bulkCampaigns)
    .where(and(eq(bulkCampaigns.id, campaignId), eq(bulkCampaigns.organizationId, organizationId)))
    .limit(1);

  if (!campaign) {
    throw new AppError(404, 'CAMPAIGN_NOT_FOUND', 'Bulk calling campaign not found');
  }

  const grouped = await db
    .select({
      status: bulkContacts.status,
      total: sql<number>`COUNT(*)`,
    })
    .from(bulkContacts)
    .where(
      and(
        eq(bulkContacts.campaignId, campaignId),
        eq(bulkContacts.organizationId, organizationId),
      ),
    )
    .groupBy(bulkContacts.status);

  const stats: Record<string, number> = {};
  for (const row of grouped) {
    stats[row.status] = Number(row.total);
  }

  return { campaign, stats };
}

/** Lists contacts enrolled in a bulk calling campaign scoped to the organization. */
export async function listBulkCampaignContacts(
  db: AuraDatabase,
  organizationId: number,
  campaignId: number,
  query: ListBulkContactsQuery,
): Promise<{ items: BulkContact[]; total: number }> {
  const [campaign] = await db
    .select({ id: bulkCampaigns.id })
    .from(bulkCampaigns)
    .where(and(eq(bulkCampaigns.id, campaignId), eq(bulkCampaigns.organizationId, organizationId)))
    .limit(1);

  if (!campaign) {
    throw new AppError(404, 'CAMPAIGN_NOT_FOUND', 'Bulk calling campaign not found');
  }

  const filters = [
    eq(bulkContacts.organizationId, organizationId),
    eq(bulkContacts.campaignId, campaignId),
  ];
  if (query.status) {
    filters.push(eq(bulkContacts.status, query.status));
  }

  const whereClause = and(...filters);
  const offset = (query.page - 1) * query.limit;

  const [items, totalRows] = await Promise.all([
    db
      .select()
      .from(bulkContacts)
      .where(whereClause)
      .orderBy(asc(bulkContacts.id))
      .limit(query.limit)
      .offset(offset),
    db.select({ total: count() }).from(bulkContacts).where(whereClause),
  ]);

  return {
    items,
    total: totalRows[0]?.total ?? 0,
  };
}

/** Lists individual call attempts for a specific contact row inside a bulk calling campaign. */
export async function listBulkContactAttempts(
  db: AuraDatabase,
  organizationId: number,
  campaignId: number,
  contactRowId: number,
): Promise<BulkAttempt[]> {
  const [bulkContact] = await db
    .select({ id: bulkContacts.id })
    .from(bulkContacts)
    .where(
      and(
        eq(bulkContacts.id, contactRowId),
        eq(bulkContacts.campaignId, campaignId),
        eq(bulkContacts.organizationId, organizationId),
      ),
    )
    .limit(1);

  if (!bulkContact) {
    throw new AppError(404, 'BULK_CONTACT_NOT_FOUND', 'Bulk campaign contact not found');
  }

  return db
    .select()
    .from(bulkAttempts)
    .where(
      and(
        eq(bulkAttempts.organizationId, organizationId),
        eq(bulkAttempts.campaignId, campaignId),
        eq(bulkAttempts.contactRowId, contactRowId),
      ),
    )
    .orderBy(asc(bulkAttempts.attemptNo), asc(bulkAttempts.id));
}

/**
 * Starts or pauses a bulk calling campaign. When started (`enabled: true`),
 * enqueues a `worker_jobs` row for asynchronous worker execution.
 */
export async function toggleBulkCampaign(
  db: AuraDatabase,
  actor: AuthActor,
  campaignId: number,
  enabled: boolean,
  ipAddress?: string,
): Promise<ToggleBulkCampaignResult> {
  const [campaign] = await db
    .select()
    .from(bulkCampaigns)
    .where(
      and(eq(bulkCampaigns.id, campaignId), eq(bulkCampaigns.organizationId, actor.organizationId)),
    )
    .limit(1);

  if (!campaign) {
    throw new AppError(404, 'CAMPAIGN_NOT_FOUND', 'Bulk calling campaign not found');
  }

  if (campaign.status === 'completed') {
    throw new AppError(409, 'CAMPAIGN_COMPLETED', 'Completed campaign cannot be modified');
  }

  let jobId: number | null = null;
  if (enabled) {
    await db
      .update(bulkCampaigns)
      .set({
        enabled: true,
        status: 'running',
        startedAt: campaign.startedAt ?? new Date(),
      })
      .where(
        and(
          eq(bulkCampaigns.id, campaignId),
          eq(bulkCampaigns.organizationId, actor.organizationId),
        ),
      );

    const [jobInsert] = await db
      .insert(workerJobs)
      .values({
        organizationId: actor.organizationId,
        queue: 'bulk_calling',
        jobType: 'bulk_campaign_tick',
        payload: {
          campaignId,
          organizationId: actor.organizationId,
          triggeredByUserId: actor.id,
        },
        status: 'pending',
        maxAttempts: 3,
        runAt: new Date(),
      })
      .$returningId();
    jobId = jobInsert!.id;
  } else {
    await db
      .update(bulkCampaigns)
      .set({
        enabled: false,
        status: 'stopped',
      })
      .where(
        and(
          eq(bulkCampaigns.id, campaignId),
          eq(bulkCampaigns.organizationId, actor.organizationId),
        ),
      );
  }

  const [updated] = await db
    .select()
    .from(bulkCampaigns)
    .where(
      and(eq(bulkCampaigns.id, campaignId), eq(bulkCampaigns.organizationId, actor.organizationId)),
    )
    .limit(1);

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: enabled ? 'bulk_campaign.started' : 'bulk_campaign.paused',
    resourceType: 'bulk_campaign',
    resourceId: campaignId,
    ipAddress,
    metadata: { enabled, jobId },
  });

  return {
    campaign: updated!,
    jobId,
  };
}

/** Updates schedule, retry, or name settings on an active/draft bulk calling campaign. */
export async function updateBulkCampaignSettings(
  db: AuraDatabase,
  actor: AuthActor,
  campaignId: number,
  body: UpdateBulkCampaignSettingsBody,
  ipAddress?: string,
): Promise<BulkCampaign> {
  const [campaign] = await db
    .select()
    .from(bulkCampaigns)
    .where(
      and(eq(bulkCampaigns.id, campaignId), eq(bulkCampaigns.organizationId, actor.organizationId)),
    )
    .limit(1);

  if (!campaign) {
    throw new AppError(404, 'CAMPAIGN_NOT_FOUND', 'Bulk calling campaign not found');
  }

  if (campaign.status === 'completed') {
    throw new AppError(409, 'CAMPAIGN_COMPLETED', 'Completed campaign cannot be modified');
  }

  const patch: Partial<typeof bulkCampaigns.$inferInsert> = {};
  if (body.name !== undefined) patch.name = body.name;
  if (body.maxAttempts !== undefined) patch.maxAttempts = body.maxAttempts;
  if (body.retryDelayMin !== undefined) patch.retryDelayMin = body.retryDelayMin;
  if (body.gapSeconds !== undefined) patch.gapSeconds = body.gapSeconds;
  if (body.sarvamSettings !== undefined) patch.sarvamSettings = body.sarvamSettings;

  if (Object.keys(patch).length > 0) {
    await db
      .update(bulkCampaigns)
      .set(patch)
      .where(
        and(
          eq(bulkCampaigns.id, campaignId),
          eq(bulkCampaigns.organizationId, actor.organizationId),
        ),
      );
  }

  const [updated] = await db
    .select()
    .from(bulkCampaigns)
    .where(
      and(eq(bulkCampaigns.id, campaignId), eq(bulkCampaigns.organizationId, actor.organizationId)),
    )
    .limit(1);

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'bulk_campaign.settings_updated',
    resourceType: 'bulk_campaign',
    resourceId: campaignId,
    ipAddress,
    metadata: patch as Record<string, unknown>,
  });

  return updated!;
}

/** Deletes a bulk calling campaign (and cascades its contacts/attempts) within the organization. */
export async function deleteBulkCampaign(
  db: AuraDatabase,
  actor: AuthActor,
  campaignId: number,
  ipAddress?: string,
): Promise<{ deleted: true; id: number }> {
  const [campaign] = await db
    .select({ id: bulkCampaigns.id, name: bulkCampaigns.name })
    .from(bulkCampaigns)
    .where(
      and(eq(bulkCampaigns.id, campaignId), eq(bulkCampaigns.organizationId, actor.organizationId)),
    )
    .limit(1);

  if (!campaign) {
    throw new AppError(404, 'CAMPAIGN_NOT_FOUND', 'Bulk calling campaign not found');
  }

  await db
    .delete(bulkCampaigns)
    .where(
      and(eq(bulkCampaigns.id, campaignId), eq(bulkCampaigns.organizationId, actor.organizationId)),
    );

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'bulk_campaign.deleted',
    resourceType: 'bulk_campaign',
    resourceId: campaignId,
    ipAddress,
    metadata: { name: campaign.name },
  });

  return { deleted: true, id: campaignId };
}
