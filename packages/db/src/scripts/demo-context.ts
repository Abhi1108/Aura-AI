import path from 'node:path';
import dotenv from 'dotenv';
import { asc, eq } from 'drizzle-orm';
import type { AuraDatabase } from '../client';
import { branches, organizations, users } from '../schema/index';

export const DEMO_SOURCE = 'demo_seed';
export const DEMO_EMAIL_DOMAIN = 'demo.auraclinic.test';
export const DEMO_EXT_PREFIX = 'demo-';

export const DEMO_TREATMENTS = [
  { name: 'Laser Hair Reduction', duration: 45, price: 6500, category: 'Laser' },
  { name: 'HydraFacial MD', duration: 60, price: 5500, category: 'Medi-Facial' },
  { name: 'Acne Scar Microneedling', duration: 60, price: 8500, category: 'Skin Resurfacing' },
  { name: 'Glutathione Glow Peel', duration: 40, price: 4500, category: 'Pigmentation' },
  { name: 'Hair PRP Therapy', duration: 50, price: 7500, category: 'Hair Restoration' },
] as const;

export const DEMO_CAMPAIGN_NAMES = [
  'Vadodara Bridal Glow Q1',
  'Winter Laser Hair Reduction Offer',
] as const;

export const DEMO_BULK_CAMPAIGN_NAME = 'Alkapuri Laser Follow-Up Call Queue';
export const DEMO_ICP_NAMES = [
  'Bridal & Pre-Event Skin Aesthetics (Vadodara)',
  'Hair Restoration & PRP Prospects (Gujarat)',
] as const;

export const DEMO_AUTOMATION_NAMES = [
  '24h Consultation Reminder (WhatsApp)',
  'Missed Call Instant Callback & Follow-Up',
] as const;

export const DEMO_PLAYBOOK_TITLES = [
  'First-Visit Laser Consultation Script',
  'Post-HydraFacial 7-Day Care Follow-Up',
  'Package Renewal & Retention Pitch',
] as const;

/** Loads `.env.v2` / `.env` from either package or monorepo root. */
export function loadScriptEnv(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env.v2'),
    path.resolve(process.cwd(), '../../.env.v2'),
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
  ];
  for (const envPath of candidates) {
    dotenv.config({ path: envPath });
  }
}

export interface DemoOrgContext {
  organizationId: number;
  organizationName: string;
  branchId: number | null;
  branchName: string;
  adminUserId: number | null;
}

/** Resolves the primary Aura organization, default branch, and admin user. */
export async function resolveDemoOrgContext(db: AuraDatabase): Promise<DemoOrgContext> {
  const [slugOrg] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.slug, 'aura-clinic'))
    .limit(1);

  const [fallbackOrg] = slugOrg
    ? [slugOrg]
    : await db.select().from(organizations).orderBy(asc(organizations.id)).limit(1);

  if (!fallbackOrg) {
    throw new Error('No organization found. Run `pnpm db:seed` first before seeding demo data.');
  }

  const orgBranches = await db
    .select()
    .from(branches)
    .where(eq(branches.organizationId, fallbackOrg.id))
    .orderBy(asc(branches.id));

  const defaultBranch = orgBranches.find((b) => b.isDefault) ?? orgBranches[0] ?? null;

  const orgUsers = await db
    .select()
    .from(users)
    .where(eq(users.organizationId, fallbackOrg.id))
    .orderBy(asc(users.id));

  const adminUser = orgUsers.find((u) => u.role === 'admin') ?? orgUsers[0] ?? null;

  return {
    organizationId: fallbackOrg.id,
    organizationName: fallbackOrg.name,
    branchId: defaultBranch?.id ?? null,
    branchName: defaultBranch?.name ?? 'Alkapuri (Main Clinic)',
    adminUserId: adminUser?.id ?? null,
  };
}

/** Returns a Date offset from now by whole days and hours. */
export function offsetDate(days: number, hours = 0): Date {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000 + hours * 60 * 60 * 1000);
}
