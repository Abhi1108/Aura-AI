'use client';

import type { ReactNode } from 'react';

export interface PillTabItem<T extends string = string> {
  value: T;
  label: string;
  icon?: ReactNode;
  badge?: string | number;
}

export interface PillTabsProps<T extends string = string> {
  value: T;
  onChange: (value: T) => void;
  items: PillTabItem<T>[];
  className?: string;
}

/** Aura signature gradient pill tabs. */
export function PillTabs<T extends string>({
  value,
  onChange,
  items,
  className = '',
}: PillTabsProps<T>) {
  return (
    <div className={`co-pill-tabs ${className}`} role="tablist">
      {items.map((item) => {
        const isActive = value === item.value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            className={`co-pill-tab ${isActive ? 'active on' : ''}`}
            onClick={() => onChange(item.value)}
          >
            {item.icon ? <span className="inline-flex items-center">{item.icon}</span> : null}
            <span>{item.label}</span>
            {item.badge !== undefined ? (
              <span className="co-pill-badge">{item.badge}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
