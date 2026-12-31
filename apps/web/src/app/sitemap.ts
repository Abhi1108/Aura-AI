import type { MetadataRoute } from 'next';

/** Generates XML sitemap for public SEO routes. */
export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';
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
