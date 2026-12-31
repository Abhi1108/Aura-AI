import { securityAuditLogs, type AuraDatabase } from '@aura/db';

export interface AuditEntryInput {
  organizationId: number | null;
  actorUserId: number | null;
  action: string;
  resourceType?: string;
  resourceId?: string | number;
  ipAddress?: string;
  userAgent?: string;
  metadata?: Record<string, unknown>;
}

/** Records an immutable security or compliance event to security_audit_logs. */
export async function recordSecurityAudit(
  db: AuraDatabase,
  entry: AuditEntryInput,
): Promise<void> {
  await db.insert(securityAuditLogs).values({
    organizationId: entry.organizationId,
    actorUserId: entry.actorUserId,
    action: entry.action,
    resourceType: entry.resourceType ?? null,
    resourceId: entry.resourceId !== undefined ? String(entry.resourceId) : null,
    ipAddress: entry.ipAddress ?? null,
    userAgent: entry.userAgent ?? null,
    metadata: entry.metadata ?? null,
  });
}
