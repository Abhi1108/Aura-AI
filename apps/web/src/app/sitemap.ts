import type { MetadataRoute } from 'next';
import { resolvePublicSiteUrl } from '@/lib/site-url';

export const dynamic = 'force-dynamic';

/** Generates XML sitemap for public SEO routes. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = await resolvePublicSiteUrl();
  const now = new Date();
  return [
    { url: `${baseUrl}/book`, lastModified: now, changeFrequency: 'weekly', priority: 1 },
    {
      url: `${baseUrl}/chatbot-preview`,
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.7,
    },
  ];
}
