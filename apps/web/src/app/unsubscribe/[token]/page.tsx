import type { Metadata } from 'next';
import { UnsubscribeClient } from './UnsubscribeClient';

export const metadata: Metadata = {
  title: 'Communication Preferences — Aura Clinic',
  description: 'Manage your email, WhatsApp, voice call, and Do-Not-Disturb preferences.',
  robots: {
    index: false,
    follow: false,
  },
};

export default async function UnsubscribePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <UnsubscribeClient token={token} />;
}
