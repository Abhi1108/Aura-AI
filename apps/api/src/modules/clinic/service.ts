import {
  and,
  appointments,
  asc,
  branches,
  calls,
  clinicNotes,
  clinicPackages,
  clinicReviews,
  clinicSettings,
  clinicTasks,
  clinicVisits,
  contacts,
  count,
  desc,
  eq,
  gte,
  inArray,
  lte,
  or,
  organizationIntegrations,
  organizations,
  sql,
  sum,
  users,
  type Appointment,
  type AuraDatabase,
  type ClinicReview,
  type ClinicSetting,
  type ClinicTask,
  type ClinicVisit,
} from '@aura/db';
import {
  cancelCalBooking,
  createCalBooking,
  rescheduleCalBooking,
  resolveCalBookingUid,
} from '../../integrations/cal/client';
import { normalizeBranch, resolveBookingFields } from '../../integrations/cal/metadata';
import { recordSecurityAudit } from '../../lib/audit';
import { decryptSecret } from '../../lib/crypto';
import type { AuthActor } from '../../middleware/auth';
import { AppError } from '../../plugins/error-handler';
import type {
  CompleteAppointmentBody,
  CreateAppointmentBody,
  CreateReviewBody,
  CreateTaskBody,
  CreateVisitBody,
  JourneyStatsQuery,
  ListAppointmentsQuery,
  ListReviewsQuery,
  ListTasksQuery,
  ListVisitsQuery,
  OverviewQuery,
  ReportsQuery,
  RetentionQuery,
  UpdateAppointmentBody,
  UpdateClinicSettingsBody,
  UpdateTaskBody,
  UpdateVisitBody,
} from './schema';

const ACTIVE_APPOINTMENT_STATUSES = [
  'booked',
  'confirmed',
  'accepted',
  'scheduled',
  'rescheduled',
  'pending',
] as const;

const VISITED_APPOINTMENT_STATUSES = ['completed', 'visited', 'arrived'] as const;
const NO_SHOW_APPOINTMENT_STATUSES = ['no_show', 'noshow'] as const;

export interface PaginatedResult<T> {
  items: T[];
  total: number;
}

export interface CalSyncMeta {
  calSynced: boolean;
  calError?: string;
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
  today: Appointment[];
  upcoming: Appointment[];
  statusBreakdown: Array<{ status: string; count: number }>;
  tasks: ClinicTask[];
  attention: Array<{
    kind: 'task' | 'appointment';
    id: number;
    title: string;
    detail: string | null;
    href: string;
  }>;
  activity: Array<typeof clinicNotes.$inferSelect>;
}

export interface PublicBookingConfigDto {
  organization: {
    name: string;
    slug: string;
    brandColor: string;
    logoUrl: string | null;
    timezone: string;
  };
  clinicName: string;
  tagline: string | null;
  website: string | null;
  phone: string | null;
  branches: Array<{
    id: number;
    name: string;
    code: string;
    city: string | null;
    address: string | null;
    phone: string | null;
    isDefault: boolean;
  }>;
  treatments: unknown[];
  hours: Record<string, unknown>;
}

function parseDateOrThrow(
  raw: string | undefined,
  fallback: Date,
  endOfDayIfDateOnly = false,
): Date {
  if (!raw) return fallback;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(400, 'INVALID_DATE', `Invalid date parameter: ${raw}`);
  }
  if (endOfDayIfDateOnly && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
    return new Date(
      Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate(), 23, 59, 59, 999),
    );
  }
  return parsed;
}

function resolveDayBounds(rawDate?: string): { start: Date; end: Date } {
  if (rawDate) {
    const base = parseDateOrThrow(rawDate, new Date());
    const start = new Date(
      Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), 0, 0, 0, 0),
    );
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    return { start, end };
  }
  const now = new Date();
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0),
  );
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end };
}

async function assertBranchInOrg(
  db: AuraDatabase,
  organizationId: number,
  branchId: number | null | undefined,
): Promise<typeof branches.$inferSelect | null> {
  if (branchId === null || branchId === undefined) return null;
  const [branch] = await db
    .select()
    .from(branches)
    .where(and(eq(branches.id, branchId), eq(branches.organizationId, organizationId)))
    .limit(1);
  if (!branch) {
    throw new AppError(400, 'INVALID_BRANCH', 'Branch does not belong to this organization');
  }
  return branch;
}

async function assertContactInOrg(
  db: AuraDatabase,
  organizationId: number,
  contactId: number | null | undefined,
): Promise<typeof contacts.$inferSelect | null> {
  if (contactId === null || contactId === undefined) return null;
  const [contact] = await db
    .select()
    .from(contacts)
    .where(and(eq(contacts.id, contactId), eq(contacts.organizationId, organizationId)))
    .limit(1);
  if (!contact) {
    throw new AppError(400, 'INVALID_CONTACT', 'Contact does not belong to this organization');
  }
  return contact;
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
    throw new AppError(400, 'INVALID_USER', 'Assigned user does not belong to this organization');
  }
}

async function assertAppointmentInOrg(
  db: AuraDatabase,
  organizationId: number,
  appointmentId: number | null | undefined,
): Promise<Appointment | null> {
  if (appointmentId === null || appointmentId === undefined) return null;
  const [appt] = await db
    .select()
    .from(appointments)
    .where(and(eq(appointments.id, appointmentId), eq(appointments.organizationId, organizationId)))
    .limit(1);
  if (!appt) {
    throw new AppError(
      400,
      'INVALID_APPOINTMENT',
      'Appointment does not belong to this organization',
    );
  }
  return appt;
}

async function resolveOrgCalApiKey(
  db: AuraDatabase,
  organizationId: number,
  encryptionKey: string,
): Promise<string | null> {
  const [integration] = await db
    .select()
    .from(organizationIntegrations)
    .where(
      and(
        eq(organizationIntegrations.organizationId, organizationId),
        inArray(organizationIntegrations.provider, ['calcom', 'cal']),
        eq(organizationIntegrations.isEnabled, true),
      ),
    )
    .limit(1);

  if (!integration) {
    return process.env.CAL_API_KEY?.trim() || process.env.CALCOM_API_KEY?.trim() || null;
  }

  try {
    const decrypted = decryptSecret(integration.encryptedConfig, encryptionKey);
    const trimmed = decrypted.trim();
    if (!trimmed) {
      return process.env.CAL_API_KEY?.trim() || process.env.CALCOM_API_KEY?.trim() || null;
    }
    if (trimmed.startsWith('{')) {
      const parsed = JSON.parse(trimmed) as { apiKey?: unknown };
      return typeof parsed.apiKey === 'string' && parsed.apiKey.trim()
        ? parsed.apiKey.trim()
        : process.env.CAL_API_KEY?.trim() || process.env.CALCOM_API_KEY?.trim() || null;
    }
    return trimmed;
  } catch {
    return process.env.CAL_API_KEY?.trim() || process.env.CALCOM_API_KEY?.trim() || null;
  }
}

function buildBranchNamePredicate(branchParam: string | undefined) {
  if (!branchParam || !branchParam.trim()) return undefined;
  const canonical = normalizeBranch(branchParam) || branchParam.trim();
  return sql`LOWER(${appointments.branchName}) LIKE ${`%${canonical.toLowerCase()}%`}`;
}

/** Returns Clinic OS overview KPIs, funnel, today/upcoming appointments, tasks, and attention items. */
export async function getClinicOverview(
  db: AuraDatabase,
  organizationId: number,
  query: OverviewQuery,
): Promise<ClinicOverviewDto> {
  const { start, end } = resolveDayBounds(query.date);
  const now = new Date();
  const branchNameCanonical = query.branch
    ? normalizeBranch(query.branch) || query.branch.trim()
    : undefined;

  const apptScope = [eq(appointments.organizationId, organizationId)];
  const contactScope = [eq(contacts.organizationId, organizationId)];
  const taskScope = [eq(clinicTasks.organizationId, organizationId)];

  if (query.branchId !== undefined) {
    apptScope.push(eq(appointments.branchId, query.branchId));
    contactScope.push(eq(contacts.branchId, query.branchId));
    taskScope.push(eq(clinicTasks.branchId, query.branchId));
  }
  if (branchNameCanonical) {
    apptScope.push(
      sql`LOWER(${appointments.branchName}) LIKE ${`%${branchNameCanonical.toLowerCase()}%`}`,
    );
  }

  const [
    patientCountRows,
    funnelRows,
    todayAppts,
    upcomingAppts,
    openTasks,
    packageTotalsRows,
    recentNotes,
    statusBreakdownRows,
    summaryRows,
  ] = await Promise.all([
    db
      .select({ total: count() })
      .from(contacts)
      .where(and(...contactScope)),
    db
      .select({
        stage: contacts.pipelineStage,
        total: count(),
      })
      .from(contacts)
      .where(and(...contactScope))
      .groupBy(contacts.pipelineStage),
    db
      .select()
      .from(appointments)
      .where(and(...apptScope, gte(appointments.startsAt, start), lte(appointments.startsAt, end)))
      .orderBy(asc(appointments.startsAt)),
    db
      .select()
      .from(appointments)
      .where(
        and(
          ...apptScope,
          gte(appointments.startsAt, now),
          inArray(appointments.status, [...ACTIVE_APPOINTMENT_STATUSES]),
        ),
      )
      .orderBy(asc(appointments.startsAt))
      .limit(20),
    db
      .select()
      .from(clinicTasks)
      .where(and(...taskScope, eq(clinicTasks.status, 'open')))
      .orderBy(
        sql`CASE WHEN ${clinicTasks.priority} = 'urgent' THEN 0 WHEN ${clinicTasks.priority} = 'high' THEN 1 ELSE 2 END`,
        asc(clinicTasks.dueAt),
        desc(clinicTasks.createdAt),
      )
      .limit(20),
    db
      .select({
        sold: sum(clinicPackages.amount),
        collected: sum(clinicPackages.paidAmount),
        total: count(),
      })
      .from(clinicPackages)
      .where(
        and(
          eq(clinicPackages.organizationId, organizationId),
          sql`${clinicPackages.status} <> 'cancelled'`,
        ),
      ),
    db
      .select()
      .from(clinicNotes)
      .where(eq(clinicNotes.organizationId, organizationId))
      .orderBy(desc(clinicNotes.createdAt))
      .limit(12),
    db
      .select({
        status: appointments.status,
        total: count(),
      })
      .from(appointments)
      .where(and(...apptScope, gte(appointments.startsAt, start), lte(appointments.startsAt, end)))
      .groupBy(appointments.status),
    db
      .select({
        visited: sql<number>`COALESCE(SUM(CASE WHEN ${appointments.status} IN (${sql.join(
          VISITED_APPOINTMENT_STATUSES.map((s) => sql`${s}`),
          sql`, `,
        )}) THEN 1 ELSE 0 END), 0)`,
        noShow: sql<number>`COALESCE(SUM(CASE WHEN ${appointments.status} IN (${sql.join(
          NO_SHOW_APPOINTMENT_STATUSES.map((s) => sql`${s}`),
          sql`, `,
        )}) THEN 1 ELSE 0 END), 0)`,
        nextBooked: sql<number>`COALESCE(SUM(CASE WHEN ${appointments.startsAt} >= ${now} AND ${appointments.status} IN (${sql.join(
          ACTIVE_APPOINTMENT_STATUSES.map((s) => sql`${s}`),
          sql`, `,
        )}) THEN 1 ELSE 0 END), 0)`,
      })
      .from(appointments)
      .where(and(...apptScope)),
  ]);

  const attention: ClinicOverviewDto['attention'] = [];
  for (const task of openTasks) {
    if (task.priority === 'high' || task.priority === 'urgent') {
      attention.push({
        kind: 'task',
        id: task.id,
        title: task.title,
        detail: task.detail,
        href: task.href ?? '/clinic/tasks',
      });
    }
  }
  for (const appt of todayAppts) {
    if (appt.status === 'no_show' || appt.status === 'noshow') {
      attention.push({
        kind: 'appointment',
        id: appt.id,
        title: `${appt.patientName} marked no-show`,
        detail: appt.treatment,
        href: '/clinic/appointments',
      });
    } else if (appt.status === 'booked' && appt.startsAt < now) {
      attention.push({
        kind: 'appointment',
        id: appt.id,
        title: `${appt.patientName} is past appointment time`,
        detail: appt.treatment,
        href: '/clinic/appointments',
      });
    }
  }

  const pkgSummary = packageTotalsRows[0];
  const apptSummary = summaryRows[0];

  return {
    date: start.toISOString(),
    kpis: {
      patients: Number(patientCountRows[0]?.total ?? 0),
      appointmentsToday: todayAppts.length,
      openTasks: openTasks.length,
      revenueSold: Number(pkgSummary?.sold ?? 0),
      revenueCollected: Number(pkgSummary?.collected ?? 0),
      packages: Number(pkgSummary?.total ?? 0),
    },
    appointmentSummary: {
      visited: Number(apptSummary?.visited ?? 0),
      noShow: Number(apptSummary?.noShow ?? 0),
      nextBooked: Number(apptSummary?.nextBooked ?? 0),
    },
    funnel: funnelRows.map((row) => ({
      stage: row.stage,
      count: Number(row.total),
    })),
    today: todayAppts,
    upcoming: upcomingAppts,
    statusBreakdown: statusBreakdownRows.map((row) => ({
      status: row.status,
      count: Number(row.total),
    })),
    tasks: openTasks,
    attention: attention.slice(0, 8),
    activity: recentNotes,
  };
}

/** Returns contact counts grouped by pipelineStage for the organization. */
export async function getJourneyStats(
  db: AuraDatabase,
  organizationId: number,
  query: JourneyStatsQuery,
): Promise<{ total: number; stages: Array<{ stage: string; count: number }> }> {
  const filters = [eq(contacts.organizationId, organizationId)];
  if (query.branchId !== undefined) {
    filters.push(eq(contacts.branchId, query.branchId));
  } else if (query.branch && query.branch.trim()) {
    const normalized = normalizeBranch(query.branch) || query.branch.trim();
    const matchedBranches = await db
      .select({ id: branches.id })
      .from(branches)
      .where(
        and(
          eq(branches.organizationId, organizationId),
          sql`LOWER(${branches.name}) LIKE ${`%${normalized.toLowerCase()}%`}`,
        ),
      );
    const branchIds = matchedBranches.map((b) => b.id);
    if (branchIds.length === 0) {
      return { total: 0, stages: [] };
    }
    filters.push(inArray(contacts.branchId, branchIds));
  }

  const rows = await db
    .select({
      stage: contacts.pipelineStage,
      total: count(),
    })
    .from(contacts)
    .where(and(...filters))
    .groupBy(contacts.pipelineStage)
    .orderBy(desc(count()));

  const stages = rows.map((r) => ({ stage: r.stage, count: Number(r.total) }));
  const total = stages.reduce((acc, item) => acc + item.count, 0);
  return { total, stages };
}

/** Lists tenant-scoped appointments with filtering and pagination. */
export async function listAppointments(
  db: AuraDatabase,
  organizationId: number,
  query: ListAppointmentsQuery,
): Promise<PaginatedResult<Appointment>> {
  const filters = [eq(appointments.organizationId, organizationId)];

  if (query.branchId !== undefined) {
    filters.push(eq(appointments.branchId, query.branchId));
  }
  const branchPred = buildBranchNamePredicate(query.branch);
  if (branchPred) filters.push(branchPred);

  if (query.status) {
    filters.push(eq(appointments.status, query.status));
  }
  if (query.contactId !== undefined) {
    filters.push(eq(appointments.contactId, query.contactId));
  }
  if (query.from) {
    filters.push(gte(appointments.startsAt, parseDateOrThrow(query.from, new Date())));
  }
  if (query.to) {
    filters.push(lte(appointments.startsAt, parseDateOrThrow(query.to, new Date(), true)));
  }
  if (query.search) {
    const term = `%${query.search.toLowerCase()}%`;
    const searchClause = or(
      sql`LOWER(${appointments.patientName}) LIKE ${term}`,
      sql`LOWER(COALESCE(${appointments.phone}, '')) LIKE ${term}`,
      sql`LOWER(COALESCE(${appointments.email}, '')) LIKE ${term}`,
      sql`LOWER(COALESCE(${appointments.treatment}, '')) LIKE ${term}`,
    );
    if (searchClause) filters.push(searchClause);
  }

  const whereClause = and(...filters);
  const offset = (query.page - 1) * query.limit;

  const [totalRow, items] = await Promise.all([
    db.select({ total: count() }).from(appointments).where(whereClause),
    db
      .select()
      .from(appointments)
      .where(whereClause)
      .orderBy(desc(appointments.startsAt))
      .limit(query.limit)
      .offset(offset),
  ]);

  return {
    items,
    total: Number(totalRow[0]?.total ?? 0),
  };
}

/** Creates a clinic appointment and optionally syncs it to Cal.com when configured. */
export async function createAppointment(
  db: AuraDatabase,
  actor: AuthActor,
  input: CreateAppointmentBody,
  encryptionKey: string,
  ipAddress?: string,
): Promise<{ appointment: Appointment; calMeta: CalSyncMeta }> {
  const [branchRow, contactRow] = await Promise.all([
    assertBranchInOrg(db, actor.organizationId, input.branchId),
    assertContactInOrg(db, actor.organizationId, input.contactId),
  ]);

  const resolvedBranchName =
    normalizeBranch(input.branchName ?? branchRow?.name) ||
    input.branchName ||
    branchRow?.name ||
    null;

  let calUid: string | null = null;
  let externalUri: string | null = null;
  let bookingMetadata: Record<string, unknown> | null = null;
  let bookingCreatedAt: Date | null = null;
  let resolvedProvider = input.provider ?? null;
  let resolvedConcern = input.concern ?? input.treatment ?? null;
  let resolvedSource = input.source ?? 'Manual';
  const calMeta: CalSyncMeta = { calSynced: false };

  if (input.syncToCal) {
    const apiKey = await resolveOrgCalApiKey(db, actor.organizationId, encryptionKey);
    if (apiKey) {
      const calRes = await createCalBooking({
        apiKey,
        category: input.calCategory,
        patientName: input.patientName,
        email: input.email ?? contactRow?.email ?? null,
        phone: input.phone ?? contactRow?.phone ?? null,
        startsAt: input.startsAt,
        treatment: input.treatment ?? null,
        branch: resolvedBranchName,
        notes: input.notes ?? null,
      });

      if (calRes.ok) {
        calMeta.calSynced = true;
        calUid = calRes.data.uid || null;
        externalUri = calRes.data.uid ? `cal_${calRes.data.uid}` : null;
        const fields = resolveBookingFields(calRes.data);
        bookingMetadata = { ...fields.metadata, cal_uid: calRes.data.uid };
        bookingCreatedAt = fields.bookingCreatedAt ?? new Date();
        resolvedProvider = resolvedProvider ?? fields.provider;
        resolvedConcern = resolvedConcern ?? fields.concern;
        resolvedSource = input.source ?? fields.source;
      } else {
        calMeta.calError = calRes.error;
      }
    }
  }

  const [inserted] = await db
    .insert(appointments)
    .values({
      organizationId: actor.organizationId,
      branchId: input.branchId ?? null,
      contactId: input.contactId ?? null,
      patientName: input.patientName,
      phone: input.phone ?? contactRow?.phone ?? null,
      email: input.email ?? contactRow?.email ?? null,
      treatment: input.treatment ?? null,
      branchName: resolvedBranchName,
      provider: resolvedProvider,
      concern: resolvedConcern,
      source: resolvedSource,
      externalUri,
      calUid,
      bookingMetadata,
      bookingCreatedAt,
      startsAt: input.startsAt,
      durationMin: input.durationMin,
      status: input.status,
      notes: input.notes ?? null,
      amount: input.amount ?? '0.00',
    })
    .$returningId();

  if (!inserted?.id) {
    throw new AppError(500, 'APPOINTMENT_CREATE_FAILED', 'Failed to create appointment');
  }

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'clinic.appointment_created',
    resourceType: 'appointment',
    resourceId: inserted.id,
    ipAddress,
    metadata: { status: input.status, calSynced: calMeta.calSynced },
  });

  const [created] = await db
    .select()
    .from(appointments)
    .where(and(eq(appointments.id, inserted.id), eq(appointments.organizationId, actor.organizationId)))
    .limit(1);

  if (!created) {
    throw new AppError(500, 'APPOINTMENT_LOOKUP_FAILED', 'Unable to load created appointment');
  }

  return { appointment: created, calMeta };
}

/** Updates an appointment and propagates reschedules/cancellations to Cal.com when linked. */
export async function updateAppointment(
  db: AuraDatabase,
  actor: AuthActor,
  appointmentId: number,
  input: UpdateAppointmentBody,
  encryptionKey: string,
  ipAddress?: string,
): Promise<{ appointment: Appointment; calMeta: CalSyncMeta }> {
  const [existing] = await db
    .select()
    .from(appointments)
    .where(and(eq(appointments.id, appointmentId), eq(appointments.organizationId, actor.organizationId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found');
  }

  const branchRow = await assertBranchInOrg(db, actor.organizationId, input.branchId);
  await assertContactInOrg(db, actor.organizationId, input.contactId);

  const calMeta: CalSyncMeta = { calSynced: false };
  const isCancelling = input.status === 'cancelled' && existing.status !== 'cancelled';
  const isRescheduling =
    input.startsAt !== undefined && input.startsAt.getTime() !== existing.startsAt.getTime();

  if (input.syncCal && (isCancelling || isRescheduling)) {
    const apiKey = await resolveOrgCalApiKey(db, actor.organizationId, encryptionKey);
    if (apiKey) {
      const uid = await resolveCalBookingUid(existing, apiKey);
      if (uid) {
        if (isCancelling) {
          const res = await cancelCalBooking(apiKey, uid, input.cancellationReason);
          calMeta.calSynced = res.ok;
          if (!res.ok) calMeta.calError = res.error;
        } else if (isRescheduling && input.startsAt) {
          const res = await rescheduleCalBooking(apiKey, uid, input.startsAt);
          calMeta.calSynced = res.ok;
          if (!res.ok) calMeta.calError = res.error;
        }
      }
    }
  }

  const updates: Partial<typeof appointments.$inferInsert> = {};
  if (input.contactId !== undefined) updates.contactId = input.contactId;
  if (input.branchId !== undefined) updates.branchId = input.branchId;
  if (input.patientName !== undefined) updates.patientName = input.patientName;
  if (input.phone !== undefined) updates.phone = input.phone;
  if (input.email !== undefined) updates.email = input.email;
  if (input.treatment !== undefined) updates.treatment = input.treatment;
  if (input.branchName !== undefined) {
    updates.branchName = input.branchName
      ? normalizeBranch(input.branchName) || input.branchName
      : null;
  } else if (branchRow) {
    updates.branchName = normalizeBranch(branchRow.name) || branchRow.name;
  }
  if (input.provider !== undefined) updates.provider = input.provider;
  if (input.concern !== undefined) updates.concern = input.concern;
  if (input.source !== undefined) updates.source = input.source;
  if (input.startsAt !== undefined) updates.startsAt = input.startsAt;
  if (input.durationMin !== undefined) updates.durationMin = input.durationMin;
  if (input.status !== undefined) updates.status = input.status;
  if (input.notes !== undefined) updates.notes = input.notes;
  if (input.amount !== undefined) updates.amount = input.amount;

  if (Object.keys(updates).length > 0) {
    await db
      .update(appointments)
      .set(updates)
      .where(
        and(eq(appointments.id, appointmentId), eq(appointments.organizationId, actor.organizationId)),
      );
  }

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'clinic.appointment_updated',
    resourceType: 'appointment',
    resourceId: appointmentId,
    ipAddress,
    metadata: { status: input.status, calSynced: calMeta.calSynced },
  });

  const [updated] = await db
    .select()
    .from(appointments)
    .where(and(eq(appointments.id, appointmentId), eq(appointments.organizationId, actor.organizationId)))
    .limit(1);

  if (!updated) {
    throw new AppError(404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found');
  }

  return { appointment: updated, calMeta };
}

/** Deletes a tenant-scoped appointment. */
export async function deleteAppointment(
  db: AuraDatabase,
  actor: AuthActor,
  appointmentId: number,
  ipAddress?: string,
): Promise<void> {
  const [existing] = await db
    .select({ id: appointments.id })
    .from(appointments)
    .where(and(eq(appointments.id, appointmentId), eq(appointments.organizationId, actor.organizationId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found');
  }

  await db
    .delete(appointments)
    .where(and(eq(appointments.id, appointmentId), eq(appointments.organizationId, actor.organizationId)));

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'clinic.appointment_deleted',
    resourceType: 'appointment',
    resourceId: appointmentId,
    ipAddress,
  });
}

/**
 * Atomically marks an appointment as completed and creates a linked clinic_visits record
 * inside a single database transaction.
 */
export async function completeAppointment(
  db: AuraDatabase,
  actor: AuthActor,
  appointmentId: number,
  input: CompleteAppointmentBody,
  ipAddress?: string,
): Promise<{ appointment: Appointment; visit: ClinicVisit }> {
  const branchRow = await assertBranchInOrg(db, actor.organizationId, input.branchId);

  const result = await db.transaction(async (tx) => {
    const [appt] = await tx
      .select()
      .from(appointments)
      .where(
        and(eq(appointments.id, appointmentId), eq(appointments.organizationId, actor.organizationId)),
      )
      .limit(1);

    if (!appt) {
      throw new AppError(404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found');
    }

    await tx
      .update(appointments)
      .set({ status: 'completed' })
      .where(
        and(eq(appointments.id, appointmentId), eq(appointments.organizationId, actor.organizationId)),
      );

    const visitBranchName =
      input.branchName !== undefined
        ? input.branchName
          ? normalizeBranch(input.branchName) || input.branchName
          : null
        : branchRow
          ? normalizeBranch(branchRow.name) || branchRow.name
          : appt.branchName;

    const [visitInserted] = await tx
      .insert(clinicVisits)
      .values({
        organizationId: actor.organizationId,
        branchId: input.branchId !== undefined ? input.branchId : appt.branchId,
        contactId: appt.contactId,
        appointmentId: appt.id,
        patientName: appt.patientName,
        phone: appt.phone,
        branchName: visitBranchName,
        provider: input.provider !== undefined ? input.provider : appt.provider,
        visitType: input.visitType,
        visitDate: input.visitDate ?? appt.startsAt,
        notes: input.notes ?? null,
        outcome: input.outcome ?? null,
        nextSteps: input.nextSteps ?? null,
      })
      .$returningId();

    if (!visitInserted?.id) {
      throw new AppError(500, 'VISIT_CREATE_FAILED', 'Failed to record clinic visit');
    }

    const [updatedAppt] = await tx
      .select()
      .from(appointments)
      .where(
        and(eq(appointments.id, appointmentId), eq(appointments.organizationId, actor.organizationId)),
      )
      .limit(1);

    const [createdVisit] = await tx
      .select()
      .from(clinicVisits)
      .where(
        and(eq(clinicVisits.id, visitInserted.id), eq(clinicVisits.organizationId, actor.organizationId)),
      )
      .limit(1);

    if (!updatedAppt || !createdVisit) {
      throw new AppError(500, 'COMPLETE_LOOKUP_FAILED', 'Unable to load completed visit records');
    }

    return { appointment: updatedAppt, visit: createdVisit };
  });

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'clinic.appointment_completed',
    resourceType: 'appointment',
    resourceId: appointmentId,
    ipAddress,
    metadata: { visitId: result.visit.id, visitType: input.visitType },
  });

  return result;
}

/** Lists clinical visits scoped by organization with date/contact/branch filters. */
export async function listVisits(
  db: AuraDatabase,
  organizationId: number,
  query: ListVisitsQuery,
): Promise<PaginatedResult<ClinicVisit>> {
  const filters = [eq(clinicVisits.organizationId, organizationId)];
  if (query.contactId !== undefined) filters.push(eq(clinicVisits.contactId, query.contactId));
  if (query.branchId !== undefined) filters.push(eq(clinicVisits.branchId, query.branchId));
  if (query.branch) {
    const normalized = normalizeBranch(query.branch) || query.branch.trim();
    filters.push(sql`LOWER(${clinicVisits.branchName}) LIKE ${`%${normalized.toLowerCase()}%`}`);
  }
  if (query.from) filters.push(gte(clinicVisits.visitDate, parseDateOrThrow(query.from, new Date())));
  if (query.to) filters.push(lte(clinicVisits.visitDate, parseDateOrThrow(query.to, new Date(), true)));

  const whereClause = and(...filters);
  const offset = (query.page - 1) * query.limit;

  const [totalRow, items] = await Promise.all([
    db.select({ total: count() }).from(clinicVisits).where(whereClause),
    db
      .select()
      .from(clinicVisits)
      .where(whereClause)
      .orderBy(desc(clinicVisits.visitDate))
      .limit(query.limit)
      .offset(offset),
  ]);

  return { items, total: Number(totalRow[0]?.total ?? 0) };
}

/** Creates a clinical visit record scoped to the actor's organization. */
export async function createVisit(
  db: AuraDatabase,
  actor: AuthActor,
  input: CreateVisitBody,
  ipAddress?: string,
): Promise<ClinicVisit> {
  const [branchRow, contactRow] = await Promise.all([
    assertBranchInOrg(db, actor.organizationId, input.branchId),
    assertContactInOrg(db, actor.organizationId, input.contactId),
    assertAppointmentInOrg(db, actor.organizationId, input.appointmentId),
  ]);

  const contactFullName = contactRow
    ? `${contactRow.firstName} ${contactRow.lastName}`.trim() || null
    : null;

  const [inserted] = await db
    .insert(clinicVisits)
    .values({
      organizationId: actor.organizationId,
      branchId: input.branchId ?? contactRow?.branchId ?? null,
      contactId: input.contactId ?? null,
      appointmentId: input.appointmentId ?? null,
      patientName: input.patientName ?? contactFullName,
      phone: input.phone ?? contactRow?.phone ?? null,
      branchName:
        input.branchName !== undefined
          ? input.branchName
            ? normalizeBranch(input.branchName) || input.branchName
            : null
          : branchRow
            ? normalizeBranch(branchRow.name) || branchRow.name
            : null,
      provider: input.provider ?? null,
      visitType: input.visitType,
      visitDate: input.visitDate,
      notes: input.notes ?? null,
      outcome: input.outcome ?? null,
      nextSteps: input.nextSteps ?? null,
    })
    .$returningId();

  if (!inserted?.id) {
    throw new AppError(500, 'VISIT_CREATE_FAILED', 'Failed to create visit');
  }

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'clinic.visit_created',
    resourceType: 'visit',
    resourceId: inserted.id,
    ipAddress,
  });

  const [created] = await db
    .select()
    .from(clinicVisits)
    .where(and(eq(clinicVisits.id, inserted.id), eq(clinicVisits.organizationId, actor.organizationId)))
    .limit(1);

  if (!created) throw new AppError(500, 'VISIT_LOOKUP_FAILED', 'Unable to load created visit');
  return created;
}

/** Updates a tenant-scoped clinical visit. */
export async function updateVisit(
  db: AuraDatabase,
  actor: AuthActor,
  visitId: number,
  input: UpdateVisitBody,
  ipAddress?: string,
): Promise<ClinicVisit> {
  const [existing] = await db
    .select()
    .from(clinicVisits)
    .where(and(eq(clinicVisits.id, visitId), eq(clinicVisits.organizationId, actor.organizationId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'VISIT_NOT_FOUND', 'Visit not found');
  }

  const [branchRow] = await Promise.all([
    assertBranchInOrg(db, actor.organizationId, input.branchId),
    assertContactInOrg(db, actor.organizationId, input.contactId),
    assertAppointmentInOrg(db, actor.organizationId, input.appointmentId),
  ]);

  const updates: Partial<typeof clinicVisits.$inferInsert> = {};
  if (input.contactId !== undefined) updates.contactId = input.contactId;
  if (input.appointmentId !== undefined) updates.appointmentId = input.appointmentId;
  if (input.branchId !== undefined) updates.branchId = input.branchId;
  if (input.patientName !== undefined) updates.patientName = input.patientName;
  if (input.phone !== undefined) updates.phone = input.phone;
  if (input.branchName !== undefined) {
    updates.branchName = input.branchName
      ? normalizeBranch(input.branchName) || input.branchName
      : null;
  } else if (branchRow) {
    updates.branchName = normalizeBranch(branchRow.name) || branchRow.name;
  }
  if (input.provider !== undefined) updates.provider = input.provider;
  if (input.visitType !== undefined) updates.visitType = input.visitType;
  if (input.visitDate !== undefined) updates.visitDate = input.visitDate;
  if (input.notes !== undefined) updates.notes = input.notes;
  if (input.outcome !== undefined) updates.outcome = input.outcome;
  if (input.nextSteps !== undefined) updates.nextSteps = input.nextSteps;

  if (Object.keys(updates).length > 0) {
    await db
      .update(clinicVisits)
      .set(updates)
      .where(and(eq(clinicVisits.id, visitId), eq(clinicVisits.organizationId, actor.organizationId)));
  }

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'clinic.visit_updated',
    resourceType: 'visit',
    resourceId: visitId,
    ipAddress,
  });

  const [updated] = await db
    .select()
    .from(clinicVisits)
    .where(and(eq(clinicVisits.id, visitId), eq(clinicVisits.organizationId, actor.organizationId)))
    .limit(1);

  if (!updated) throw new AppError(404, 'VISIT_NOT_FOUND', 'Visit not found');
  return updated;
}

/** Deletes a tenant-scoped clinical visit. */
export async function deleteVisit(
  db: AuraDatabase,
  actor: AuthActor,
  visitId: number,
  ipAddress?: string,
): Promise<void> {
  const [existing] = await db
    .select({ id: clinicVisits.id })
    .from(clinicVisits)
    .where(and(eq(clinicVisits.id, visitId), eq(clinicVisits.organizationId, actor.organizationId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'VISIT_NOT_FOUND', 'Visit not found');
  }

  await db
    .delete(clinicVisits)
    .where(and(eq(clinicVisits.id, visitId), eq(clinicVisits.organizationId, actor.organizationId)));

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'clinic.visit_deleted',
    resourceType: 'visit',
    resourceId: visitId,
    ipAddress,
  });
}

/** Lists clinic follow-up tasks scoped by organization. */
export async function listTasks(
  db: AuraDatabase,
  organizationId: number,
  query: ListTasksQuery,
): Promise<PaginatedResult<ClinicTask>> {
  const filters = [eq(clinicTasks.organizationId, organizationId)];
  if (query.status) filters.push(eq(clinicTasks.status, query.status));
  if (query.priority) filters.push(eq(clinicTasks.priority, query.priority));
  if (query.branchId !== undefined) filters.push(eq(clinicTasks.branchId, query.branchId));
  if (query.contactId !== undefined) filters.push(eq(clinicTasks.contactId, query.contactId));
  if (query.assignedUserId !== undefined) {
    filters.push(eq(clinicTasks.assignedUserId, query.assignedUserId));
  }

  const whereClause = and(...filters);
  const offset = (query.page - 1) * query.limit;

  const [totalRow, items] = await Promise.all([
    db.select({ total: count() }).from(clinicTasks).where(whereClause),
    db
      .select()
      .from(clinicTasks)
      .where(whereClause)
      .orderBy(desc(clinicTasks.createdAt))
      .limit(query.limit)
      .offset(offset),
  ]);

  return { items, total: Number(totalRow[0]?.total ?? 0) };
}

/** Creates a clinic follow-up task scoped to the organization. */
export async function createTask(
  db: AuraDatabase,
  actor: AuthActor,
  input: CreateTaskBody,
  ipAddress?: string,
): Promise<ClinicTask> {
  await Promise.all([
    assertBranchInOrg(db, actor.organizationId, input.branchId),
    assertContactInOrg(db, actor.organizationId, input.contactId),
    assertUserInOrg(db, actor.organizationId, input.assignedUserId),
  ]);

  const [inserted] = await db
    .insert(clinicTasks)
    .values({
      organizationId: actor.organizationId,
      branchId: input.branchId ?? null,
      contactId: input.contactId ?? null,
      assignedUserId: input.assignedUserId ?? null,
      title: input.title,
      detail: input.detail ?? null,
      priority: input.priority,
      status: input.status,
      dueAt: input.dueAt ?? null,
      href: input.href ?? null,
    })
    .$returningId();

  if (!inserted?.id) {
    throw new AppError(500, 'TASK_CREATE_FAILED', 'Failed to create task');
  }

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'clinic.task_created',
    resourceType: 'task',
    resourceId: inserted.id,
    ipAddress,
  });

  const [created] = await db
    .select()
    .from(clinicTasks)
    .where(and(eq(clinicTasks.id, inserted.id), eq(clinicTasks.organizationId, actor.organizationId)))
    .limit(1);

  if (!created) throw new AppError(500, 'TASK_LOOKUP_FAILED', 'Unable to load created task');
  return created;
}

/** Updates a tenant-scoped clinic task. */
export async function updateTask(
  db: AuraDatabase,
  actor: AuthActor,
  taskId: number,
  input: UpdateTaskBody,
  ipAddress?: string,
): Promise<ClinicTask> {
  const [existing] = await db
    .select()
    .from(clinicTasks)
    .where(and(eq(clinicTasks.id, taskId), eq(clinicTasks.organizationId, actor.organizationId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
  }

  await Promise.all([
    assertBranchInOrg(db, actor.organizationId, input.branchId),
    assertContactInOrg(db, actor.organizationId, input.contactId),
    assertUserInOrg(db, actor.organizationId, input.assignedUserId),
  ]);

  const updates: Partial<typeof clinicTasks.$inferInsert> = {};
  if (input.branchId !== undefined) updates.branchId = input.branchId;
  if (input.contactId !== undefined) updates.contactId = input.contactId;
  if (input.assignedUserId !== undefined) updates.assignedUserId = input.assignedUserId;
  if (input.title !== undefined) updates.title = input.title;
  if (input.detail !== undefined) updates.detail = input.detail;
  if (input.priority !== undefined) updates.priority = input.priority;
  if (input.status !== undefined) updates.status = input.status;
  if (input.dueAt !== undefined) updates.dueAt = input.dueAt;
  if (input.href !== undefined) updates.href = input.href;

  if (Object.keys(updates).length > 0) {
    await db
      .update(clinicTasks)
      .set(updates)
      .where(and(eq(clinicTasks.id, taskId), eq(clinicTasks.organizationId, actor.organizationId)));
  }

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'clinic.task_updated',
    resourceType: 'task',
    resourceId: taskId,
    ipAddress,
    metadata: { status: input.status },
  });

  const [updated] = await db
    .select()
    .from(clinicTasks)
    .where(and(eq(clinicTasks.id, taskId), eq(clinicTasks.organizationId, actor.organizationId)))
    .limit(1);

  if (!updated) throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found');
  return updated;
}

/** Lists patient reviews scoped by organization. */
export async function listReviews(
  db: AuraDatabase,
  organizationId: number,
  query: ListReviewsQuery,
): Promise<PaginatedResult<ClinicReview>> {
  const filters = [eq(clinicReviews.organizationId, organizationId)];
  if (query.status) filters.push(eq(clinicReviews.status, query.status));
  if (query.branchName) {
    const normalized = normalizeBranch(query.branchName) || query.branchName.trim();
    filters.push(sql`LOWER(${clinicReviews.branchName}) LIKE ${`%${normalized.toLowerCase()}%`}`);
  }
  if (query.minRating !== undefined) {
    filters.push(gte(clinicReviews.rating, query.minRating));
  }

  const whereClause = and(...filters);
  const offset = (query.page - 1) * query.limit;

  const [totalRow, items] = await Promise.all([
    db.select({ total: count() }).from(clinicReviews).where(whereClause),
    db
      .select()
      .from(clinicReviews)
      .where(whereClause)
      .orderBy(desc(clinicReviews.createdAt))
      .limit(query.limit)
      .offset(offset),
  ]);

  return { items, total: Number(totalRow[0]?.total ?? 0) };
}

/** Records a new patient review in the organization. */
export async function createReview(
  db: AuraDatabase,
  actor: AuthActor,
  input: CreateReviewBody,
  ipAddress?: string,
): Promise<ClinicReview> {
  await assertContactInOrg(db, actor.organizationId, input.contactId);

  const [inserted] = await db
    .insert(clinicReviews)
    .values({
      organizationId: actor.organizationId,
      contactId: input.contactId ?? null,
      author: input.author,
      rating: input.rating,
      channel: input.channel,
      body: input.body,
      branchName: input.branchName
        ? normalizeBranch(input.branchName) || input.branchName
        : null,
      sourceUrl: input.sourceUrl ?? null,
      externalId: input.externalId ?? null,
    })
    .$returningId();

  if (!inserted?.id) {
    throw new AppError(500, 'REVIEW_CREATE_FAILED', 'Failed to create review');
  }

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'clinic.review_created',
    resourceType: 'review',
    resourceId: inserted.id,
    ipAddress,
  });

  const [created] = await db
    .select()
    .from(clinicReviews)
    .where(and(eq(clinicReviews.id, inserted.id), eq(clinicReviews.organizationId, actor.organizationId)))
    .limit(1);

  if (!created) throw new AppError(500, 'REVIEW_LOOKUP_FAILED', 'Unable to load created review');
  return created;
}

/** Saves an official clinic reply to a patient review (admin or leader only). */
export async function replyToReview(
  db: AuraDatabase,
  actor: AuthActor,
  reviewId: number,
  reply: string,
  ipAddress?: string,
): Promise<ClinicReview> {
  const [existing] = await db
    .select()
    .from(clinicReviews)
    .where(and(eq(clinicReviews.id, reviewId), eq(clinicReviews.organizationId, actor.organizationId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'REVIEW_NOT_FOUND', 'Review not found');
  }

  await db
    .update(clinicReviews)
    .set({ reply, status: 'replied' })
    .where(and(eq(clinicReviews.id, reviewId), eq(clinicReviews.organizationId, actor.organizationId)));

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'clinic.review_replied',
    resourceType: 'review',
    resourceId: reviewId,
    ipAddress,
  });

  const [updated] = await db
    .select()
    .from(clinicReviews)
    .where(and(eq(clinicReviews.id, reviewId), eq(clinicReviews.organizationId, actor.organizationId)))
    .limit(1);

  if (!updated) throw new AppError(404, 'REVIEW_NOT_FOUND', 'Review not found');
  return updated;
}

/** Returns organization clinic settings, falling back to org profile & branch defaults. */
export async function getClinicSettings(
  db: AuraDatabase,
  organizationId: number,
): Promise<Omit<ClinicSetting, 'id' | 'updatedAt'> & { id?: number; updatedAt?: Date }> {
  const [existing] = await db
    .select()
    .from(clinicSettings)
    .where(eq(clinicSettings.organizationId, organizationId))
    .limit(1);

  if (existing) {
    return existing;
  }

  const [[org], orgBranches] = await Promise.all([
    db.select().from(organizations).where(eq(organizations.id, organizationId)).limit(1),
    db
      .select()
      .from(branches)
      .where(and(eq(branches.organizationId, organizationId), eq(branches.isActive, true)))
      .orderBy(desc(branches.isDefault), asc(branches.id)),
  ]);

  return {
    organizationId,
    clinicName: org?.name ?? 'Aura Laser & Cosmetic Clinic',
    tagline: null,
    contactInfo: null,
    website: org?.website ?? null,
    phone: null,
    branchesConfig: orgBranches.map((b) => ({
      id: b.id,
      name: b.name,
      code: b.code,
      city: b.city,
      address: b.address,
      phone: b.phone,
      isDefault: b.isDefault,
    })),
    treatments: [],
    hours: {},
    aiNotes: '',
    consentConfig: {},
  };
}

/** Upserts organization clinic settings (admin only). */
export async function updateClinicSettings(
  db: AuraDatabase,
  actor: AuthActor,
  input: UpdateClinicSettingsBody,
  ipAddress?: string,
): Promise<ClinicSetting> {
  const current = await getClinicSettings(db, actor.organizationId);

  const nextValues = {
    organizationId: actor.organizationId,
    clinicName: input.clinicName !== undefined ? input.clinicName : current.clinicName,
    tagline: input.tagline !== undefined ? input.tagline : current.tagline,
    contactInfo: input.contactInfo !== undefined ? input.contactInfo : current.contactInfo,
    website: input.website !== undefined ? input.website : current.website,
    phone: input.phone !== undefined ? input.phone : current.phone,
    branchesConfig:
      input.branchesConfig !== undefined ? input.branchesConfig : (current.branchesConfig ?? []),
    treatments: input.treatments !== undefined ? input.treatments : (current.treatments ?? []),
    hours: input.hours !== undefined ? input.hours : (current.hours ?? {}),
    aiNotes: input.aiNotes !== undefined ? input.aiNotes : current.aiNotes,
    consentConfig:
      input.consentConfig !== undefined ? input.consentConfig : (current.consentConfig ?? {}),
  };

  await db
    .insert(clinicSettings)
    .values(nextValues)
    .onDuplicateKeyUpdate({
      set: {
        clinicName: nextValues.clinicName,
        tagline: nextValues.tagline,
        contactInfo: nextValues.contactInfo,
        website: nextValues.website,
        phone: nextValues.phone,
        branchesConfig: nextValues.branchesConfig,
        treatments: nextValues.treatments,
        hours: nextValues.hours,
        aiNotes: nextValues.aiNotes,
        consentConfig: nextValues.consentConfig,
      },
    });

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'clinic.settings_updated',
    resourceType: 'clinic_settings',
    resourceId: actor.organizationId,
    ipAddress,
  });

  const [saved] = await db
    .select()
    .from(clinicSettings)
    .where(eq(clinicSettings.organizationId, actor.organizationId))
    .limit(1);

  if (!saved) {
    throw new AppError(500, 'SETTINGS_SAVE_FAILED', 'Unable to load saved clinic settings');
  }
  return saved;
}

/** Identifies patients/contacts without recent clinic visits or appointments within the given day window. */
export async function getRetentionCandidates(
  db: AuraDatabase,
  organizationId: number,
  query: RetentionQuery,
): Promise<{
  days: number;
  cutoffDate: string;
  patients: Array<{
    id: number;
    firstName: string;
    lastName: string;
    phone: string | null;
    email: string | null;
    branchId: number | null;
    pipelineStage: string;
    lastVisitAt: Date | null;
    lastAppointmentAt: Date | null;
    lastActivityAt: Date | null;
    lastPackage: string | null;
  }>;
}> {
  const cutoff = new Date(Date.now() - query.days * 24 * 60 * 60 * 1000);
  const contactFilters = [eq(contacts.organizationId, organizationId)];
  if (query.branchId !== undefined) {
    contactFilters.push(eq(contacts.branchId, query.branchId));
  }

  const [orgContacts, visitMaxRows, apptMaxRows, pkgRows] = await Promise.all([
    db
      .select({
        id: contacts.id,
        firstName: contacts.firstName,
        lastName: contacts.lastName,
        phone: contacts.phone,
        email: contacts.email,
        branchId: contacts.branchId,
        pipelineStage: contacts.pipelineStage,
      })
      .from(contacts)
      .where(and(...contactFilters)),
    db
      .select({
        contactId: clinicVisits.contactId,
        lastVisitAt: sql<Date | string | null>`MAX(${clinicVisits.visitDate})`,
      })
      .from(clinicVisits)
      .where(
        and(
          eq(clinicVisits.organizationId, organizationId),
          sql`${clinicVisits.contactId} IS NOT NULL`,
        ),
      )
      .groupBy(clinicVisits.contactId),
    db
      .select({
        contactId: appointments.contactId,
        lastAppointmentAt: sql<Date | string | null>`MAX(${appointments.startsAt})`,
      })
      .from(appointments)
      .where(
        and(
          eq(appointments.organizationId, organizationId),
          sql`${appointments.contactId} IS NOT NULL`,
          sql`${appointments.status} <> 'cancelled'`,
        ),
      )
      .groupBy(appointments.contactId),
    db
      .select({
        contactId: clinicPackages.contactId,
        name: clinicPackages.name,
        createdAt: clinicPackages.createdAt,
      })
      .from(clinicPackages)
      .where(eq(clinicPackages.organizationId, organizationId))
      .orderBy(desc(clinicPackages.createdAt)),
  ]);

  const visitMap = new Map<number, Date>();
  for (const row of visitMaxRows) {
    if (row.contactId !== null && row.lastVisitAt) {
      const d = new Date(row.lastVisitAt);
      if (!Number.isNaN(d.getTime())) visitMap.set(row.contactId, d);
    }
  }

  const apptMap = new Map<number, Date>();
  for (const row of apptMaxRows) {
    if (row.contactId !== null && row.lastAppointmentAt) {
      const d = new Date(row.lastAppointmentAt);
      if (!Number.isNaN(d.getTime())) apptMap.set(row.contactId, d);
    }
  }

  const pkgMap = new Map<number, string>();
  for (const row of pkgRows) {
    if (!pkgMap.has(row.contactId)) {
      pkgMap.set(row.contactId, row.name);
    }
  }

  const dormant = orgContacts
    .map((c) => {
      const lastVisitAt = visitMap.get(c.id) ?? null;
      const lastAppointmentAt = apptMap.get(c.id) ?? null;
      const lastActivityAt =
        lastVisitAt && lastAppointmentAt
          ? lastVisitAt >= lastAppointmentAt
            ? lastVisitAt
            : lastAppointmentAt
          : (lastVisitAt ?? lastAppointmentAt);

      return {
        ...c,
        lastVisitAt,
        lastAppointmentAt,
        lastActivityAt,
        lastPackage: pkgMap.get(c.id) ?? null,
      };
    })
    .filter((item) => item.lastActivityAt === null || item.lastActivityAt < cutoff)
    .sort((a, b) => {
      if (a.lastActivityAt === null && b.lastActivityAt === null) return a.id - b.id;
      if (a.lastActivityAt === null) return -1;
      if (b.lastActivityAt === null) return 1;
      return a.lastActivityAt.getTime() - b.lastActivityAt.getTime();
    })
    .slice(0, query.limit);

  return {
    days: query.days,
    cutoffDate: cutoff.toISOString(),
    patients: dormant,
  };
}

/** Aggregates Clinic OS appointment, visit, package, contact, call, and review metrics for a date window. */
export async function getClinicReports(
  db: AuraDatabase,
  organizationId: number,
  query: ReportsQuery,
): Promise<{
  range: { from: string; to: string };
  appointments: {
    total: number;
    byStatus: Array<{ status: string; count: number }>;
    byBranch: Array<{ branch: string; count: number }>;
    byTreatment: Array<{ treatment: string; count: number }>;
  };
  visits: {
    total: number;
    byType: Array<{ visitType: string; count: number }>;
  };
  packages: {
    total: number;
    revenueSold: number;
    revenueCollected: number;
  };
  contacts: {
    totalCreated: number;
    byStage: Array<{ stage: string; count: number }>;
  };
  calls: {
    total: number;
    totalDurationSecs: number;
  };
  reviews: {
    total: number;
    averageRating: number;
  };
}> {
  const now = new Date();
  const days = query.days ?? 30;
  const defaultFrom = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const defaultTo = new Date(Math.ceil(now.getTime() / 1000) * 1000);
  const from = parseDateOrThrow(query.from, defaultFrom);
  const to = parseDateOrThrow(query.to, defaultTo, true);

  if (from > to) {
    throw new AppError(400, 'INVALID_RANGE', '`from` must be before `to`');
  }

  const apptFilters = [
    eq(appointments.organizationId, organizationId),
    gte(appointments.startsAt, from),
    lte(appointments.startsAt, to),
  ];
  const visitFilters = [
    eq(clinicVisits.organizationId, organizationId),
    gte(clinicVisits.visitDate, from),
    lte(clinicVisits.visitDate, to),
  ];
  const contactFilters = [
    eq(contacts.organizationId, organizationId),
    gte(contacts.createdAt, from),
    query.to ? lte(contacts.createdAt, to) : sql`${contacts.createdAt} <= NOW()`,
  ];
  const callFilters = [
    eq(calls.organizationId, organizationId),
    gte(calls.startedAt, from),
    lte(calls.startedAt, to),
  ];

  if (query.branchId !== undefined) {
    apptFilters.push(eq(appointments.branchId, query.branchId));
    visitFilters.push(eq(clinicVisits.branchId, query.branchId));
    contactFilters.push(eq(contacts.branchId, query.branchId));
    callFilters.push(eq(calls.branchId, query.branchId));
  }

  const [
    apptByStatusRows,
    apptByBranchRows,
    apptByTreatmentRows,
    visitByTypeRows,
    pkgTotalsRows,
    contactStageRows,
    callStatsRows,
    reviewStatsRows,
  ] = await Promise.all([
    db
      .select({ status: appointments.status, total: count() })
      .from(appointments)
      .where(and(...apptFilters))
      .groupBy(appointments.status),
    db
      .select({
        branch: sql<string>`COALESCE(${appointments.branchName}, 'Unassigned')`,
        total: count(),
      })
      .from(appointments)
      .where(and(...apptFilters))
      .groupBy(appointments.branchName),
    db
      .select({
        treatment: sql<string>`COALESCE(${appointments.treatment}, 'General')`,
        total: count(),
      })
      .from(appointments)
      .where(and(...apptFilters))
      .groupBy(appointments.treatment),
    db
      .select({ visitType: clinicVisits.visitType, total: count() })
      .from(clinicVisits)
      .where(and(...visitFilters))
      .groupBy(clinicVisits.visitType),
    db
      .select({
        total: count(),
        sold: sum(clinicPackages.amount),
        collected: sum(clinicPackages.paidAmount),
      })
      .from(clinicPackages)
      .where(
        and(
          eq(clinicPackages.organizationId, organizationId),
          gte(clinicPackages.createdAt, from),
          query.to ? lte(clinicPackages.createdAt, to) : sql`${clinicPackages.createdAt} <= NOW()`,
          sql`${clinicPackages.status} <> 'cancelled'`,
        ),
      ),
    db
      .select({ stage: contacts.pipelineStage, total: count() })
      .from(contacts)
      .where(and(...contactFilters))
      .groupBy(contacts.pipelineStage),
    db
      .select({
        total: count(),
        durationSecs: sum(calls.durationSecs),
      })
      .from(calls)
      .where(and(...callFilters)),
    db
      .select({
        total: count(),
        avgRating: sql<string | null>`AVG(${clinicReviews.rating})`,
      })
      .from(clinicReviews)
      .where(
        and(
          eq(clinicReviews.organizationId, organizationId),
          gte(clinicReviews.createdAt, from),
          query.to ? lte(clinicReviews.createdAt, to) : sql`${clinicReviews.createdAt} <= NOW()`,
        ),
      ),
  ]);

  const byStatus = apptByStatusRows.map((r) => ({ status: r.status, count: Number(r.total) }));
  const totalAppts = byStatus.reduce((sumVal, r) => sumVal + r.count, 0);
  const visitTypes = visitByTypeRows.map((r) => ({ visitType: r.visitType, count: Number(r.total) }));
  const totalVisits = visitTypes.reduce((sumVal, r) => sumVal + r.count, 0);
  const contactStages = contactStageRows.map((r) => ({
    stage: r.stage,
    count: Number(r.total),
  }));
  const totalContacts = contactStages.reduce((sumVal, r) => sumVal + r.count, 0);

  const pkgRow = pkgTotalsRows[0];
  const callRow = callStatsRows[0];
  const reviewRow = reviewStatsRows[0];

  return {
    range: { from: from.toISOString(), to: to.toISOString() },
    appointments: {
      total: totalAppts,
      byStatus,
      byBranch: apptByBranchRows.map((r) => ({ branch: r.branch, count: Number(r.total) })),
      byTreatment: apptByTreatmentRows.map((r) => ({
        treatment: r.treatment,
        count: Number(r.total),
      })),
    },
    visits: {
      total: totalVisits,
      byType: visitTypes,
    },
    packages: {
      total: Number(pkgRow?.total ?? 0),
      revenueSold: Number(pkgRow?.sold ?? 0),
      revenueCollected: Number(pkgRow?.collected ?? 0),
    },
    contacts: {
      totalCreated: totalContacts,
      byStage: contactStages,
    },
    calls: {
      total: Number(callRow?.total ?? 0),
      totalDurationSecs: Number(callRow?.durationSecs ?? 0),
    },
    reviews: {
      total: Number(reviewRow?.total ?? 0),
      averageRating: reviewRow?.avgRating ? Number(Number(reviewRow.avgRating).toFixed(2)) : 0,
    },
  };
}

/** Returns public non-sensitive clinic booking metadata for a given organization slug. */
export async function getPublicBookingConfig(
  db: AuraDatabase,
  orgSlug: string,
): Promise<PublicBookingConfigDto> {
  const [org] = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      slug: organizations.slug,
      brandColor: organizations.brandColor,
      logoUrl: organizations.logoUrl,
      website: organizations.website,
      timezone: organizations.timezone,
      isActive: organizations.isActive,
    })
    .from(organizations)
    .where(eq(organizations.slug, orgSlug.toLowerCase()))
    .limit(1);

  if (!org || !org.isActive) {
    throw new AppError(404, 'ORGANIZATION_NOT_FOUND', 'Clinic booking page not found');
  }

  const [[settings], activeBranches] = await Promise.all([
    db
      .select({
        clinicName: clinicSettings.clinicName,
        tagline: clinicSettings.tagline,
        website: clinicSettings.website,
        phone: clinicSettings.phone,
        treatments: clinicSettings.treatments,
        hours: clinicSettings.hours,
      })
      .from(clinicSettings)
      .where(eq(clinicSettings.organizationId, org.id))
      .limit(1),
    db
      .select({
        id: branches.id,
        name: branches.name,
        code: branches.code,
        city: branches.city,
        address: branches.address,
        phone: branches.phone,
        isDefault: branches.isDefault,
      })
      .from(branches)
      .where(and(eq(branches.organizationId, org.id), eq(branches.isActive, true)))
      .orderBy(desc(branches.isDefault), asc(branches.id)),
  ]);

  return {
    organization: {
      name: org.name,
      slug: org.slug,
      brandColor: org.brandColor,
      logoUrl: org.logoUrl,
      timezone: org.timezone,
    },
    clinicName: settings?.clinicName ?? org.name,
    tagline: settings?.tagline ?? null,
    website: settings?.website ?? org.website,
    phone: settings?.phone ?? null,
    branches: activeBranches,
    treatments: settings?.treatments ?? [],
    hours: settings?.hours ?? {},
  };
}
