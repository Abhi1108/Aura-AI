import { and, eq, inArray, like, or } from 'drizzle-orm';
import { closeDbPool, createDbConnection } from '../client';
import {
  agentActivity,
  agentSettings,
  aiResponseCache,
  appointments,
  automationRuns,
  automations,
  bulkAttempts,
  bulkCampaigns,
  bulkContacts,
  calls,
  campaigns,
  clinicNotes,
  clinicPackages,
  clinicPlaybooks,
  clinicReviews,
  clinicReviewSyncState,
  clinicSettings,
  clinicTasks,
  clinicVisits,
  contactConsents,
  contactListItems,
  contactLists,
  contacts,
  emailReplies,
  emailReplyState,
  icps,
  metaComments,
  metaConversations,
  metaMessages,
  outreachEmails,
  proposals,
  salesBrainChats,
  touchpoints,
  usageLedger,
  visibilityAuditAiQuestions,
  visibilityAuditAiResults,
  visibilityAuditKeywords,
  visibilityAuditSummary,
  webhookEvents,
  whatsappConversations,
  whatsappMessages,
  workerJobs,
} from '../schema/index';
import {
  DEMO_AUTOMATION_NAMES,
  DEMO_BULK_CAMPAIGN_NAME,
  DEMO_CAMPAIGN_NAMES,
  DEMO_EMAIL_DOMAIN,
  DEMO_EXT_PREFIX,
  DEMO_ICP_NAMES,
  DEMO_PLAYBOOK_TITLES,
  DEMO_SOURCE,
  DEMO_TREATMENTS,
  loadScriptEnv,
  resolveDemoOrgContext,
} from './demo-context';

loadScriptEnv();

const DEMO_TREATMENT_NAMES = new Set<string>(DEMO_TREATMENTS.map((t) => t.name));

async function flushDemo(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required to run db:flush:demo.');
  }

  const flushAllDevData = process.argv.includes('--all');
  if (
    flushAllDevData &&
    process.env.NODE_ENV === 'production' &&
    !process.argv.includes('--force')
  ) {
    throw new Error(
      'Refusing to run `db:flush:demo --all` in production without explicit `--force`.',
    );
  }
  const { db, pool } = createDbConnection(databaseUrl);

  try {
    const ctx = await resolveDemoOrgContext(db);
    const orgId = ctx.organizationId;

    await db.transaction(async (tx) => {
      if (flushAllDevData) {
        // Delete all transactional/dev data for this organization in safe FK order,
        // preserving core tenant config: organizations, branches, users, user_sessions,
        // user_invites, org_quotas, and organization_integrations.
        await tx.delete(automationRuns).where(eq(automationRuns.organizationId, orgId));
        await tx.delete(automations).where(eq(automations.organizationId, orgId));
        await tx.delete(salesBrainChats).where(eq(salesBrainChats.organizationId, orgId));
        await tx.delete(agentActivity).where(eq(agentActivity.organizationId, orgId));
        await tx.delete(agentSettings).where(eq(agentSettings.organizationId, orgId));
        await tx
          .delete(visibilityAuditAiResults)
          .where(eq(visibilityAuditAiResults.organizationId, orgId));
        await tx
          .delete(visibilityAuditAiQuestions)
          .where(eq(visibilityAuditAiQuestions.organizationId, orgId));
        await tx
          .delete(visibilityAuditSummary)
          .where(eq(visibilityAuditSummary.organizationId, orgId));
        await tx
          .delete(visibilityAuditKeywords)
          .where(eq(visibilityAuditKeywords.organizationId, orgId));
        await tx.delete(workerJobs).where(eq(workerJobs.organizationId, orgId));
        await tx.delete(webhookEvents).where(eq(webhookEvents.organizationId, orgId));
        await tx.delete(emailReplies).where(eq(emailReplies.organizationId, orgId));
        await tx.delete(emailReplyState).where(eq(emailReplyState.organizationId, orgId));
        await tx.delete(metaComments).where(eq(metaComments.organizationId, orgId));
        await tx.delete(metaMessages).where(eq(metaMessages.organizationId, orgId));
        await tx.delete(metaConversations).where(eq(metaConversations.organizationId, orgId));
        await tx.delete(whatsappMessages).where(eq(whatsappMessages.organizationId, orgId));
        await tx
          .delete(whatsappConversations)
          .where(eq(whatsappConversations.organizationId, orgId));
        await tx.delete(bulkAttempts).where(eq(bulkAttempts.organizationId, orgId));
        await tx.delete(bulkContacts).where(eq(bulkContacts.organizationId, orgId));
        await tx.delete(bulkCampaigns).where(eq(bulkCampaigns.organizationId, orgId));
        await tx.delete(calls).where(eq(calls.organizationId, orgId));
        await tx.delete(touchpoints).where(eq(touchpoints.organizationId, orgId));
        await tx.delete(proposals).where(eq(proposals.organizationId, orgId));
        await tx.delete(outreachEmails).where(eq(outreachEmails.organizationId, orgId));
        await tx.delete(campaigns).where(eq(campaigns.organizationId, orgId));
        await tx.delete(icps).where(eq(icps.organizationId, orgId));

        const listRows = await tx
          .select({ id: contactLists.id })
          .from(contactLists)
          .where(eq(contactLists.organizationId, orgId));
        const listIds = listRows.map((r) => r.id);
        if (listIds.length > 0) {
          await tx.delete(contactListItems).where(inArray(contactListItems.listId, listIds));
        }
        await tx.delete(contactLists).where(eq(contactLists.organizationId, orgId));

        await tx.delete(clinicVisits).where(eq(clinicVisits.organizationId, orgId));
        await tx.delete(clinicNotes).where(eq(clinicNotes.organizationId, orgId));
        await tx.delete(clinicTasks).where(eq(clinicTasks.organizationId, orgId));
        await tx.delete(clinicPackages).where(eq(clinicPackages.organizationId, orgId));
        await tx.delete(clinicReviews).where(eq(clinicReviews.organizationId, orgId));
        await tx
          .delete(clinicReviewSyncState)
          .where(eq(clinicReviewSyncState.organizationId, orgId));
        await tx.delete(clinicPlaybooks).where(eq(clinicPlaybooks.organizationId, orgId));
        await tx.delete(appointments).where(eq(appointments.organizationId, orgId));
        await tx.delete(contactConsents).where(eq(contactConsents.organizationId, orgId));
        await tx.delete(contacts).where(eq(contacts.organizationId, orgId));
        await tx.delete(usageLedger).where(eq(usageLedger.organizationId, orgId));
        await tx.delete(aiResponseCache).where(eq(aiResponseCache.organizationId, orgId));
        await tx
          .update(clinicSettings)
          .set({ treatments: [] })
          .where(eq(clinicSettings.organizationId, orgId));
        return;
      }

      // Default mode: delete only demo-seeded rows while keeping user-entered records intact.
      const demoContacts = await tx
        .select({ id: contacts.id })
        .from(contacts)
        .where(
          and(
            eq(contacts.organizationId, orgId),
            or(eq(contacts.source, DEMO_SOURCE), like(contacts.email, `%@${DEMO_EMAIL_DOMAIN}`)),
          ),
        );
      const demoContactIds = demoContacts.map((c) => c.id);

      const demoAutos = await tx
        .select({ id: automations.id })
        .from(automations)
        .where(
          and(
            eq(automations.organizationId, orgId),
            inArray(automations.name, [...DEMO_AUTOMATION_NAMES]),
          ),
        );
      if (demoAutos.length > 0) {
        const autoIds = demoAutos.map((a) => a.id);
        await tx.delete(automationRuns).where(inArray(automationRuns.automationId, autoIds));
        await tx.delete(automations).where(inArray(automations.id, autoIds));
      }

      const demoVisQuestions = await tx
        .select({ id: visibilityAuditAiQuestions.id })
        .from(visibilityAuditAiQuestions)
        .where(
          and(
            eq(visibilityAuditAiQuestions.organizationId, orgId),
            eq(
              visibilityAuditAiQuestions.question,
              'Best laser hair removal clinic in Alkapuri Vadodara',
            ),
          ),
        );
      if (demoVisQuestions.length > 0) {
        const qIds = demoVisQuestions.map((q) => q.id);
        await tx
          .delete(visibilityAuditAiResults)
          .where(inArray(visibilityAuditAiResults.questionId, qIds));
        await tx
          .delete(visibilityAuditAiQuestions)
          .where(inArray(visibilityAuditAiQuestions.id, qIds));
      }
      await tx
        .delete(visibilityAuditKeywords)
        .where(
          and(
            eq(visibilityAuditKeywords.organizationId, orgId),
            eq(visibilityAuditKeywords.source, DEMO_SOURCE),
          ),
        );
      if (demoVisQuestions.length > 0) {
        await tx
          .delete(visibilityAuditSummary)
          .where(eq(visibilityAuditSummary.organizationId, orgId));
      }

      await tx
        .delete(emailReplies)
        .where(
          and(
            eq(emailReplies.organizationId, orgId),
            like(emailReplies.messageId, `<${DEMO_EXT_PREFIX}%`),
          ),
        );
      await tx
        .delete(outreachEmails)
        .where(
          and(
            eq(outreachEmails.organizationId, orgId),
            like(outreachEmails.messageId, `<${DEMO_EXT_PREFIX}%`),
          ),
        );
      await tx
        .delete(metaComments)
        .where(
          and(
            eq(metaComments.organizationId, orgId),
            like(metaComments.externalId, `${DEMO_EXT_PREFIX}%`),
          ),
        );
      await tx
        .delete(metaMessages)
        .where(
          and(
            eq(metaMessages.organizationId, orgId),
            like(metaMessages.externalId, `${DEMO_EXT_PREFIX}%`),
          ),
        );
      await tx
        .delete(metaConversations)
        .where(
          and(
            eq(metaConversations.organizationId, orgId),
            like(metaConversations.externalId, `${DEMO_EXT_PREFIX}%`),
          ),
        );
      await tx
        .delete(whatsappMessages)
        .where(
          and(
            eq(whatsappMessages.organizationId, orgId),
            like(whatsappMessages.waMessageId, `${DEMO_EXT_PREFIX}%`),
          ),
        );
      await tx
        .delete(whatsappConversations)
        .where(
          and(
            eq(whatsappConversations.organizationId, orgId),
            eq(whatsappConversations.nameSource, DEMO_SOURCE),
          ),
        );

      const demoBulks = await tx
        .select({ id: bulkCampaigns.id })
        .from(bulkCampaigns)
        .where(
          and(
            eq(bulkCampaigns.organizationId, orgId),
            eq(bulkCampaigns.name, DEMO_BULK_CAMPAIGN_NAME),
          ),
        );
      if (demoBulks.length > 0) {
        const bulkIds = demoBulks.map((b) => b.id);
        await tx.delete(bulkAttempts).where(inArray(bulkAttempts.campaignId, bulkIds));
        await tx.delete(bulkContacts).where(inArray(bulkContacts.campaignId, bulkIds));
        await tx.delete(bulkCampaigns).where(inArray(bulkCampaigns.id, bulkIds));
      }

      await tx
        .delete(calls)
        .where(
          and(
            eq(calls.organizationId, orgId),
            like(calls.conversationId, `${DEMO_EXT_PREFIX}%`),
          ),
        );

      await tx
        .delete(campaigns)
        .where(
          and(
            eq(campaigns.organizationId, orgId),
            inArray(campaigns.name, [...DEMO_CAMPAIGN_NAMES]),
          ),
        );
      await tx
        .delete(icps)
        .where(and(eq(icps.organizationId, orgId), inArray(icps.name, [...DEMO_ICP_NAMES])));

      await tx
        .delete(clinicReviews)
        .where(
          and(
            eq(clinicReviews.organizationId, orgId),
            like(clinicReviews.externalId, `${DEMO_EXT_PREFIX}%`),
          ),
        );
      await tx
        .delete(clinicPlaybooks)
        .where(
          and(
            eq(clinicPlaybooks.organizationId, orgId),
            inArray(clinicPlaybooks.title, [...DEMO_PLAYBOOK_TITLES]),
          ),
        );

      if (demoContactIds.length > 0) {
        await tx
          .delete(touchpoints)
          .where(and(eq(touchpoints.organizationId, orgId), inArray(touchpoints.contactId, demoContactIds)));
        await tx
          .delete(proposals)
          .where(and(eq(proposals.organizationId, orgId), inArray(proposals.contactId, demoContactIds)));
        await tx
          .delete(clinicVisits)
          .where(and(eq(clinicVisits.organizationId, orgId), inArray(clinicVisits.contactId, demoContactIds)));
        await tx
          .delete(clinicNotes)
          .where(and(eq(clinicNotes.organizationId, orgId), inArray(clinicNotes.contactId, demoContactIds)));
        await tx
          .delete(clinicTasks)
          .where(and(eq(clinicTasks.organizationId, orgId), inArray(clinicTasks.contactId, demoContactIds)));
        await tx
          .delete(clinicPackages)
          .where(and(eq(clinicPackages.organizationId, orgId), inArray(clinicPackages.contactId, demoContactIds)));
        await tx
          .delete(appointments)
          .where(and(eq(appointments.organizationId, orgId), inArray(appointments.contactId, demoContactIds)));
      }

      await tx
        .delete(appointments)
        .where(and(eq(appointments.organizationId, orgId), eq(appointments.source, DEMO_SOURCE)));
      await tx
        .delete(contactConsents)
        .where(
          and(eq(contactConsents.organizationId, orgId), eq(contactConsents.source, DEMO_SOURCE)),
        );
      await tx
        .delete(contacts)
        .where(and(eq(contacts.organizationId, orgId), eq(contacts.source, DEMO_SOURCE)));

      // Remove only the seeded demo treatments while leaving any custom treatments intact.
      const [settingsRow] = await tx
        .select()
        .from(clinicSettings)
        .where(eq(clinicSettings.organizationId, orgId))
        .limit(1);
      if (settingsRow && Array.isArray(settingsRow.treatments)) {
        const filtered = settingsRow.treatments.filter((item) => {
          if (!item || typeof item !== 'object') return true;
          const name = (item as { name?: unknown }).name;
          return typeof name !== 'string' || !DEMO_TREATMENT_NAMES.has(name);
        });
        if (filtered.length !== settingsRow.treatments.length) {
          await tx
            .update(clinicSettings)
            .set({ treatments: filtered })
            .where(eq(clinicSettings.id, settingsRow.id));
        }
      }
    });

    console.log(
      flushAllDevData
        ? `Flushed ALL dev transactional data for org #${orgId} (${ctx.organizationName}). Organizations, branches, users, quotas, and integrations were preserved.`
        : `Flushed demo-seeded data for org #${orgId} (${ctx.organizationName}). Manual entries, users, branches, quotas, and integrations were preserved.`,
    );
  } finally {
    await closeDbPool(pool);
  }
}

flushDemo()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Demo flush failed:', err);
    process.exit(1);
  });
