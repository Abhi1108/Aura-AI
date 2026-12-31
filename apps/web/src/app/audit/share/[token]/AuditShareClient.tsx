'use client';

import React, { useEffect, useState } from 'react';
import { Globe, Printer, XCircle, Zap } from 'lucide-react';
import { ApiClientError, apiClient } from '@/lib/api-client';

interface PublicAuditReport {
  company: string | null;
  website: string | null;
  brandAuditReport: string | null;
  createdAt: string;
}

export function AuditShareClient({ token }: { token: string }) {
  const [data, setData] = useState<PublicAuditReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    apiClient
      .get<PublicAuditReport>(`/public/audit-share/${encodeURIComponent(token)}`)
      .then((report) => {
        setData(report);
        setError(null);
      })
      .catch((err) => {
        setError(err instanceof ApiClientError ? err.message : 'Unable to load shared report.');
      })
      .finally(() => setLoading(false));
  }, [token]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FCF7F4]">
        <div className="flex items-center gap-2 text-sm text-[#7D7579]">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-[#A4285E] border-t-transparent" />
          Loading Aura Brand Audit Report…
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FCF7F4] p-4">
        <div className="max-w-sm rounded-2xl border border-[#EDE7EA] bg-white p-8 text-center shadow-sm">
          <XCircle className="mx-auto mb-3 h-10 w-10 text-red-500" />
          <h1 className="mb-1 text-base font-bold text-[#181617]">Report Not Found</h1>
          <p className="text-sm text-[#7D7579]">
            {error || 'This shared audit link is invalid or has expired.'}
          </p>
        </div>
      </div>
    );
  }

  const companyName = data.company || 'Clinic Visibility Report';
  const websiteHref = data.website
    ? data.website.startsWith('http')
      ? data.website
      : `https://${data.website}`
    : null;

  return (
    <div className="min-h-screen bg-[#FCF7F4] print:bg-white">
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
        <div className="overflow-hidden rounded-2xl border border-[#EDE7EA] bg-white shadow-sm">
          <div
            className="flex flex-wrap items-start justify-between gap-4 px-6 py-6"
            style={{ background: 'linear-gradient(135deg, #2A0A18 0%, #A4285E 100%)' }}
          >
            <div>
              <div className="mb-2 flex items-center gap-2">
                <Zap className="h-4 w-4 text-[#F9A8D4]" />
                <span className="text-xs font-bold tracking-widest text-[#F9A8D4] uppercase">
                  Brand Visibility Audit
                </span>
              </div>
              <h1
                className="text-2xl font-bold text-white"
                style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
              >
                {companyName}
              </h1>
              {websiteHref ? (
                <a
                  href={websiteHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-flex items-center gap-1.5 text-sm text-white/85 hover:underline"
                >
                  <Globe className="h-3.5 w-3.5" />
                  {data.website}
                </a>
              ) : null}
              <div className="mt-2 text-xs text-white/65">
                Generated {new Date(data.createdAt).toLocaleDateString()}
              </div>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm hover:bg-white/25 print:hidden"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / Save PDF
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-[#EDE7EA] bg-white p-6 shadow-sm">
          <div className="mb-3 text-xs font-bold tracking-wider text-[#A4285E] uppercase">
            AI Brand Report
          </div>
          {data.brandAuditReport ? (
            <div className="space-y-3 text-sm leading-relaxed whitespace-pre-line text-[#3F3A3C]">
              {data.brandAuditReport}
            </div>
          ) : (
            <p className="text-sm text-[#7D7579]">
              Detailed audit findings are being prepared for this report.
            </p>
          )}
        </div>

        <div className="pb-4 text-center text-xs text-[#9A9296]">
          Read-only report shared securely by Aura AI
        </div>
      </div>
    </div>
  );
}
