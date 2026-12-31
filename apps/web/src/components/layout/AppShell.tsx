'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  BarChart3,
  BookOpen,
  Bot,
  Brain,
  Calendar,
  CalendarCheck,
  ChevronRight,
  ExternalLink,
  FileText,
  Globe,
  Headphones,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  MoreHorizontal,
  PhoneCall,
  PhoneOutgoing,
  Repeat,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  Target,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { apiClient } from '@/lib/api-client';
import { canAccessPath, roleLabel } from '@/lib/permissions';
import { BranchSelector } from './BranchSelector';

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  external?: boolean;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Clinic OS',
    items: [
      { label: 'Clinic Overview', href: '/clinic', icon: Sparkles },
      { label: 'Appointments', href: '/clinic/appointments', icon: CalendarCheck },
      { label: 'Omnichannel Inbox', href: '/clinic/inbox', icon: Inbox },
      { label: 'Patients', href: '/clinic/patients', icon: Users },
      { label: 'Browser Dialer', href: '/clinic/dialer', icon: PhoneCall },
      { label: 'Call Review', href: '/clinic/call-review', icon: Headphones },
      { label: 'Bulk Calling', href: '/bulk-calling', icon: PhoneOutgoing },
    ],
  },
  {
    title: 'Growth & AI',
    items: [
      { label: 'Visibility Audit', href: '/clinic/audit', icon: Globe },
      { label: 'Reviews', href: '/clinic/reviews', icon: Star },
      { label: 'Retention', href: '/clinic/retention', icon: Repeat },
      { label: 'Campaigns', href: '/clinic/campaigns', icon: Target },
      { label: 'Reports', href: '/clinic/reports', icon: BarChart3 },
      { label: 'Playbooks', href: '/clinic/playbooks', icon: BookOpen },
      { label: 'AI Agents', href: '/clinic/agents', icon: Bot },
      { label: 'Agent Hub', href: '/agent-hub', icon: Activity },
    ],
  },
  {
    title: 'CRM & Outreach',
    items: [
      { label: 'Executive Dashboard', href: '/', icon: LayoutDashboard },
      { label: 'Leads', href: '/leads', icon: Users },
      { label: 'ICPs', href: '/icp', icon: Target },
      { label: 'Outreach', href: '/outreach', icon: Send },
      { label: 'Proposals', href: '/proposals', icon: FileText },
      { label: 'Sales Brain', href: '/sales-brain', icon: Brain },
      { label: 'Booking Page', href: '/book', icon: Calendar, external: true },
      { label: 'Chatbot Preview', href: '/chatbot-preview', icon: MessageSquare, external: true },
    ],
  },
  {
    title: 'System',
    items: [
      { label: 'Clinic Settings', href: '/clinic/settings', icon: Settings },
      { label: 'Workspace Settings', href: '/settings', icon: Settings },
      { label: 'Administration', href: '/admin', icon: ShieldCheck },
    ],
  },
];

interface SearchContactResult {
  id: number;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  email: string | null;
  stage: string | null;
}

function AuraBrandMark({ subtitle }: { subtitle?: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <div
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
        style={{ background: 'linear-gradient(135deg, #A4285E, #CB3273)' }}
      >
        <Sparkles className="h-4 w-4" />
      </div>
      <div className="min-w-0">
        <div
          className="truncate text-[16px] font-bold tracking-tight text-[#181617]"
          style={{ fontFamily: 'var(--font-poppins), sans-serif' }}
        >
          Aura AI
        </div>
        {subtitle ? (
          <div className="truncate text-[10px] font-semibold uppercase tracking-wider text-[#9A9296]">
            {subtitle}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function QuickSearchModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchContactResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 40);
    } else {
      setQuery('');
      setResults([]);
      setSearchError(null);
    }
  }, [open]);

  function handleQueryChange(value: string) {
    setQuery(value);
    if (timerRef.current) clearTimeout(timerRef.current);
    const trimmed = value.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearchError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setSearchError(null);
    timerRef.current = setTimeout(async () => {
      try {
        const contacts = await apiClient.get<SearchContactResult[]>(
          `/contacts?search=${encodeURIComponent(trimmed)}&limit=8`,
        );
        setResults(contacts ?? []);
      } catch (err) {
        setResults([]);
        setSearchError(err instanceof Error ? err.message : 'Unable to search contacts right now');
      } finally {
        setLoading(false);
      }
    }, 260);
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-20 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-[#EDE7EA] bg-white shadow-2xl">
        <div className="flex items-center gap-3 border-b border-[#EDE7EA] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[#7D7579]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => handleQueryChange(e.target.value)}
            placeholder="Search patients or leads by name, phone, email…"
            className="flex-1 bg-transparent text-sm text-[#181617] outline-none placeholder:text-[#9A9296]"
          />
          {loading ? (
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-[#A4285E] border-t-transparent" />
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[#7D7579] hover:bg-[#F5F2F3]"
            aria-label="Close search"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto py-2">
          {query.trim().length < 2 ? (
            <div className="px-4 py-8 text-center text-xs text-[#9A9296]">
              Type at least 2 characters to search Aura contacts and patients
            </div>
          ) : searchError ? (
            <div className="mx-4 my-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-center text-xs text-red-700">
              {searchError}
            </div>
          ) : !loading && results.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[#9A9296]">
              No matching contacts found for &ldquo;{query}&rdquo;
            </div>
          ) : (
            results.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onClose();
                  router.push(`/leads/${item.id}`);
                }}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[#FDF3F8]"
              >
                <div
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                  style={{ background: 'linear-gradient(135deg, #A4285E, #CB3273)' }}
                >
                  {(item.firstName?.[0] ?? 'A').toUpperCase()}
                  {(item.lastName?.[0] ?? '').toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold text-[#181617]">
                    {[item.firstName, item.lastName].filter(Boolean).join(' ') || 'Unnamed'}
                  </div>
                  <div className="truncate text-[11px] text-[#7D7579]">
                    {[item.phone, item.email, item.stage].filter(Boolean).join(' · ')}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-[#9A9296]" />
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreDrawerOpen, setMoreDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const isExecutive = user?.role === 'executive';

  const visibleGroups = useMemo(() => {
    return NAV_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter((item) => canAccessPath(user?.role, item.href)),
    })).filter((group) => group.items.length > 0);
  }, [user?.role]);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setMobileMenuOpen(false);
        setMoreDrawerOpen(false);
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
    setMoreDrawerOpen(false);
  }, [pathname]);

  async function handleLogout() {
    await logout();
    router.replace('/login');
  }

  const displayName = user
    ? [user.firstName, user.lastName].filter(Boolean).join(' ') || user.username || user.email
    : 'Aura Team';

  const isItemActive = (href: string) => {
    if (href === '/') return pathname === '/';
    if (href === '/clinic') return pathname === '/clinic';
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  // Dedicated compact CallHub shell for Telecalling Executives
  if (isExecutive) {
    const execNav: NavItem[] = [
      { label: 'Browser Dialer', href: '/clinic/dialer', icon: PhoneCall },
      { label: 'Appointments', href: '/clinic/appointments', icon: CalendarCheck },
      { label: 'Leads', href: '/leads', icon: Users },
    ];
    return (
      <div className="flex min-h-screen flex-col bg-[#FCF7F4]">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[#EDE7EA] bg-white px-4 lg:px-6">
          <div className="flex items-center gap-6">
            <Link href="/clinic/dialer" className="shrink-0">
              <AuraBrandMark subtitle="Executive CallHub" />
            </Link>
            <nav className="hidden items-center gap-1 md:flex">
              {execNav.map((item) => {
                const active = isItemActive(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[13px] font-semibold transition-colors ${
                      active
                        ? 'bg-[#FDF3F8] text-[#A4285E]'
                        : 'text-[#5A5256] hover:bg-[#FAF7F5] hover:text-[#181617]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            <BranchSelector compact />
            <div className="hidden items-center gap-2 rounded-xl bg-[#FAF7F5] px-2.5 py-1.5 text-xs sm:flex">
              <span className="font-semibold text-[#181617]">{displayName}</span>
              <span className="rounded-md bg-[#FBE9F1] px-1.5 py-0.5 text-[10px] font-bold text-[#A4285E]">
                {roleLabel(user?.role)}
              </span>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center gap-1.5 rounded-xl border border-[#EDE7EA] px-2.5 py-1.5 text-xs font-semibold text-[#5A5256] transition-colors hover:bg-[#FEE2E2] hover:text-[#DC2626]"
              title="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 pb-20 md:p-6 md:pb-6">
          {children}
        </main>

        <nav className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[#EDE7EA] bg-white py-2 md:hidden">
          {execNav.map((item) => {
            const active = isItemActive(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center gap-0.5 text-[11px] font-semibold ${
                  active ? 'text-[#A4285E]' : 'text-[#7D7579]'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    );
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-16 items-center justify-between border-b border-[#EDE7EA] px-4">
        <Link href="/clinic" className="min-w-0">
          <AuraBrandMark subtitle="Clinic OS · Growth" />
        </Link>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="rounded-lg p-1.5 text-[#7D7579] hover:bg-[#FAF7F5] lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {visibleGroups.map((group) => (
          <div key={group.title}>
            <div className="mb-1.5 px-2.5 text-[10px] font-bold uppercase tracking-wider text-[#9A9296]">
              {group.title}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = isItemActive(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    target={item.external ? '_blank' : undefined}
                    rel={item.external ? 'noopener noreferrer' : undefined}
                    className={`flex items-center justify-between rounded-xl px-2.5 py-2 text-[13px] font-medium transition-colors ${
                      active
                        ? 'bg-[#FDF3F8] font-semibold text-[#A4285E]'
                        : 'text-[#4B4448] hover:bg-[#FAF7F5] hover:text-[#181617]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active ? 'text-[#A4285E]' : 'text-[#8C8388]'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.external ? (
                      <ExternalLink className="h-3 w-3 shrink-0 text-[#9A9296]" />
                    ) : null}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="border-t border-[#EDE7EA] p-3">
        <div className="flex items-center justify-between gap-2 rounded-xl bg-[#FAF7F5] px-2.5 py-2">
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold text-[#181617]">{displayName}</div>
            <div className="truncate text-[11px] text-[#7D7579]">
              {roleLabel(user?.role)} · {user?.organizationName || 'Aura Clinic'}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="shrink-0 rounded-lg p-1.5 text-[#7D7579] transition-colors hover:bg-[#FEE2E2] hover:text-[#DC2626]"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#FCF7F4]">
      {/* Desktop Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-[248px] shrink-0 border-r border-[#EDE7EA] lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/45" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 h-full w-[264px] border-r border-[#EDE7EA] bg-white shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-[#EDE7EA] bg-white/95 px-4 backdrop-blur-sm lg:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-xl border border-[#EDE7EA] p-2 text-[#4B4448] hover:bg-[#FAF7F5] lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="flex items-center gap-2 rounded-xl border border-[#EDE7EA] bg-[#FAF7F5] px-3 py-1.5 text-xs text-[#7D7579] transition-colors hover:border-[#CB3273]/40 sm:w-64"
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden flex-1 text-left sm:inline">Search patients, leads…</span>
              <kbd className="hidden rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#7D7579] shadow-2xs sm:inline">
                ⌘K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            <BranchSelector />
            {user?.role === 'admin' ? (
              <Link
                href="/admin"
                className={`hidden items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors sm:flex ${
                  pathname.startsWith('/admin')
                    ? 'border-[#A4285E] bg-[#FDF3F8] text-[#A4285E]'
                    : 'border-[#EDE7EA] bg-white text-[#4B4448] hover:border-[#CB3273]/40'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Admin
              </Link>
            ) : null}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 pb-20 lg:p-6 lg:pb-8">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[#EDE7EA] bg-white py-2 lg:hidden">
        {[
          { label: 'Overview', href: '/clinic', icon: Sparkles },
          { label: 'Appts', href: '/clinic/appointments', icon: CalendarCheck },
          { label: 'Inbox', href: '/clinic/inbox', icon: Inbox },
          { label: 'Dialer', href: '/clinic/dialer', icon: PhoneCall },
        ].map((item) => {
          const active = isItemActive(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center gap-0.5 px-2 text-[11px] font-semibold ${
                active ? 'text-[#A4285E]' : 'text-[#7D7579]'
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreDrawerOpen(true)}
          className="flex flex-col items-center gap-0.5 px-2 text-[11px] font-semibold text-[#7D7579]"
        >
          <MoreHorizontal className="h-4 w-4" />
          More
        </button>
      </nav>

      {/* Mobile More Drawer */}
      {moreDrawerOpen ? (
        <div className="fixed inset-0 z-50 flex items-end lg:hidden">
          <div className="fixed inset-0 bg-black/45" onClick={() => setMoreDrawerOpen(false)} />
          <div className="relative z-10 max-h-[75vh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <span className="text-sm font-bold text-[#181617]">All Aura Workspaces</span>
              <button
                type="button"
                onClick={() => setMoreDrawerOpen(false)}
                className="rounded-lg p-1 text-[#7D7579]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4">
              {visibleGroups.map((group) => (
                <div key={group.title}>
                  <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#9A9296]">
                    {group.title}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setMoreDrawerOpen(false)}
                          className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
                            isItemActive(item.href)
                              ? 'border-[#A4285E] bg-[#FDF3F8] text-[#A4285E]'
                              : 'border-[#EDE7EA] text-[#3F3A3C]'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      <QuickSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
