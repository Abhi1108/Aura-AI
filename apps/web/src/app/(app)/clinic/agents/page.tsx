'use client';

import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Bot, Power } from 'lucide-react';
import { toast } from 'sonner';
import {
  Card,
  CardHead,
  DataTable,
  EmptyState,
  ErrorState,
  PageHead,
  Spinner,
  StatusChip,
} from '@/components/common';
import { useAuth } from '@/contexts/AuthContext';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { datetimeLabel } from '@/lib/utils';

interface AgentStatus {
  agentKey: string;
  name: string;
  description: string;
  active: boolean;
  config: Record<string, unknown>;
}

interface AgentActivityItem {
  id: number;
  agentKey: string;
  action: string;
  summary: string | null;
  status: string;
  createdAt: string;
}

export default function ClinicAgentsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const canToggle = user?.role === 'admin' || user?.role === 'leader';

  const statusQuery = useQuery({
    queryKey: ['agent-hub', 'status'],
    queryFn: () => apiClient.get<AgentStatus[]>('/agent-hub/status'),
    staleTime: 30_000,
  });

  const activityQuery = useQuery({
    queryKey: ['agent-hub', 'activity'],
    queryFn: () => apiClient.get<AgentActivityItem[]>('/agent-hub/activity?limit=25'),
    staleTime: 30_000,
  });

  const toggleMut = useMutation({
    mutationFn: ({ key, active }: { key: string; active: boolean }) =>
      apiClient.post(`/agent-hub/${key}/toggle`, { active }),
    onSuccess: (_, vars) => {
      toast.success(vars.active ? 'AI agent enabled' : 'AI agent paused');
      void queryClient.invalidateQueries({ queryKey: ['agent-hub'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to toggle agent');
    },
  });

  const agents = statusQuery.data ?? [];

  return (
    <div className="clinic-os space-y-5">
      <PageHead
        title="Aura AI Agents"
        subtitle="Enable, monitor, and audit autonomous AI assistants operating across your clinic"
      />

      {statusQuery.isLoading ? (
        <Spinner label="Loading AI agent status…" />
      ) : statusQuery.isError ? (
        <ErrorState
          title="Unable to load AI agent status"
          error={statusQuery.error}
          onRetry={() => void statusQuery.refetch()}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {agents.map((agent) => (
            <Card key={agent.agentKey}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FDF3F8] text-[#A4285E]">
                    <Bot className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-[#181617]">{agent.name}</div>
                    <p className="mt-0.5 text-xs text-[#7D7579]">{agent.description}</p>
                  </div>
                </div>
                <StatusChip status={agent.active ? 'active' : 'inactive'} />
              </div>

              {canToggle ? (
                <div className="mt-4 flex justify-end border-t border-[#F0EAE6] pt-3">
                  <button
                    type="button"
                    className={`co-btn co-btn-sm ${agent.active ? '' : 'co-btn-primary'}`}
                    disabled={toggleMut.isPending}
                    onClick={() =>
                      toggleMut.mutate({ key: agent.agentKey, active: !agent.active })
                    }
                  >
                    <Power className="h-3.5 w-3.5" />
                    {agent.active ? 'Pause Agent' : 'Enable Agent'}
                  </button>
                </div>
              ) : null}
            </Card>
          ))}
        </div>
      )}

      <Card flush>
        <CardHead title="Recent Agent Executions" hint="Latest automated actions and telemetry">
          <Activity className="h-4 w-4 text-[#A4285E]" />
        </CardHead>
        {activityQuery.isLoading ? (
          <Spinner label="Loading activity…" />
        ) : activityQuery.isError ? (
          <div className="p-4">
            <ErrorState
              title="Unable to load agent activity"
              error={activityQuery.error}
              onRetry={() => void activityQuery.refetch()}
            />
          </div>
        ) : (
          <DataTable
            rows={activityQuery.data ?? []}
            rowKey={(a) => a.id}
            emptyState={<EmptyState title="No AI agent executions logged yet" />}
            columns={[
              {
                key: 'agent',
                header: 'Agent',
                render: (a) => <span className="font-semibold text-[#181617]">{a.agentKey}</span>,
              },
              { key: 'action', header: 'Action', render: (a) => a.action },
              {
                key: 'summary',
                header: 'Summary',
                render: (a) => <span className="text-xs text-[#5A5256]">{a.summary || '—'}</span>,
              },
              {
                key: 'status',
                header: 'Status',
                render: (a) => <StatusChip status={a.status} />,
              },
              {
                key: 'time',
                header: 'Time',
                render: (a) => (
                  <span className="text-xs text-[#7D7579]">{datetimeLabel(a.createdAt)}</span>
                ),
              },
            ]}
          />
        )}
      </Card>
    </div>
  );
}
