import path from 'node:path';
import dotenv from 'dotenv';
import { Pool as PgPool } from 'pg';
import { normalizePhoneE164 } from '@aura/shared';
import { createDbConnection, closeDbPool } from '../client';
import { and, eq } from 'drizzle-orm';
import {
  appointments,
  branches,
  calls,
  contacts,
  organizations,
  users,
} from '../schema';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env.v2') });
dotenv.config({ path: path.resolve(process.cwd(), '.env.v2') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

interface LegacyUserRow {
  id: number;
  email: string;
  username?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  role?: string | null;
  is_active?: boolean | null;
}

interface LegacyContactRow {
  first_name?: string | null;
  last_name?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  company?: string | null;
  city?: string | null;
  concern?: string | null;
  status?: string | null;
  pipeline_stage?: string | null;
  do_not_call?: boolean | null;
  notes?: string | null;
}

interface LegacyAppointmentRow {
  patient_name?: string | null;
  phone?: string | null;
  email?: string | null;
  treatment?: string | null;
  branch?: string | null;
  provider?: string | null;
  starts_at?: Date | string | null;
  duration_min?: number | null;
  status?: string | null;
  cal_uid?: string | null;
  notes?: string | null;
}

interface LegacyCallRow {
  conversation_id?: string | null;
  call_sid?: string | null;
  direction?: string | null;
  from_phone?: string | null;
  to_phone?: string | null;
  lead_name?: string | null;
  status?: string | null;
  outcome?: string | null;
  sentiment?: string | null;
  duration_secs?: number | null;
  recording_url?: string | null;
  transcript_summary?: string | null;
  started_at?: Date | string | null;
}

function mapRole(raw: string | null | undefined): 'admin' | 'leader' | 'executive' {
  const key = (raw ?? '').trim().toLowerCase();
  if (key === 'admin' || key === 'owner' || key === 'superadmin') return 'admin';
  if (key === 'leader' || key === 'manager' || key === 'lead') return 'leader';
  return 'executive';
}

async function tableExists(pg: PgPool, tableName: string): Promise<boolean> {
  const res = await pg.query<{ exists: boolean }>(
    `SELECT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = $1
    ) AS exists`,
    [tableName],
  );
  return Boolean(res.rows[0]?.exists);
}

/**
 * Idempotently migrates core tenants, users, contacts/leads, appointments, and calls
 * from a legacy Neon PostgreSQL database into AWS RDS MySQL 8.x.
 */
async function main(): Promise<void> {
  const neonUrl = process.env.LEGACY_NEON_DATABASE_URL?.trim();
  const mysqlUrl = process.env.DATABASE_URL?.trim();

  if (!neonUrl) {
    throw new Error('LEGACY_NEON_DATABASE_URL is required to run Neon migration');
  }
  if (!mysqlUrl || !mysqlUrl.startsWith('mysql://')) {
    throw new Error('Target MySQL DATABASE_URL is required');
  }

  const pg = new PgPool({
    connectionString: neonUrl,
    ssl: neonUrl.includes('localhost') ? undefined : { rejectUnauthorized: false },
  });
  const { db, pool } = createDbConnection(mysqlUrl);

  try {
    const slug = process.env.MIGRATE_ORG_SLUG?.trim() || 'aura-clinic';
    const orgName = process.env.MIGRATE_ORG_NAME?.trim() || 'Aura Laser & Cosmetic Clinic';

    let [org] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.slug, slug))
      .limit(1);

    if (!org) {
      const [inserted] = await db
        .insert(organizations)
        .values({ name: orgName, slug, brandColor: '#A4285E', timezone: 'Asia/Kolkata' })
        .$returningId();
      const [loaded] = await db
        .select()
        .from(organizations)
        .where(eq(organizations.id, inserted!.id))
        .limit(1);
      org = loaded!;
    }

    let [defaultBranch] = await db
      .select()
      .from(branches)
      .where(eq(branches.organizationId, org.id))
      .limit(1);

    if (!defaultBranch) {
      const [bInsert] = await db
        .insert(branches)
        .values({
          organizationId: org.id,
          name: 'Alkapuri (Main Clinic)',
          code: 'alkapuri',
          city: 'Vadodara',
          isDefault: true,
        })
        .$returningId();
      const [loadedBranch] = await db
        .select()
        .from(branches)
        .where(eq(branches.id, bInsert!.id))
        .limit(1);
      defaultBranch = loadedBranch!;
    }

    let usersMigrated = 0;
    if (await tableExists(pg, 'users')) {
      const res = await pg.query<LegacyUserRow>(
        'SELECT id, email, username, first_name, last_name, role, is_active FROM users',
      );
      for (const row of res.rows) {
        const email = row.email?.trim().toLowerCase();
        if (!email) continue;
        const [exists] = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.email, email))
          .limit(1);
        if (exists) continue;
        await db.insert(users).values({
          organizationId: org.id,
          branchId: defaultBranch.id,
          email,
          username: row.username?.trim().toLowerCase() || null,
          firstName: row.first_name?.trim() || email.split('@')[0] || 'User',
          lastName: row.last_name?.trim() || '',
          role: mapRole(row.role),
          isActive: row.is_active ?? true,
          isVerified: true,
        });
        usersMigrated += 1;
      }
    }

    let contactsMigrated = 0;
    const contactTable = (await tableExists(pg, 'leads'))
      ? 'leads'
      : (await tableExists(pg, 'contacts'))
        ? 'contacts'
        : null;
    if (contactTable) {
      const res = await pg.query<LegacyContactRow>(`SELECT * FROM ${contactTable}`);
      for (const row of res.rows) {
        const phoneE164 = normalizePhoneE164(row.phone ?? row.whatsapp);
        const email = row.email?.trim().toLowerCase() || null;
        if (!phoneE164 && !email) continue;

        if (phoneE164) {
          const [exists] = await db
            .select({ id: contacts.id })
            .from(contacts)
            .where(and(eq(contacts.organizationId, org.id), eq(contacts.phoneE164, phoneE164)))
            .limit(1);
          if (exists) continue;
        }

        const fullName = row.name?.trim() || '';
        const [firstFromFull, ...rest] = fullName.split(/\s+/);
        await db.insert(contacts).values({
          organizationId: org.id,
          branchId: defaultBranch.id,
          contactType: 'lead',
          firstName: row.first_name?.trim() || firstFromFull || 'Lead',
          lastName: row.last_name?.trim() || rest.join(' ') || '',
          nameOriginal: fullName || null,
          nameEnglish: fullName || null,
          email,
          phone: row.phone?.trim() || phoneE164,
          phoneE164,
          whatsapp: normalizePhoneE164(row.whatsapp) ?? phoneE164,
          company: row.company?.trim() || null,
          city: row.city?.trim() || null,
          concern: row.concern?.trim() || null,
          status: row.status?.trim() || 'new',
          pipelineStage: row.pipeline_stage?.trim() || 'Lead In',
          doNotCall: Boolean(row.do_not_call),
          notes: row.notes ?? null,
          source: 'neon_migration',
        });
        contactsMigrated += 1;
      }
    }

    let appointmentsMigrated = 0;
    const apptTable = (await tableExists(pg, 'clinic_appointments'))
      ? 'clinic_appointments'
      : (await tableExists(pg, 'appointments'))
        ? 'appointments'
        : null;
    if (apptTable) {
      const res = await pg.query<LegacyAppointmentRow>(`SELECT * FROM ${apptTable}`);
      for (const row of res.rows) {
        if (row.cal_uid) {
          const [exists] = await db
            .select({ id: appointments.id })
            .from(appointments)
            .where(and(eq(appointments.organizationId, org.id), eq(appointments.calUid, row.cal_uid)))
            .limit(1);
          if (exists) continue;
        }
        const startsAt = row.starts_at ? new Date(row.starts_at) : new Date();
        await db.insert(appointments).values({
          organizationId: org.id,
          branchId: defaultBranch.id,
          patientName: row.patient_name?.trim() || 'Patient',
          phone: normalizePhoneE164(row.phone) ?? row.phone ?? null,
          email: row.email?.trim().toLowerCase() || null,
          treatment: row.treatment?.trim() || null,
          branchName: row.branch?.trim() || defaultBranch.name,
          provider: row.provider?.trim() || null,
          startsAt: Number.isNaN(startsAt.getTime()) ? new Date() : startsAt,
          durationMin: row.duration_min && row.duration_min > 0 ? row.duration_min : 45,
          status: row.status?.trim() || 'booked',
          calUid: row.cal_uid?.trim() || null,
          notes: row.notes ?? null,
          source: 'neon_migration',
        });
        appointmentsMigrated += 1;
      }
    }

    let callsMigrated = 0;
    const callTable = (await tableExists(pg, 'ai_calls'))
      ? 'ai_calls'
      : (await tableExists(pg, 'calls'))
        ? 'calls'
        : null;
    if (callTable) {
      const res = await pg.query<LegacyCallRow>(`SELECT * FROM ${callTable}`);
      for (const row of res.rows) {
        if (row.conversation_id) {
          const [exists] = await db
            .select({ id: calls.id })
            .from(calls)
            .where(eq(calls.conversationId, row.conversation_id))
            .limit(1);
          if (exists) continue;
        }
        const startedAt = row.started_at ? new Date(row.started_at) : new Date();
        await db.insert(calls).values({
          organizationId: org.id,
          branchId: defaultBranch.id,
          provider: 'sarvam',
          direction: row.direction?.trim() || 'outbound',
          conversationId: row.conversation_id?.trim() || null,
          callSid: row.call_sid?.trim() || null,
          fromPhone: row.from_phone?.trim() || null,
          toPhone: normalizePhoneE164(row.to_phone) ?? row.to_phone ?? null,
          leadName: row.lead_name?.trim() || 'Patient',
          status: row.status?.trim() || 'completed',
          outcome: row.outcome?.trim() || null,
          sentiment: row.sentiment?.trim() || null,
          durationSecs: row.duration_secs && row.duration_secs > 0 ? row.duration_secs : 0,
          recordingUrl: row.recording_url?.trim() || null,
          transcriptSummary: row.transcript_summary ?? null,
          startedAt: Number.isNaN(startedAt.getTime()) ? new Date() : startedAt,
        });
        callsMigrated += 1;
      }
    }

    console.log(
      JSON.stringify({
        ok: true,
        organizationId: org.id,
        usersMigrated,
        contactsMigrated,
        appointmentsMigrated,
        callsMigrated,
      }),
    );
  } finally {
    await pg.end();
    await closeDbPool(pool);
  }
}

void main();
