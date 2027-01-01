import type { MetadataRoute } from 'next';
import { resolvePublicSiteUrl } from '@/lib/site-url';

export const dynamic = 'force-dynamic';

/** Controls search engine crawling: allow public SEO pages, block private clinic/admin routes. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const baseUrl = await resolvePublicSiteUrl();
  return {
    rules: {
      userAgent: '*',
      allow: ['/book', '/chatbot-preview', '/audit/share/'],
      disallow: ['/clinic/', '/leads/', '/admin/', '/settings/', '/api/'],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
