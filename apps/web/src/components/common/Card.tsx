'use client';

import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export interface CardProps {
  children: ReactNode;
  className?: string;
  flush?: boolean;
  rise?: string;
}

/** Signature Aura card container preserving `.co-card` surface and rose accent halo. */
export function Card({ children, className = '', flush = false, rise = '' }: CardProps) {
  return (
    <section className={`co-card ${flush ? 'co-card-flush' : ''} ${rise} ${className}`}>
      {children}
    </section>
  );
}

export interface CardHeadProps {
  title?: string;
  hint?: string;
  children?: ReactNode;
}

/** Card header with title, optional hint, and right-side actions. */
export function CardHead({ title, hint, children }: CardHeadProps) {
  return (
    <div className="co-card-hd" style={{ padding: title ? undefined : 0 }}>
      <div>
        {title ? <h2>{title}</h2> : null}
        {hint ? <div className="co-hint">{hint}</div> : null}
      </div>
      {children}
    </div>
  );
}

export interface KpiCardProps {
  label: string;
  value: string | number;
  foot?: string;
  icon?: LucideIcon;
  badge?: string;
  color?: string;
  bg?: string;
  border?: string;
  onClick?: () => void;
}

/** Reusable KPI metric card preserving exact Clinic OS Kpi geometry and colors. */
export function KpiCard({
  label,
  value,
  foot,
  icon: Icon,
  badge,
  color = '#A4285E',
  bg = '#FDF2F8',
  border = '#FBCFE8',
  onClick,
}: KpiCardProps) {
  return (
    <div
      className="co-card co-kpi flex flex-col justify-between p-4"
      style={{ cursor: onClick ? 'pointer' : undefined }}
      onClick={onClick}
    >
      <div className="flex items-center justify-between w-full">
        <span className="text-[12.5px] font-bold text-slate-700">{label}</span>
        {Icon ? (
          <div
            className="w-[30px] h-[30px] rounded-lg flex items-center justify-center"
            style={{ background: bg, border: `1px solid ${border}`, color }}
          >
            <Icon size={15} color={color} />
          </div>
        ) : null}
      </div>

      <div className="flex items-baseline gap-2 mt-1">
        <span className="text-[26px] font-extrabold tracking-tight text-slate-900 leading-none">
          {value}
        </span>
        {badge ? (
          <span
            className="text-[11px] font-bold px-2 py-0.5 rounded-full"
            style={{
              color: '#A4285E',
              background: '#FDF2F8',
              border: '1px solid #FBCFE8',
            }}
          >
            {badge}
          </span>
        ) : null}
      </div>

      {foot ? (
        <div className="text-[12px] text-slate-600 font-medium mt-1.5 truncate">{foot}</div>
      ) : null}
    </div>
  );
}

export interface BarRowProps {
  label: string;
  value: number;
  max: number;
  suffix?: string;
}

/** Horizontal funnel/distribution bar row. */
export function BarRow({ label, value, max, suffix }: BarRowProps) {
  const pct = max > 0 ? Math.max(3, Math.round((value / max) * 100)) : 0;
  return (
    <div className="co-bar-row">
      <span className="co-sm co-mut truncate">{label}</span>
      <span className="co-bar-track">
        <span className="co-bar-fill" style={{ width: `${pct}%` }} />
      </span>
      <span className="co-sm co-strong text-right">
        {value}
        {suffix || ''}
      </span>
    </div>
  );
}
