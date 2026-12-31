import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Combines Tailwind CSS classes cleanly with conflict resolution. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Formats INR currency cleanly matching the Clinic OS compact display. */
export function money(value: number | string | null | undefined): string {
  const n = Number(value || 0);
  if (!Number.isFinite(n)) return '₹0';
  if (n >= 10_000_000) return `₹${(n / 10_000_000).toFixed(1)}Cr`;
  if (n >= 100_000) return `₹${(n / 100_000).toFixed(1)}L`;
  if (n >= 1_000) return `₹${(n / 1_000).toFixed(n % 1_000 === 0 ? 0 : 1)}k`;
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

/** Extracts up to 2 clean initials from first/last name. */
export function initials(first?: string | null, last?: string | null): string {
  const f = (first || '').trim().replace(/^[^a-zA-Z0-9]+/, '');
  const l = (last || '').trim().replace(/^[^a-zA-Z0-9]+/, '');
  const a = f[0] || '';
  const b = l[0] || '';
  return (a + b).toUpperCase() || (f ? f.slice(0, 2).toUpperCase() : '?');
}

/** Formats a timestamp in Asia/Kolkata time (e.g. "2:30 pm"). */
export function timeLabel(value: string | Date | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
}

/** Formats a date in Asia/Kolkata (e.g. "Mon, 14 Dec 2026"). */
export function dateLabel(value: string | Date | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

/** Combines dateLabel and timeLabel with a centered dot separator. */
export function datetimeLabel(value: string | Date | null | undefined): string {
  if (!value) return '';
  return `${dateLabel(value)} · ${timeLabel(value)}`;
}

/** Formats timestamp matching Meta Business Suite (e.g. "Sat 08:48"). */
export function formatMetaTime(value: string | Date | null | undefined): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const weekday = d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'Asia/Kolkata' });
  const time = d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
  return `${weekday} ${time}`;
}
