import type { MetadataRoute } from 'next';

/** Controls search engine crawling: allow public SEO pages, block private clinic/admin routes. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: ['/book', '/chatbot-preview', '/audit/share/'],
      disallow: ['/clinic/', '/leads/', '/admin/', '/settings/', '/api/'],
    },
    sitemap: `${process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'}/sitemap.xml`,
  };
}
