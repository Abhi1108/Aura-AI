'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  RotateCcw,
  Sliders,
  Users,
  X,
} from 'lucide-react';
import { Modal } from '@/components/common';
import type { ClinicOverviewDto, JourneyStatsDto } from './types';

const STORAGE_KEY = 'aura_clinic_journey_targets_v2';

export interface JourneyStage {
  n: number;
  name: string;
  does: string;
  measure: string;
  value: string;
  subValue?: string;
  target: string;
  ok: boolean;
  href: string;
  stageKey: string;
  matchKeywords: string[];
}

const INITIAL_STAGES_ROW_A: JourneyStage[] = [
  {
    n: 1,
    name: 'Discover',
    does: 'Campaign inquiries, website visits & brand lead generation',
    measure: 'Acquired Enquiries',
    value: '0',
    target: '100+',
    ok: false,
    href: '/clinic/campaigns',
    stageKey: 'discover',
    matchKeywords: ['lead in', 'discover', 'enquiry', 'new'],
  },
  {
    n: 2,
    name: 'Engage',
    does: 'Skin analysis, WhatsApp messages, and direct inbox chats',
    measure: 'Active Conversations',
    value: '0',
    target: '5+',
    ok: false,
    href: '/clinic/inbox',
    stageKey: 'engage',
    matchKeywords: ['engage', 'whatsapp', 'inbox', 'chat', 'contacted'],
  },
  {
    n: 3,
    name: 'Capture and route',
    does: 'Captured clinic contacts, duplicates merged, nearest branch assigned',
    measure: 'Captured Contacts',
    value: '0',
    target: '100+',
    ok: false,
    href: '/clinic/dialer',
    stageKey: 'capture',
    matchKeywords: ['capture', 'routed', 'dialer'],
  },
  {
    n: 4,
    name: 'Qualify',
    does: 'AI voice screening in 5 minutes, treatment interest & safety check',
    measure: 'Qualified Leads',
    value: '0',
    target: '15+',
    ok: false,
    href: '/clinic/agents',
    stageKey: 'qualify',
    matchKeywords: ['qualif', 'hot', 'warm', 'nurture', 'screened'],
  },
  {
    n: 5,
    name: 'Book',
    does: 'Live online bookings, doctor consultation slots, 24h reminders',
    measure: 'Booked Patients',
    value: '0',
    target: '10+',
    ok: false,
    href: '/clinic/appointments',
    stageKey: 'book',
    matchKeywords: ['book', 'appointment', 'scheduled'],
  },
];

const INITIAL_STAGES_ROW_B: JourneyStage[] = [
  {
    n: 6,
    name: 'Consult and convert',
    does: 'Doctor consultation conducted, treatment recommendations & quotes',
    measure: 'Active Consultations',
    value: '0',
    target: '5+',
    ok: false,
    href: '/clinic/appointments',
    stageKey: 'consult',
    matchKeywords: ['consult', 'quote', 'proposal', 'emi'],
  },
  {
    n: 7,
    name: 'Treat and complete',
    does: 'Clinical session tracker, ongoing treatment packages, recovery care',
    measure: 'Active Care Packages',
    value: '0',
    target: '10+',
    ok: false,
    href: '/clinic/patients',
    stageKey: 'treat',
    matchKeywords: ['treat', 'package', 'active', 'session', 'patient', 'won'],
  },
  {
    n: 8,
    name: 'Delight and review',
    does: 'Patient satisfaction check, Google Clinic review requests',
    measure: 'Completed Visits',
    value: '0',
    target: '5+',
    ok: false,
    href: '/clinic/reviews',
    stageKey: 'review',
    matchKeywords: ['review', 'delight', 'satisfaction'],
  },
  {
    n: 9,
    name: 'Retain and expand',
    does: 'Maintenance follow-ups, repeat visits, multi-session packages',
    measure: 'Repeat Consultations',
    value: '0',
    target: '2+',
    ok: false,
    href: '/clinic/retention',
    stageKey: 'retain',
    matchKeywords: ['retain', 'repeat', 'maintenance', 'follow'],
  },
  {
    n: 10,
    name: 'Refer and advocate',
    does: 'Referral rewards, family clinic packages, shared testimonials',
    measure: 'Referral Advocates',
    value: '0',
    target: '2+',
    ok: false,
    href: '/clinic/retention',
    stageKey: 'refer',
    matchKeywords: ['refer', 'advocate', 'family'],
  },
];

interface DraftTarget {
  target: string;
  value: string;
  ok: boolean;
}

function parseTargetThreshold(target: string): number {
  const numeric = Number.parseInt(target.replace(/[^0-9]/g, ''), 10);
  return Number.isFinite(numeric) ? numeric : 1;
}

function computeStageMetrics(
  stage: JourneyStage,
  journeyStats?: JourneyStatsDto,
  overview?: ClinicOverviewDto,
): { value: string; subValue?: string; ok: boolean } {
  const stageRows = journeyStats?.stages ?? overview?.funnel ?? [];
  const totalContacts = journeyStats?.total ?? overview?.kpis.patients ?? 0;

  let count = stageRows
    .filter((row) =>
      stage.matchKeywords.some((kw) => row.stage.toLowerCase().includes(kw)),
    )
    .reduce((acc, row) => acc + row.count, 0);

  let subValue: string | undefined;

  if (stage.stageKey === 'discover' && count === 0) {
    count = totalContacts;
  } else if (stage.stageKey === 'capture') {
    count = totalContacts;
  } else if (stage.stageKey === 'book' && overview) {
    const booked = overview.appointmentSummary.nextBooked + overview.kpis.appointmentsToday;
    if (booked > count) count = booked;
    if (overview.kpis.appointmentsToday > 0) {
      subValue = `(${overview.kpis.appointmentsToday} today)`;
    }
  } else if (stage.stageKey === 'consult' && overview) {
    const visited = overview.appointmentSummary.visited;
    if (visited > count) count = visited;
  } else if (stage.stageKey === 'treat' && overview) {
    if (overview.kpis.packages > count) count = overview.kpis.packages;
  } else if (stage.stageKey === 'review' && overview) {
    if (overview.appointmentSummary.visited > count) {
      count = overview.appointmentSummary.visited;
    }
  }

  const threshold = parseTargetThreshold(stage.target);
  return {
    value: String(count),
    subValue,
    ok: count >= threshold,
  };
}

export interface PatientJourneySectionProps {
  journeyStats?: JourneyStatsDto;
  overview?: ClinicOverviewDto;
  selectedStage?: number | null;
  onSelectStage?: (stage: JourneyStage | null) => void;
}

export function PatientJourneySection({
  journeyStats,
  overview,
  selectedStage = null,
  onSelectStage,
}: PatientJourneySectionProps) {
  const [stagesA, setStagesA] = useState<JourneyStage[]>(INITIAL_STAGES_ROW_A);
  const [stagesB, setStagesB] = useState<JourneyStage[]>(INITIAL_STAGES_ROW_B);
  const [customOverrides, setCustomOverrides] = useState<Record<number, DraftTarget>>({});
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [draftTargets, setDraftTargets] = useState<Record<number, DraftTarget>>({});

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Record<number, DraftTarget>;
        if (parsed && typeof parsed === 'object') {
          setCustomOverrides(parsed);
        }
      }
    } catch {
      // Ignore invalid localStorage payload.
    }
  }, []);

  const displayStagesA = useMemo(
    () =>
      stagesA.map((s) => {
        const live = computeStageMetrics(s, journeyStats, overview);
        const custom = customOverrides[s.n];
        const target = custom?.target ?? s.target;
        const ok = Number(live.value) >= parseTargetThreshold(target);
        return { ...s, value: live.value, subValue: live.subValue, target, ok };
      }),
    [stagesA, journeyStats, overview, customOverrides],
  );

  const displayStagesB = useMemo(
    () =>
      stagesB.map((s) => {
        const live = computeStageMetrics(s, journeyStats, overview);
        const custom = customOverrides[s.n];
        const target = custom?.target ?? s.target;
        const ok = Number(live.value) >= parseTargetThreshold(target);
        return { ...s, value: live.value, subValue: live.subValue, target, ok };
      }),
    [stagesB, journeyStats, overview, customOverrides],
  );

  const allStages = useMemo(
    () => [...displayStagesA, ...displayStagesB],
    [displayStagesA, displayStagesB],
  );
  const onTargetCount = useMemo(() => allStages.filter((s) => s.ok).length, [allStages]);
  const belowTargetCount = useMemo(() => allStages.filter((s) => !s.ok).length, [allStages]);
  const totalPatients = journeyStats?.total ?? overview?.kpis.patients ?? 0;

  function openEditModal() {
    const drafts: Record<number, DraftTarget> = {};
    for (const s of allStages) {
      drafts[s.n] = { target: s.target, value: s.value, ok: s.ok };
    }
    setDraftTargets(drafts);
    setEditModalOpen(true);
  }

  function handleSaveTargets(e: React.FormEvent) {
    e.preventDefault();
    setCustomOverrides(draftTargets);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(draftTargets));
    } catch {
      // Ignore storage quota errors.
    }
    setEditModalOpen(false);
  }

  function handleResetDefaults() {
    setStagesA(INITIAL_STAGES_ROW_A);
    setStagesB(INITIAL_STAGES_ROW_B);
    setCustomOverrides({});
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }
    setEditModalOpen(false);
  }

  function renderStageCard(s: JourneyStage, isRowB: boolean) {
    const isSelected = selectedStage === s.n;
    return (
      <div
        key={s.n}
        className={`pj-st ${isRowB ? 'pj-row-b' : ''} ${isSelected ? 'active' : ''}`}
        style={{ cursor: onSelectStage ? 'pointer' : 'default' }}
        onClick={() => {
          if (!onSelectStage) return;
          onSelectStage(isSelected ? null : s);
        }}
        title={`Stage ${s.n}: ${s.name}`}
      >
        <div className="flex items-center justify-between">
          <span className="pj-num">{s.n}</span>
          <span className={`pj-badge ${s.ok ? 'on-target' : 'below-target'}`}>
            {s.ok ? 'On target' : 'Below target'}
          </span>
        </div>

        <div className="mt-0.5 flex items-center justify-between gap-2">
          <span
            className="text-[16px] font-semibold text-[#172326]"
            style={{ fontFamily: 'var(--font-poppins), Poppins, Inter, sans-serif' }}
          >
            {s.name}
          </span>
          <Link
            href={s.href}
            onClick={(e) => e.stopPropagation()}
            className="co-btn-ghost rounded-md p-0.5"
            title={`Open ${s.name} workspace`}
          >
            <ArrowUpRight size={14} className="text-[#A4285E]" />
          </Link>
        </div>

        <span className="min-h-[34px] text-[12px] leading-[1.4] text-[#5F6B6D]">{s.does}</span>

        <div
          className="mt-auto flex items-end justify-between pt-2"
          style={{ borderTop: isRowB ? '1px solid #F3D9E5' : '1px solid #EDF2F1' }}
        >
          <div>
            <p className="m-0 text-[11.5px] text-[#5F6B6D]">{s.measure}</p>
            <div className="flex flex-wrap items-baseline gap-1.5">
              <p
                className="mt-0.5 text-[22px] font-semibold text-[#172326]"
                style={{ fontFamily: 'var(--font-poppins), Poppins, Inter, sans-serif' }}
              >
                {s.value}
              </p>
              {s.subValue ? (
                <span className="text-[11px] font-medium text-slate-500">{s.subValue}</span>
              ) : null}
            </div>
          </div>
          <div className="text-right text-[11.5px] text-[#5F6B6D]">
            Target
            <br />
            <b className="text-[#2E3B3E]">{s.target}</b>
          </div>
        </div>

        <Link
          href={s.href}
          onClick={(e) => e.stopPropagation()}
          className="pj-st-action"
        >
          <span>Open {s.name}</span>
          <ArrowUpRight size={12} />
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[18px]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2
            className="text-[17px] font-semibold text-[#0F172A]"
            style={{ fontFamily: 'var(--font-poppins), Poppins, Inter, sans-serif' }}
          >
            Patient Journey Lifecycle
          </h2>
          <p className="mt-1 text-[13px] text-[#5F6B6D]">
            Live clinical lifecycle across all 10 Aura acquisition, consultation, treatment, and
            retention stages.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="pj-badge on-target">
            <CheckCircle2 size={13} /> On target {onTargetCount}
          </span>
          <span className="pj-badge below-target">
            <AlertCircle size={13} /> Below target {belowTargetCount}
          </span>
          <button type="button" className="co-btn co-btn-sm" onClick={openEditModal}>
            <Sliders size={13} /> Edit targets
          </button>
          <Link href="/clinic/patients" className="co-btn co-btn-sm">
            <Users size={13} className="text-[#A4285E]" /> Patients ({totalPatients})
          </Link>
          {selectedStage && onSelectStage ? (
            <button
              type="button"
              className="co-btn co-btn-sm"
              onClick={() => onSelectStage(null)}
            >
              <X size={13} /> Clear stage
            </button>
          ) : null}
        </div>
      </div>

      <div>
        <p className="mb-2.5 text-[11.5px] font-bold uppercase tracking-[0.06em] text-[#7C1B4A]">
          Stages 1 to 5 · Win the Patient
        </p>
        <div className="pj-five">{displayStagesA.map((s) => renderStageCard(s, false))}</div>
      </div>

      <div>
        <p className="mb-2.5 text-[11.5px] font-bold uppercase tracking-[0.06em] text-[#7C1B4A]">
          Stages 6 to 10 · Complete the Package and Keep the Patient
        </p>
        <div className="pj-five">{displayStagesB.map((s) => renderStageCard(s, true))}</div>
      </div>

      <Link href="/clinic/audit" className="pj-foundation">
        <span className="rounded-md border border-[#F3D9E5] bg-[#FBE9F1] px-2.5 py-0.5 text-[11.5px] font-bold uppercase tracking-[0.06em] text-[#A4285E]">
          Foundation
        </span>
        <span className="min-w-[240px] flex-1 text-[14.5px] font-semibold text-[#172326]">
          Monthly visibility audit: Google profiles, local rankings, reviews and AI search for
          every branch
        </span>
        <span className="pj-badge on-target">100% Live</span>
        <ArrowUpRight size={15} className="text-[#A4285E]" />
      </Link>

      {editModalOpen ? (
        <Modal
          title="Edit Patient Journey Targets"
          subtitle="Customize performance goals for each stage of the patient lifecycle"
          onClose={() => setEditModalOpen(false)}
          width={580}
        >
          <form onSubmit={handleSaveTargets} className="flex flex-col gap-3.5">
            <div className="flex max-h-[58vh] flex-col gap-3 overflow-y-auto pr-1">
              {allStages.map((s) => {
                const draft = draftTargets[s.n] ?? {
                  target: s.target,
                  value: s.value,
                  ok: s.ok,
                };
                return (
                  <div
                    key={s.n}
                    className="rounded-[10px] border border-[#F3D9E5] px-3.5 py-2.5"
                    style={{ background: s.n <= 5 ? '#FFFFFF' : '#FFF9FC' }}
                  >
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-full text-[11px] font-bold text-white"
                          style={{
                            background:
                              s.n <= 5
                                ? 'linear-gradient(135deg, #A4285E 0%, #CB3273 100%)'
                                : 'linear-gradient(135deg, #7C1B4A 0%, #9E245C 100%)',
                          }}
                        >
                          {s.n}
                        </span>
                        <span className="text-[13px] font-semibold text-[#172326]">{s.name}</span>
                        <span className="text-[11px] text-[#5F6B6D]">({s.measure})</span>
                      </div>

                      <span
                        className="text-[12px] font-semibold"
                        style={{ color: s.ok ? '#059669' : '#D97706' }}
                      >
                        {s.ok ? 'On target' : 'Below target'}
                      </span>
                    </div>

                    <div className="co-form-grid">
                      <div className="co-field">
                        <label className="co-label text-[10px]">Live Value (DB)</label>
                        <input
                          readOnly
                          disabled
                          className="co-input bg-slate-50 text-[12.5px] text-slate-600"
                          value={s.value}
                        />
                      </div>
                      <div className="co-field">
                        <label className="co-label text-[10px]">Target Goal</label>
                        <input
                          className="co-input text-[12.5px]"
                          value={draft.target}
                          onChange={(e) =>
                            setDraftTargets((prev) => ({
                              ...prev,
                              [s.n]: { ...draft, target: e.target.value },
                            }))
                          }
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-2 flex items-center justify-between border-t border-[#EDF2F1] pt-3">
              <button
                type="button"
                className="co-btn co-btn-sm co-btn-ghost text-slate-500"
                onClick={handleResetDefaults}
              >
                <RotateCcw size={12} /> Reset to defaults
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="co-btn co-btn-sm"
                  onClick={() => setEditModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="co-btn co-btn-sm co-btn-primary">
                  <Check size={12} /> Save Targets
                </button>
              </div>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
