import {
  and,
  contactConsents,
  contacts,
  eq,
  or,
  organizations,
  type AuraDatabase,
  type ContactConsent,
} from '@aura/db';
import { recordSecurityAudit } from '../../lib/audit';
import { generateOpaqueToken } from '../../lib/crypto';
import type { AuthActor } from '../../middleware/auth';
import { AppError } from '../../plugins/error-handler';
import type {
  ConsentLookupQuery,
  PublicUnsubscribeBody,
  UpdateConsentBody,
} from './schema';

export type ConsentChannel = 'email' | 'whatsapp' | 'voice';

export interface ConsentTarget {
  email?: string | null;
  phoneE164?: string | null;
}

export interface EnsureConsentInput extends ConsentTarget {
  source?: string;
  voiceOptIn?: boolean;
}

export interface PublicConsentPreferences {
  organizationName: string;
  brandColor: string;
  maskedEmail: string | null;
  maskedPhone: string | null;
  emailOptIn: boolean;
  whatsappOptIn: boolean;
  voiceOptIn: boolean;
  dnd: boolean;
}

/** Normalizes an email address to trimmed lowercase or null. */
export function normalizeEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

import { normalizePhoneE164 } from '@aura/shared';
export { normalizePhoneE164 };

function maskEmail(email: string | null): string | null {
  if (!email) return null;
  const atIndex = email.indexOf('@');
  if (atIndex <= 1) return '***';
  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);
  return `${local[0]}***@${domain}`;
}

function maskPhone(phone: string | null): string | null {
  if (!phone) return null;
  if (phone.length <= 4) return '****';
  return `${'*'.repeat(Math.max(4, phone.length - 4))}${phone.slice(-4)}`;
}

async function findMatchingConsents(
  db: AuraDatabase,
  organizationId: number,
  target: ConsentTarget,
): Promise<ContactConsent[]> {
  const email = normalizeEmail(target.email);
  const phoneE164 = normalizePhoneE164(target.phoneE164);

  const identifiers = [];
  if (email) identifiers.push(eq(contactConsents.email, email));
  if (phoneE164) identifiers.push(eq(contactConsents.phoneE164, phoneE164));

  if (identifiers.length === 0) return [];

  const identifierFilter = identifiers.length === 1 ? identifiers[0]! : or(...identifiers)!;
  return db
    .select()
    .from(contactConsents)
    .where(and(eq(contactConsents.organizationId, organizationId), identifierFilter));
}

/**
 * Ensures a consent registry row exists for the given email and/or E.164 phone inside an org.
 * Preserves existing opt-out/DND flags if a matching consent row already exists.
 */
export async function ensureConsentRecord(
  db: AuraDatabase,
  organizationId: number,
  input: EnsureConsentInput,
): Promise<ContactConsent | null> {
  const email = normalizeEmail(input.email);
  const phoneE164 = normalizePhoneE164(input.phoneE164);
  if (!email && !phoneE164) {
    return null;
  }

  const existing = await findMatchingConsents(db, organizationId, { email, phoneE164 });
  if (existing.length > 0) {
    const primary = existing[0]!;
    const patch: Partial<typeof contactConsents.$inferInsert> = {};
    if (email && !primary.email) patch.email = email;
    if (phoneE164 && !primary.phoneE164) patch.phoneE164 = phoneE164;
    if (input.voiceOptIn === false && primary.voiceOptIn) patch.voiceOptIn = false;

    if (Object.keys(patch).length > 0) {
      await db
        .update(contactConsents)
        .set(patch)
        .where(
          and(eq(contactConsents.id, primary.id), eq(contactConsents.organizationId, organizationId)),
        );
      const [refreshed] = await db
        .select()
        .from(contactConsents)
        .where(
          and(eq(contactConsents.id, primary.id), eq(contactConsents.organizationId, organizationId)),
        )
        .limit(1);
      return refreshed ?? primary;
    }
    return primary;
  }

  const unsubscribeToken = generateOpaqueToken(32);
  const [inserted] = await db
    .insert(contactConsents)
    .values({
      organizationId,
      email,
      phoneE164,
      emailOptIn: true,
      whatsappOptIn: true,
      voiceOptIn: input.voiceOptIn ?? true,
      dnd: false,
      unsubscribeToken,
      source: input.source?.trim() || 'system',
    })
    .$returningId();

  const [created] = await db
    .select()
    .from(contactConsents)
    .where(
      and(eq(contactConsents.id, inserted!.id), eq(contactConsents.organizationId, organizationId)),
    )
    .limit(1);

  return created ?? null;
}

/**
 * Checks whether an organization may contact a lead/patient on the given channel.
 * Fails closed whenever DND is enabled or the requested channel is opted out.
 */
export async function canContactChannel(
  db: AuraDatabase,
  organizationId: number,
  channel: ConsentChannel,
  target: ConsentTarget,
): Promise<boolean> {
  const email = normalizeEmail(target.email);
  const phoneE164 = normalizePhoneE164(target.phoneE164);
  if (!email && !phoneE164) {
    return false;
  }

  const matches = await findMatchingConsents(db, organizationId, { email, phoneE164 });
  for (const row of matches) {
    if (row.dnd) return false;
    if (channel === 'email' && !row.emailOptIn) return false;
    if (channel === 'whatsapp' && !row.whatsappOptIn) return false;
    if (channel === 'voice' && !row.voiceOptIn) return false;
  }

  if (channel === 'voice') {
    const contactFilters = [];
    if (email) contactFilters.push(eq(contacts.email, email));
    if (phoneE164) contactFilters.push(eq(contacts.phoneE164, phoneE164));

    if (contactFilters.length > 0) {
      const contactWhere =
        contactFilters.length === 1 ? contactFilters[0]! : or(...contactFilters)!;
      const dncContacts = await db
        .select({ id: contacts.id })
        .from(contacts)
        .where(
          and(
            eq(contacts.organizationId, organizationId),
            eq(contacts.doNotCall, true),
            contactWhere,
          ),
        )
        .limit(1);
      if (dncContacts.length > 0) return false;
    }
  }

  return true;
}

/** Looks up a consent record by email or phone within an organization. */
export async function getOrgConsent(
  db: AuraDatabase,
  organizationId: number,
  query: ConsentLookupQuery,
): Promise<ContactConsent> {
  const email = normalizeEmail(query.email);
  const phoneE164 = normalizePhoneE164(query.phoneE164 ?? query.phone);
  if (!email && !phoneE164) {
    throw new AppError(400, 'INVALID_CONSENT_LOOKUP', 'Provide a valid email or phoneE164');
  }

  const matches = await findMatchingConsents(db, organizationId, { email, phoneE164 });
  if (matches.length === 0) {
    throw new AppError(404, 'CONSENT_NOT_FOUND', 'Consent record not found');
  }
  return matches[0]!;
}

/** Updates channel opt-in or DND flags inside an organization and records a security audit event. */
export async function updateOrgConsent(
  db: AuraDatabase,
  actor: AuthActor,
  input: UpdateConsentBody,
  ipAddress?: string,
): Promise<ContactConsent> {
  let targetEmail = normalizeEmail(input.email);
  let targetPhone = normalizePhoneE164(input.phoneE164 ?? input.phone);

  if (input.contactId) {
    const [contact] = await db
      .select({
        id: contacts.id,
        email: contacts.email,
        phoneE164: contacts.phoneE164,
        phone: contacts.phone,
      })
      .from(contacts)
      .where(and(eq(contacts.id, input.contactId), eq(contacts.organizationId, actor.organizationId)))
      .limit(1);

    if (!contact) {
      throw new AppError(404, 'CONTACT_NOT_FOUND', 'Contact not found');
    }

    targetEmail = targetEmail ?? normalizeEmail(contact.email);
    targetPhone = targetPhone ?? normalizePhoneE164(contact.phoneE164 ?? contact.phone);
  }

  if (!targetEmail && !targetPhone) {
    throw new AppError(
      400,
      'INVALID_CONSENT_TARGET',
      'Contact or target must have a valid email or phone number',
    );
  }

  const consent = await ensureConsentRecord(db, actor.organizationId, {
    email: targetEmail,
    phoneE164: targetPhone,
    source: input.source ?? 'admin_update',
  });

  if (!consent) {
    throw new AppError(400, 'CONSENT_CREATE_FAILED', 'Unable to resolve consent record');
  }

  const patch: Partial<typeof contactConsents.$inferInsert> = {};
  if (input.emailOptIn !== undefined) patch.emailOptIn = input.emailOptIn;
  if (input.whatsappOptIn !== undefined) patch.whatsappOptIn = input.whatsappOptIn;
  if (input.voiceOptIn !== undefined) patch.voiceOptIn = input.voiceOptIn;
  if (input.dnd !== undefined) patch.dnd = input.dnd;
  if (input.source !== undefined) patch.source = input.source;

  await db
    .update(contactConsents)
    .set(patch)
    .where(
      and(eq(contactConsents.id, consent.id), eq(contactConsents.organizationId, actor.organizationId)),
    );

  const [updated] = await db
    .select()
    .from(contactConsents)
    .where(
      and(eq(contactConsents.id, consent.id), eq(contactConsents.organizationId, actor.organizationId)),
    )
    .limit(1);

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'consent.updated',
    resourceType: 'contact_consent',
    resourceId: consent.id,
    ipAddress,
    metadata: {
      emailOptIn: updated?.emailOptIn,
      whatsappOptIn: updated?.whatsappOptIn,
      voiceOptIn: updated?.voiceOptIn,
      dnd: updated?.dnd,
    },
  });

  return updated!;
}

/** Loads sanitized public unsubscribe preferences and clinic branding for a token. */
export async function getPublicUnsubscribePreferences(
  db: AuraDatabase,
  token: string,
): Promise<PublicConsentPreferences> {
  const [row] = await db
    .select({
      consent: contactConsents,
      orgName: organizations.name,
      brandColor: organizations.brandColor,
    })
    .from(contactConsents)
    .innerJoin(organizations, eq(contactConsents.organizationId, organizations.id))
    .where(eq(contactConsents.unsubscribeToken, token))
    .limit(1);

  if (!row) {
    throw new AppError(404, 'UNSUBSCRIBE_TOKEN_NOT_FOUND', 'Unsubscribe token is invalid or expired');
  }

  return {
    organizationName: row.orgName,
    brandColor: row.brandColor,
    maskedEmail: maskEmail(row.consent.email),
    maskedPhone: maskPhone(row.consent.phoneE164),
    emailOptIn: row.consent.emailOptIn,
    whatsappOptIn: row.consent.whatsappOptIn,
    voiceOptIn: row.consent.voiceOptIn,
    dnd: row.consent.dnd,
  };
}

/** Processes a public one-click or preference-based unsubscribe request by token. */
export async function processPublicUnsubscribe(
  db: AuraDatabase,
  token: string,
  body: PublicUnsubscribeBody,
  ipAddress?: string,
): Promise<PublicConsentPreferences & { unsubscribed: boolean }> {
  const [row] = await db
    .select({
      consent: contactConsents,
      orgName: organizations.name,
      brandColor: organizations.brandColor,
    })
    .from(contactConsents)
    .innerJoin(organizations, eq(contactConsents.organizationId, organizations.id))
    .where(eq(contactConsents.unsubscribeToken, token))
    .limit(1);

  if (!row) {
    throw new AppError(404, 'UNSUBSCRIBE_TOKEN_NOT_FOUND', 'Unsubscribe token is invalid or expired');
  }

  const patch: Partial<typeof contactConsents.$inferInsert> = {};
  const hasExplicitFlags =
    body.emailOptIn !== undefined ||
    body.whatsappOptIn !== undefined ||
    body.voiceOptIn !== undefined ||
    body.dnd !== undefined;

  if (body.channel === 'all') {
    patch.emailOptIn = false;
    patch.whatsappOptIn = false;
    patch.voiceOptIn = false;
    patch.dnd = true;
  } else if (body.channel === 'email') {
    patch.emailOptIn = false;
  } else if (body.channel === 'whatsapp') {
    patch.whatsappOptIn = false;
  } else if (body.channel === 'voice') {
    patch.voiceOptIn = false;
  } else if (!hasExplicitFlags) {
    // Standard RFC 8058 one-click unsubscribe defaults to opting out email.
    patch.emailOptIn = false;
  }

  if (body.emailOptIn !== undefined) patch.emailOptIn = body.emailOptIn;
  if (body.whatsappOptIn !== undefined) patch.whatsappOptIn = body.whatsappOptIn;
  if (body.voiceOptIn !== undefined) patch.voiceOptIn = body.voiceOptIn;
  if (body.dnd !== undefined) patch.dnd = body.dnd;
  patch.source = 'public_unsubscribe';

  await db
    .update(contactConsents)
    .set(patch)
    .where(
      and(
        eq(contactConsents.id, row.consent.id),
        eq(contactConsents.organizationId, row.consent.organizationId),
      ),
    );

  const [updated] = await db
    .select()
    .from(contactConsents)
    .where(eq(contactConsents.id, row.consent.id))
    .limit(1);

  await recordSecurityAudit(db, {
    organizationId: row.consent.organizationId,
    actorUserId: null,
    action: 'consent.public_unsubscribe',
    resourceType: 'contact_consent',
    resourceId: row.consent.id,
    ipAddress,
    metadata: {
      channel: body.channel ?? (hasExplicitFlags ? 'custom' : 'email'),
      emailOptIn: updated?.emailOptIn,
      whatsappOptIn: updated?.whatsappOptIn,
      voiceOptIn: updated?.voiceOptIn,
      dnd: updated?.dnd,
    },
  });

  const finalConsent = updated ?? row.consent;
  return {
    organizationName: row.orgName,
    brandColor: row.brandColor,
    maskedEmail: maskEmail(finalConsent.email),
    maskedPhone: maskPhone(finalConsent.phoneE164),
    emailOptIn: finalConsent.emailOptIn,
    whatsappOptIn: finalConsent.whatsappOptIn,
    voiceOptIn: finalConsent.voiceOptIn,
    dnd: finalConsent.dnd,
    unsubscribed: true,
  };
}
