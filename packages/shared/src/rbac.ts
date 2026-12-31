/** Canonical application roles enforced on both API and frontend. */
export const ROLES = ['admin', 'leader', 'executive'] as const;
export type AppRole = (typeof ROLES)[number];

const ADMIN_ALIASES = new Set([
  'owner',
  'admin',
  'administrator',
  'superadmin',
  'super_admin',
  'org_admin',
  'organization_admin',
]);

const LEADER_ALIASES = new Set([
  'leader',
  'lead',
  'team_lead',
  'teamleader',
  'manager',
  'supervisor',
]);

const EXECUTIVE_ALIASES = new Set([
  'executive',
  'exec',
  'member',
  'staff',
  'agent',
  'user',
  'employee',
  'sales_executive',
  'sales_rep',
]);

/**
 * Normalizes stored role strings into a canonical AppRole.
 * Unknown or missing roles default strictly to least privilege ('executive').
 */
export function normalizeRole(rawRole: string | null | undefined): AppRole {
  const key = String(rawRole ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

  if (ADMIN_ALIASES.has(key)) return 'admin';
  if (LEADER_ALIASES.has(key)) return 'leader';
  if (EXECUTIVE_ALIASES.has(key)) return 'executive';
  return 'executive';
}

/** Returns true when the role has full administrative access. */
export function isAdminRole(role: string | null | undefined): boolean {
  return normalizeRole(role) === 'admin';
}

/** Checks whether the actor's role is included in the allowed set. */
export function hasRequiredRole(
  actorRole: string | null | undefined,
  allowedRoles: readonly AppRole[],
): boolean {
  return allowedRoles.includes(normalizeRole(actorRole));
}
