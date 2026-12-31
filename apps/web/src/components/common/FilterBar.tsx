'use client';

import { Search } from 'lucide-react';
import type { ReactNode } from 'react';

export interface FilterBarProps {
  search: string;
  onSearchChange: (value: string) => void;
  placeholder?: string;
  children?: ReactNode;
}

/** Shared search and filter controls bar matching Clinic OS input geometry. */
export function FilterBar({
  search,
  onSearchChange,
  placeholder = 'Search…',
  children,
}: FilterBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="relative flex-1 min-w-[220px] max-w-sm">
        <Search
          size={15}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
        />
        <input
          type="search"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={placeholder}
          className="co-input pl-9"
        />
      </div>
      {children}
    </div>
  );
}
