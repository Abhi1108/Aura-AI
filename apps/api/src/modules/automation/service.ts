import {
  agentActivity,
  agentSettings,
  and,
  asc,
  automationRuns,
  automations,
  count,
  desc,
  eq,
  sql,
  workerJobs,
  type AuraDatabase,
  type Automation,
  type AutomationRun,
  type WorkerJob,
} from '@aura/db';
import { recordSecurityAudit } from '../../lib/audit';
import type { AuthActor } from '../../middleware/auth';
import { AppError } from '../../plugins/error-handler';
import type {
  CreateAutomationBody,
  ListAgentActivityQuery,
  ListAutomationsQuery,
  ToggleAgentBody,
  TriggerAutomationBody,
  UpdateAutomationBody,
} from './schema';

interface AgentCatalogEntry {
  name: string;
  description: string;
  defaultActive: boolean;
  defaultConfig: Record<string, unknown>;
}

const AGENT_CATALOG: Record<string, AgentCatalogEntry> = {
  brain: {
    name: 'Brain Orchestrator',
    description: 'Coordinates multi-agent lead routing and clinic prioritization',
    defaultActive: true,
    defaultConfig: {},
  },
  scout: {
    name: 'Scout Agent',
    description: 'Enriches incoming leads and clinic profiles',
    defaultActive: true,
    defaultConfig: {},
  },
  sales: {
    name: 'Sales Agent',
    description: 'Drafts personalized outreach and treatment proposals',
    defaultActive: true,
    defaultConfig: { dailyCap: 50 },
  },
  followup: {
    name: 'Follow-up Agent',
    description: 'Manages multi-touch follow-up sequences',
    defaultActive: true,
    defaultConfig: { dailyCap: 15 },
  },
  lead_hunter: {
    name: 'Lead Hunter',
    description: 'Discovers qualified clinic prospects',
    defaultActive: true,
    defaultConfig: { frequency: '24h', minQualScore: 60, dailyTarget: 10 },
  },
  autopilot_email: {
    name: 'Email Autopilot',
    description: 'Automates consent-checked email outreach',
    defaultActive: true,
    defaultConfig: {},
  },
};

export interface AgentStatusDto {
  agentKey: string;
  name: string;
  description: string;
  active: boolean;
  config: Record<string, unknown>;
  updatedAt: Date | null;
}

/* -------------------------------------------------------------------------- */
/*                                Automations                                 */
/* -------------------------------------------------------------------------- */

/** Lists automation workflows belonging to an organization. */
export async function listAutomations(
  db: AuraDatabase,
  organizationId: number,
  query: ListAutomationsQuery,
): Promise<Automation[]> {
  const filters = [eq(automations.organizationId, organizationId)];
  if (query.active !== undefined) {
    filters.push(eq(automations.active, query.active));
  }

  return db
    .select()
    .from(automations)
    .where(and(...filters))
    .orderBy(asc(automations.id));
}

/** Creates an automation workflow scoped to the authenticated organization. */
export async function createAutomation(
  db: AuraDatabase,
  organizationId: number,
  input: CreateAutomationBody,
): Promise<Automation> {
  const [inserted] = await db
    .insert(automations)
    .values({
      organizationId,
      name: input.name,
      trigger: input.trigger,
      description: input.description ?? null,
      active: input.active,
      runs: 0,
      conversions: 0,
      steps: input.steps,
    })
    .$returningId();

  const [created] = await db
    .select()
    .from(automations)
    .where(and(eq(automations.id, inserted!.id), eq(automations.organizationId, organizationId)))
    .limit(1);

  return created!;
}

/** Updates an automation workflow scoped by organization. */
export async function updateAutomation(
  db: AuraDatabase,
  organizationId: number,
  automationId: number,
  input: UpdateAutomationBody,
): Promise<Automation> {
  const [existing] = await db
    .select({ id: automations.id })
    .from(automations)
    .where(and(eq(automations.id, automationId), eq(automations.organizationId, organizationId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'AUTOMATION_NOT_FOUND', 'Automation not found');
  }

  const patch: Partial<typeof automations.$inferInsert> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.trigger !== undefined) patch.trigger = input.trigger;
  if (input.description !== undefined) patch.description = input.description;
  if (input.active !== undefined) patch.active = input.active;
  if (input.steps !== undefined) patch.steps = input.steps;

  await db
    .update(automations)
    .set(patch)
    .where(and(eq(automations.id, automationId), eq(automations.organizationId, organizationId)));

  const [updated] = await db
    .select()
    .from(automations)
    .where(and(eq(automations.id, automationId), eq(automations.organizationId, organizationId)))
    .limit(1);

  return updated!;
}

/** Deletes an automation workflow scoped by organization. */
export async function deleteAutomation(
  db: AuraDatabase,
  organizationId: number,
  automationId: number,
): Promise<{ deleted: true; id: number }> {
  const [existing] = await db
    .select({ id: automations.id })
    .from(automations)
    .where(and(eq(automations.id, automationId), eq(automations.organizationId, organizationId)))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'AUTOMATION_NOT_FOUND', 'Automation not found');
  }

  await db
    .delete(automations)
    .where(and(eq(automations.id, automationId), eq(automations.organizationId, organizationId)));

  return { deleted: true, id: automationId };
}

/**
 * Triggers an automation run and enqueues an asynchronous `automation_step` job
 * in `worker_jobs` inside a database transaction.
 */
export async function triggerAutomation(
  db: AuraDatabase,
  actor: AuthActor,
  automationId: number,
  input: TriggerAutomationBody,
): Promise<{ run: AutomationRun; job: WorkerJob }> {
  const [automation] = await db
    .select()
    .from(automations)
    .where(
      and(eq(automations.id, automationId), eq(automations.organizationId, actor.organizationId)),
    )
    .limit(1);

  if (!automation) {
    throw new AppError(404, 'AUTOMATION_NOT_FOUND', 'Automation not found');
  }

  const runAtMs = Date.now() + input.delaySeconds * 1000;
  const runAt = new Date(Math.floor(runAtMs / 1000) * 1000);

  return db.transaction(async (tx) => {
    const [runInsert] = await tx
      .insert(automationRuns)
      .values({
        organizationId: actor.organizationId,
        automationId: automation.id,
        trigger: automation.trigger,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        context: input.context,
        stepIndex: 0,
        runAfter: runAt,
        status: 'running',
        log: [
          {
            event: 'triggered',
            at: new Date().toISOString(),
            triggeredByUserId: actor.id,
          },
        ],
      })
      .$returningId();

    const runId = runInsert!.id;

    const [jobInsert] = await tx
      .insert(workerJobs)
      .values({
        organizationId: actor.organizationId,
        queue: 'default',
        jobType: 'automation_step',
        payload: {
          automationRunId: runId,
          automationId: automation.id,
          organizationId: actor.organizationId,
          stepIndex: 0,
        },
        status: 'pending',
        attempts: 0,
        maxAttempts: 3,
        runAt,
      })
      .$returningId();

    await tx
      .update(automations)
      .set({
        runs: sql`${automations.runs} + 1`,
      })
      .where(
        and(eq(automations.id, automation.id), eq(automations.organizationId, actor.organizationId)),
      );

    const [[run], [job]] = await Promise.all([
      tx
        .select()
        .from(automationRuns)
        .where(
          and(
            eq(automationRuns.id, runId),
            eq(automationRuns.organizationId, actor.organizationId),
          ),
        )
        .limit(1),
      tx
        .select()
        .from(workerJobs)
        .where(
          and(
            eq(workerJobs.id, jobInsert!.id),
            eq(workerJobs.organizationId, actor.organizationId),
          ),
        )
        .limit(1),
    ]);

    return { run: run!, job: job! };
  });
}

/* -------------------------------------------------------------------------- */
/*                                 Agent Hub                                  */
/* -------------------------------------------------------------------------- */

/** Returns the status and configuration of all Agent Hub agents for an organization. */
export async function getAgentHubStatus(
  db: AuraDatabase,
  organizationId: number,
): Promise<AgentStatusDto[]> {
  const rows = await db
    .select()
    .from(agentSettings)
    .where(eq(agentSettings.organizationId, organizationId));

  const storedMap = new Map(rows.map((row) => [row.agentKey, row]));
  const result: AgentStatusDto[] = [];

  for (const [agentKey, meta] of Object.entries(AGENT_CATALOG)) {
    const stored = storedMap.get(agentKey);
    const mergedConfig: Record<string, unknown> = {
      ...meta.defaultConfig,
      ...(stored?.config ?? {}),
    };
    const active =
      typeof mergedConfig.active === 'boolean' ? mergedConfig.active : meta.defaultActive;

    result.push({
      agentKey,
      name: meta.name,
      description: meta.description,
      active,
      config: mergedConfig,
      updatedAt: stored?.updatedAt ?? null,
    });
    storedMap.delete(agentKey);
  }

  for (const [agentKey, stored] of storedMap.entries()) {
    const active = typeof stored.config.active === 'boolean' ? stored.config.active : true;
    result.push({
      agentKey,
      name: agentKey,
      description: 'Custom organization agent',
      active,
      config: stored.config,
      updatedAt: stored.updatedAt,
    });
  }

  return result;
}

/** Toggles an Agent Hub agent's active state and logs both agent_activity and security audit. */
export async function toggleAgentHubAgent(
  db: AuraDatabase,
  actor: AuthActor,
  agentKey: string,
  input: ToggleAgentBody,
  ipAddress?: string,
): Promise<AgentStatusDto> {
  const catalogEntry = AGENT_CATALOG[agentKey];

  const [existing] = await db
    .select()
    .from(agentSettings)
    .where(
      and(
        eq(agentSettings.organizationId, actor.organizationId),
        eq(agentSettings.agentKey, agentKey),
      ),
    )
    .limit(1);

  const currentConfig: Record<string, unknown> = {
    ...(catalogEntry?.defaultConfig ?? {}),
    ...(existing?.config ?? {}),
  };
  const currentActive =
    typeof currentConfig.active === 'boolean'
      ? currentConfig.active
      : (catalogEntry?.defaultActive ?? true);

  const nextActive = input.active !== undefined ? input.active : !currentActive;
  const nextConfig: Record<string, unknown> = {
    ...currentConfig,
    ...(input.config ?? {}),
    active: nextActive,
  };

  await db
    .insert(agentSettings)
    .values({
      organizationId: actor.organizationId,
      agentKey,
      config: nextConfig,
    })
    .onDuplicateKeyUpdate({
      set: {
        config: nextConfig,
      },
    });

  const [saved] = await db
    .select()
    .from(agentSettings)
    .where(
      and(
        eq(agentSettings.organizationId, actor.organizationId),
        eq(agentSettings.agentKey, agentKey),
      ),
    )
    .limit(1);

  await db.insert(agentActivity).values({
    organizationId: actor.organizationId,
    agentKey,
    event: nextActive ? 'agent.enabled' : 'agent.disabled',
    details: {
      actorUserId: actor.id,
      active: nextActive,
    },
  });

  await recordSecurityAudit(db, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'agent_hub.toggled',
    resourceType: 'agent_setting',
    resourceId: agentKey,
    ipAddress,
    metadata: { agentKey, active: nextActive },
  });

  return {
    agentKey,
    name: catalogEntry?.name ?? agentKey,
    description: catalogEntry?.description ?? 'Custom organization agent',
    active: nextActive,
    config: saved?.config ?? nextConfig,
    updatedAt: saved?.updatedAt ?? new Date(),
  };
}

/** Lists Agent Hub activity events scoped to an organization. */
export async function listAgentHubActivity(
  db: AuraDatabase,
  organizationId: number,
  query: ListAgentActivityQuery,
) {
  const filters = [eq(agentActivity.organizationId, organizationId)];
  if (query.agentKey) {
    filters.push(eq(agentActivity.agentKey, query.agentKey));
  }

  const whereClause = and(...filters);
  const offset = (query.page - 1) * query.limit;

  const [items, totalRows] = await Promise.all([
    db
      .select()
      .from(agentActivity)
      .where(whereClause)
      .orderBy(desc(agentActivity.createdAt), desc(agentActivity.id))
      .limit(query.limit)
      .offset(offset),
    db.select({ total: count() }).from(agentActivity).where(whereClause),
  ]);

  return {
    items,
    total: Number(totalRows[0]?.total ?? 0),
  };
}
