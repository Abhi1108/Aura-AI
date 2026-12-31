'use client';

import { X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';

export interface ModalProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  width?: number;
}

/** Accessible centered modal dialog matching Clinic OS `.co-veil` & rise animation. */
export function Modal({ title, subtitle, onClose, children, width = 560 }: ModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[82] flex items-center justify-center p-4">
      <div className="co-veil" onClick={onClose} role="presentation" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative z-[83] flex flex-col overflow-hidden bg-white rounded-2xl max-h-[90dvh]"
        style={{
          width: `min(${width}px, calc(100vw - 24px))`,
          boxShadow: '0 30px 80px -30px rgba(30, 12, 20, .55)',
          animation: 'coRise .3s cubic-bezier(.22,1,.36,1) both',
        }}
      >
        <div className="co-drawer-hd shrink-0 px-5 py-4">
          <div className="flex-1 min-w-0">
            <h2>{title}</h2>
            {subtitle ? <p className="co-sm co-mut mt-1">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            className="co-btn co-btn-sm co-icon-btn"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>
        <div className="px-5 pt-4 pb-6 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
}

export interface DrawerProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  actions?: ReactNode;
}

/** Right-side slide-over drawer matching Clinic OS `.co-drawer`. */
export function Drawer({ title, subtitle, onClose, children, actions }: DrawerProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <>
      <div className="co-veil" onClick={onClose} role="presentation" />
      <aside className="co-drawer" role="dialog" aria-modal="true" aria-label={title}>
        <div className="co-drawer-hd">
          <div className="flex-1 min-w-0">
            <h2>{title}</h2>
            {subtitle ? <p className="co-sm co-mut mt-1">{subtitle}</p> : null}
          </div>
          {actions}
          <button
            type="button"
            className="co-btn co-btn-sm co-icon-btn"
            onClick={onClose}
            aria-label="Close panel"
          >
            <X size={16} />
          </button>
        </div>
        <div className="co-drawer-bd">{children}</div>
      </aside>
    </>
  );
}
