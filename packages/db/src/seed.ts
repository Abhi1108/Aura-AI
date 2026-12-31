import crypto from 'node:crypto';
import path from 'node:path';
import { BRAND } from '@aura/shared';
import dotenv from 'dotenv';
import { eq } from 'drizzle-orm';
import { closeDbPool, createDbConnection } from './client';
import { branches, organizations, orgQuotas, users } from './schema/index';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env.v2') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

function hashSeedPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/** Seeds the initial Aura organization, default branch, quotas, and admin user idempotently. */
async function seed(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required to run db:seed.');
  }

  const { db, pool } = createDbConnection(databaseUrl);

  try {
    let [org] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.slug, 'aura-clinic'))
      .limit(1);

    if (!org) {
      const [insertedOrg] = await db
        .insert(organizations)
        .values({
          name: BRAND.clinicDefaultName,
          slug: 'aura-clinic',
          brandColor: BRAND.colors.brandDeep,
          timezone: BRAND.defaultTimezone,
          isActive: true,
        })
        .$returningId();

      const orgId = insertedOrg?.id;
      if (!orgId) throw new Error('Failed to insert default organization');
      [org] = await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1);
    }

    if (!org) throw new Error('Organization lookup failed after insert');

    const [existingBranch] = await db
      .select()
      .from(branches)
      .where(eq(branches.organizationId, org.id))
      .limit(1);

    let defaultBranchId = existingBranch?.id ?? null;
    if (!defaultBranchId) {
      const [insertedBranch] = await db
        .insert(branches)
        .values({
          organizationId: org.id,
          name: 'Alkapuri (Main Clinic)',
          code: 'alkapuri',
          city: 'Vadodara',
          isDefault: true,
          isActive: true,
        })
        .$returningId();
      defaultBranchId = insertedBranch?.id ?? null;
    }

    const [existingQuota] = await db
      .select()
      .from(orgQuotas)
      .where(eq(orgQuotas.organizationId, org.id))
      .limit(1);

    if (!existingQuota) {
      await db.insert(orgQuotas).values({
        organizationId: org.id,
      });
    }

    const adminEmail = (process.env.SEED_ADMIN_EMAIL || 'admin@auralaser.co.in').toLowerCase();
    const [existingAdmin] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, adminEmail))
      .limit(1);

    if (!existingAdmin) {
      const generated = crypto.randomBytes(12).toString('base64url');
      const rawPassword = process.env.SEED_ADMIN_PASSWORD || generated;

      const username =
        process.env.SEED_ADMIN_USERNAME ||
        (adminEmail === 'admin@auralaser.co.in' ? 'auraadmin' : adminEmail.split('@')[0] || 'admin');

      await db.insert(users).values({
        organizationId: org.id,
        branchId: defaultBranchId,
        username,
        email: adminEmail,
        firstName: 'Aura',
        lastName: 'Admin',
        passwordHash: hashSeedPassword(rawPassword),
        role: 'admin',
        isActive: true,
        isVerified: true,
        onboardingCompleted: true,
      });

      if (process.env.SEED_ADMIN_PASSWORD) {
        console.log(`Seeded admin account: ${adminEmail} (using SEED_ADMIN_PASSWORD from env)`);
      } else {
        console.log(`Seeded admin account: ${adminEmail}`);
        console.log(`Generated one-time password (change after login): ${rawPassword}`);
      }
    } else {
      console.log(`Admin user ${adminEmail} already exists; skipping password overwrite.`);
    }

    console.log('Seed completed cleanly.');
  } finally {
    await closeDbPool(pool);
  }
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
