import type { ReactNode } from 'react';

export interface PageHeadProps {
  title: string;
  subtitle?: string;
  children?: ReactNode;
}

/** Standard Clinic OS page header with title, subtitle, and right-aligned action buttons. */
export function PageHead({ title, subtitle, children }: PageHeadProps) {
  return (
    <div className="co-head co-rise">
      <div>
        <h1>{title}</h1>
        {subtitle ? <p className="co-head-sub">{subtitle}</p> : null}
      </div>
      {children ? <div className="co-head-actions">{children}</div> : null}
    </div>
  );
}
