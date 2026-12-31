import { isAdminRole, normalizeRole, type AppRole } from '@aura/shared';

export const ROLE_LABELS: Record<AppRole, string> = {
  admin: 'Admin',
  leader: 'Leader',
  executive: 'Executive',
};

interface RouteRule {
  path: string;
  prefix?: boolean;
}

const PUBLIC_PREFIXES = [
  '/login',
  '/invite',
  '/audit/share',
  '/book',
  '/unsubscribe',
  '/chatbot-preview',
  '/form-quest',
];

const LEADER_ROUTES: RouteRule[] = [
  { path: '/leads', prefix: true },
  { path: '/bulk-calling', prefix: true },
  { path: '/clinic/appointments', prefix: true },
  { path: '/clinic/dialer', prefix: true },
  { path: '/clinic', prefix: false },
];

const EXECUTIVE_ROUTES: RouteRule[] = [
  { path: '/leads', prefix: true },
  { path: '/clinic/appointments', prefix: true },
  { path: '/clinic/dialer', prefix: true },
];

function normalizePath(pathname: string): string {
  let p = String(pathname || '/').split('?')[0]?.split('#')[0] ?? '/';
  if (!p.startsWith('/')) p = `/${p}`;
  if (p.length > 1) p = p.replace(/\/+$/, '');
  return p || '/';
}

function matchesRoute(path: string, rules: RouteRule[]): boolean {
  return rules.some((rule) =>
    rule.prefix ? path === rule.path || path.startsWith(`${rule.path}/`) : path === rule.path,
  );
}

/** Returns human-readable role label. */
export function roleLabel(role: string | null | undefined): string {
  return ROLE_LABELS[normalizeRole(role)];
}

/** Checks whether the normalized role is allowed to open the given frontend path. */
export function canAccessPath(role: string | null | undefined, pathname: string): boolean {
  const path = normalizePath(pathname);
  if (PUBLIC_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) {
    return true;
  }
  const normalized = normalizeRole(role);
  if (isAdminRole(normalized)) return true;
  if (normalized === 'leader') return matchesRoute(path, LEADER_ROUTES);
  if (normalized === 'executive') return matchesRoute(path, EXECUTIVE_ROUTES);
  return false;
}

/** Returns the default home path for a role after sign-in or unauthorized redirect. */
export function homePathForRole(role: string | null | undefined): string {
  return isAdminRole(role) ? '/' : '/clinic/dialer';
}
