import { headers } from 'next/headers';

/** Resolves the active public site base URL for dynamic metadata, robots.txt, and sitemap.xml. */
export async function resolvePublicSiteUrl(): Promise<string> {
  if (process.env.NEXT_PUBLIC_SITE_URL?.trim()) {
    return process.env.NEXT_PUBLIC_SITE_URL.trim().replace(/\/+$/, '');
  }
  const hdrs = await headers();
  const host = hdrs.get('x-forwarded-host') || hdrs.get('host');
  if (host) {
    const proto = hdrs.get('x-forwarded-proto') || 'http';
    return `${proto}://${host}`;
  }
  return 'http://localhost:3000';
}
