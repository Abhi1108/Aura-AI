import type { Metadata } from 'next';
import { AuditShareClient } from './AuditShareClient';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  return {
    title: `Brand Visibility Audit Report — Aura AI`,
    description: `Shared SEO, Maps, and AI search brand visibility audit report (${token.slice(0, 8)}).`,
    robots: {
      index: false,
      follow: false,
    },
  };
}

export default async function AuditSharePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <AuditShareClient token={token} />;
}
