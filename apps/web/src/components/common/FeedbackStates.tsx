'use client';

import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Modal } from './Modal';

export interface EmptyStateProps {
  title: string;
  children?: ReactNode;
}

/** Standard centered empty state matching `.co-empty`. */
export function EmptyState({ title, children }: EmptyStateProps) {
  return (
    <div className="co-empty">
      <div className="co-empty-title">{title}</div>
      {children}
    </div>
  );
}

export interface ErrorStateProps {
  title?: string;
  error?: unknown;
  onRetry?: () => void;
}

/** Explicit API failure state — never falls back to dummy/cached placeholder metrics. */
export function ErrorState({
  title = 'Unable to load data from server',
  error,
  onRetry,
}: ErrorStateProps) {
  const detail =
    error instanceof Error && error.message
      ? error.message
      : 'The request failed or timed out. Check your connection and try again.';
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-2xl border border-red-200 bg-red-50/70 px-6 py-8 text-center"
    >
      <AlertCircle className="mb-2.5 h-6 w-6 text-red-600" />
      <div className="text-sm font-bold text-red-900">{title}</div>
      <p className="mt-1 max-w-md text-xs text-red-700">{detail}</p>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="co-btn co-btn-sm mt-4">
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      ) : null}
    </div>
  );
}

/** Standard Clinic OS rose spinner. */
export function Spinner({ label }: { label?: string }) {
  return (
    <div className="co-empty flex flex-col items-center gap-2.5">
      <Loader2 size={20} className="animate-spin text-[#A4285E]" />
      {label ? <span className="co-sm">{label}</span> : null}
    </div>
  );
}

export interface ConfirmDialogProps {
  title: string;
  description: string;
  confirmLabel?: string;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Reusable destructive/confirmation modal dialog. */
export function ConfirmDialog({
  title,
  description,
  confirmLabel = 'Confirm',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal title={title} onClose={onCancel} width={440}>
      <p className="text-sm text-slate-600 leading-relaxed mb-5">{description}</p>
      <div className="flex items-center justify-end gap-2">
        <button type="button" className="co-btn" onClick={onCancel} disabled={loading}>
          Cancel
        </button>
        <button
          type="button"
          className="co-btn co-btn-primary"
          onClick={onConfirm}
          disabled={loading}
        >
          {loading ? 'Processing…' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/** React error boundary catching render failures cleanly without crashing the shell. */
export class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  public override state: ErrorBoundaryState = { hasError: false, message: '' };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'Something went wrong' };
  }

  public override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('UI ErrorBoundary caught error:', error, info.componentStack);
  }

  public override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="clinic-os">
          <div className="co-card">
            <EmptyState title="Something went wrong loading this section">
              <p className="co-sm co-mut mt-1">{this.state.message}</p>
              <button
                type="button"
                className="co-btn co-btn-primary mt-4"
                onClick={() => this.setState({ hasError: false, message: '' })}
              >
                Retry
              </button>
            </EmptyState>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
