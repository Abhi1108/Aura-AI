import type { Metadata } from 'next';
import { BookingClient } from './BookingClient';

export const metadata: Metadata = {
  title: 'Book Consultation — Aura Laser & Cosmetic Clinic',
  description:
    'Schedule your personalized skin, hair, or laser consultation online with Aura Laser & Cosmetic Clinic.',
  openGraph: {
    title: 'Book Consultation — Aura Laser & Cosmetic Clinic',
    description:
      'Instant online appointment booking for Aura Laser & Cosmetic Clinic consultations.',
    type: 'website',
  },
};

export default function BookPage() {
  return <BookingClient />;
}
