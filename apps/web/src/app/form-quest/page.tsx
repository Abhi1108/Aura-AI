import type { Metadata } from 'next';
import { FormQuestClient } from './FormQuestClient';

export const metadata: Metadata = {
  title: 'Skin, Hair & Laser Assessment — Aura Clinic',
  description:
    'Complete a quick 60-second skin & aesthetic assessment with Aura Laser & Cosmetic Clinic.',
  openGraph: {
    title: 'Skin & Laser Assessment — Aura Clinic',
    description: 'Personalized dermatological consultation intake for Aura Clinic patients.',
    type: 'website',
  },
};

export default function FormQuestPage() {
  return <FormQuestClient />;
}
