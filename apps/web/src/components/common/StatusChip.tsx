import { initials } from '@/lib/utils';

const STATUS_MAP: Record<string, [string, string]> = {
  booked: ['c-m', 'Booked'],
  confirmed: ['c-p', 'Confirmed'],
  arrived: ['c-g', 'Arrived'],
  in_consult: ['c-o', 'In consult'],
  completed: ['c-n', 'Completed'],
  no_show: ['c-r', 'No show'],
  cancelled: ['c-r', 'Cancelled'],
  open: ['c-o', 'Open'],
  done: ['c-g', 'Done'],
  active: ['c-p', 'Active'],
  inactive: ['c-r', 'Inactive'],
  draft: ['c-n', 'Draft'],
  sent: ['c-g', 'Sent'],
  failed: ['c-r', 'Failed'],
  skipped_dnd: ['c-r', 'Skipped (DND)'],
};

/** Renders a semantic pill status chip matching Clinic OS `.co-chip` colors. */
export function StatusChip({ status }: { status?: string | null }) {
  const key = String(status || '').toLowerCase();
  const [cls, label] = STATUS_MAP[key] ?? ['c-n', status || '—'];
  return <span className={`co-chip co-${cls}`}>{label}</span>;
}

export interface AvatarProps {
  first?: string | null;
  last?: string | null;
  name?: string | null;
  size?: 'md' | 'lg';
}

/** Circular rose-tinted monogram avatar. */
export function Avatar({ first, last, name, size = 'md' }: AvatarProps) {
  const parts = name?.trim().split(/\s+/) ?? [];
  const label = initials(first || parts[0], last || parts[1]);
  return <span className={`co-avatar ${size === 'lg' ? 'co-avatar-lg' : ''}`}>{label}</span>;
}
