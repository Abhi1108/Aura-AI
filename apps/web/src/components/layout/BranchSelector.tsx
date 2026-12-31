'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Building2, Check, ChevronDown, MapPin } from 'lucide-react';
import { useBranch } from '@/contexts/BranchContext';

export function BranchSelector({ compact = false }: { compact?: boolean }) {
  const { branches, selectedBranchId, setSelectedBranch, loading } = useBranch();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  if (loading || branches.length === 0) {
    return null;
  }

  const currentBranch = branches.find((b) => b.id === selectedBranchId) ?? null;

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={`flex items-center gap-2 rounded-xl border border-[#EDE7EA] bg-white text-left transition-colors hover:border-[#CB3273]/40 hover:bg-[#FDF3F8] ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-1.5 text-[13px]'
        }`}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <MapPin className="h-3.5 w-3.5 shrink-0 text-[#A4285E]" />
        <span className="max-w-[150px] truncate font-semibold text-[#181617]">
          {currentBranch ? currentBranch.name : 'All Branches'}
        </span>
        {currentBranch?.city && !compact ? (
          <span className="hidden text-[11px] text-[#7D7579] sm:inline">
            · {currentBranch.city}
          </span>
        ) : null}
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#7D7579] transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open ? (
        <div
          role="listbox"
          className="absolute right-0 z-50 mt-1.5 w-64 rounded-2xl border border-[#EDE7EA] bg-white p-1.5 shadow-xl"
        >
          <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#9A9296]">
            Clinic Location
          </div>
          <button
            type="button"
            role="option"
            aria-selected={selectedBranchId === null}
            onClick={() => {
              setSelectedBranch('');
              setOpen(false);
            }}
            className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-[13px] transition-colors ${
              selectedBranchId === null
                ? 'bg-[#FDF3F8] font-semibold text-[#A4285E]'
                : 'text-[#3F3A3C] hover:bg-[#FAF7F5]'
            }`}
          >
            <span className="flex items-center gap-2">
              <Building2 className="h-3.5 w-3.5 shrink-0" />
              <span>All Branches ({branches.length})</span>
            </span>
            {selectedBranchId === null ? <Check className="h-3.5 w-3.5 text-[#A4285E]" /> : null}
          </button>

          <div className="my-1 border-t border-[#F0EAE6]" />

          <div className="max-h-60 overflow-y-auto">
            {branches.map((branch) => {
              const active = selectedBranchId === branch.id;
              return (
                <button
                  key={branch.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    setSelectedBranch(branch.name);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-[13px] transition-colors ${
                    active
                      ? 'bg-[#FDF3F8] font-semibold text-[#A4285E]'
                      : 'text-[#3F3A3C] hover:bg-[#FAF7F5]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate">{branch.name}</div>
                    {branch.city ? (
                      <div className="truncate text-[11px] text-[#7D7579]">{branch.city}</div>
                    ) : null}
                  </div>
                  {active ? <Check className="h-3.5 w-3.5 shrink-0 text-[#A4285E]" /> : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
