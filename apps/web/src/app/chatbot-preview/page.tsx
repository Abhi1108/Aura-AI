import type { Metadata } from 'next';
import { ChatbotPreviewClient } from './ChatbotPreviewClient';

export const metadata: Metadata = {
  title: 'Aura Clinic AI Concierge — Ask About Skin & Laser Treatments',
  description:
    'Interactive AI concierge for Aura Laser & Cosmetic Clinic treatments, packages, clinic hours, and appointments.',
  openGraph: {
    title: 'Aura Clinic AI Concierge',
    description: 'Ask Aura Clinic AI about laser hair reduction, skin treatments, and consultations.',
    type: 'website',
  },
};

export default function ChatbotPreviewPage() {
  return <ChatbotPreviewClient />;
}
