import type { ApiSuccessResponse } from '@aura/shared';
import type { SmtpSender } from '@aura/shared/server';
import type { FastifyInstance } from 'fastify';
import type { AiProviderExecutor } from '../../lib/ai-gateway';
import { requireAuth } from '../../middleware/auth';
import {
  ComposeOutreachBodySchema,
  ContactIdParamSchema,
  CreateCampaignBodySchema,
  CreateIcpBodySchema,
  CreatePlaybookBodySchema,
  CreateProposalBodySchema,
  IdParamSchema,
  ListOutreachEmailsQuerySchema,
  ListPlaybooksQuerySchema,
  ListProposalsQuerySchema,
  OrgSlugParamSchema,
  PublicChatbotBodySchema,
  SalesBrainChatBodySchema,
  SendOutreachBodySchema,
  UpdateCampaignBodySchema,
  UpdateIcpBodySchema,
  UpdatePlaybookBodySchema,
  UpdateProposalBodySchema,
} from './schema';
import {
  chatSalesBrain,
  composeOutreachEmail,
  createCampaign,
  createIcp,
  createPlaybook,
  createProposal,
  deleteIcp,
  deleteOutreachEmail,
  deletePlaybook,
  getSalesBrainHistory,
  handlePublicChatbot,
  listCampaigns,
  listIcps,
  listOutreachEmails,
  listPlaybooks,
  listProposals,
  sendOutreachEmail,
  updateCampaign,
  updateIcp,
  updatePlaybook,
  updateProposal,
} from './service';

/** Optional plugin configuration for injecting custom AI/SMTP executors (e.g., in tests). */
export interface CrmRoutesOptions {
  aiCallProvider?: AiProviderExecutor;
  smtpSender?: SmtpSender;
}

/**
 * Registers CRM, Outreach, Proposals, Playbooks, Sales Brain, and Public Chatbot routes under /api/v1.
 */
export async function registerCrmRoutes(
  app: FastifyInstance,
  options: CrmRoutesOptions = {},
): Promise<void> {
  // Public rate-limited clinic FAQ & lead-capture chatbot endpoint
  app.post(
    '/public/chatbot/:orgSlug',
    {
      config: {
        rateLimit: {
          max: 30,
          timeWindow: '1 minute',
        },
      },
    },
    async (request) => {
      const { orgSlug } = OrgSlugParamSchema.parse(request.params);
      const body = PublicChatbotBodySchema.parse(request.body);
      const result = await handlePublicChatbot(app.db, {
        orgSlug,
        input: body,
        encryptionKey: app.env.ENCRYPTION_KEY,
        callProvider: options.aiCallProvider,
      });
      const response: ApiSuccessResponse<typeof result> = { data: result };
      return response;
    },
  );

  // Authenticated tenant-scoped CRM & AI routes
  await app.register(async (crmApp) => {
    crmApp.addHook('preHandler', requireAuth);

    // ICPs
    crmApp.get('/icps', async (request) => {
      const rows = await listIcps(crmApp.db, request.authUser!.organizationId);
      const response: ApiSuccessResponse<typeof rows> = { data: rows };
      return response;
    });

    crmApp.post('/icps', async (request, reply) => {
      const body = CreateIcpBodySchema.parse(request.body);
      const created = await createIcp(
        crmApp.db,
        request.authUser!.organizationId,
        request.authUser!.id,
        body,
      );
      const response: ApiSuccessResponse<typeof created> = { data: created };
      return reply.code(201).send(response);
    });

    crmApp.patch('/icps/:id', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = UpdateIcpBodySchema.parse(request.body);
      const updated = await updateIcp(crmApp.db, request.authUser!.organizationId, id, body);
      const response: ApiSuccessResponse<typeof updated> = { data: updated };
      return response;
    });

    crmApp.delete('/icps/:id', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const result = await deleteIcp(crmApp.db, request.authUser!.organizationId, id);
      const response: ApiSuccessResponse<typeof result> = { data: result };
      return response;
    });

    // Campaigns
    crmApp.get('/campaigns', async (request) => {
      const rows = await listCampaigns(crmApp.db, request.authUser!.organizationId);
      const response: ApiSuccessResponse<typeof rows> = { data: rows };
      return response;
    });

    crmApp.post('/campaigns', async (request, reply) => {
      const body = CreateCampaignBodySchema.parse(request.body);
      const created = await createCampaign(
        crmApp.db,
        request.authUser!.organizationId,
        request.authUser!.id,
        body,
      );
      const response: ApiSuccessResponse<typeof created> = { data: created };
      return reply.code(201).send(response);
    });

    crmApp.patch('/campaigns/:id', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = UpdateCampaignBodySchema.parse(request.body);
      const updated = await updateCampaign(crmApp.db, request.authUser!.organizationId, id, body);
      const response: ApiSuccessResponse<typeof updated> = { data: updated };
      return response;
    });

    // Outreach Emails
    crmApp.get('/outreach/emails', async (request) => {
      const query = ListOutreachEmailsQuerySchema.parse(request.query);
      const { items, total } = await listOutreachEmails(
        crmApp.db,
        request.authUser!.organizationId,
        query,
      );
      const response: ApiSuccessResponse<typeof items> = {
        data: items,
        meta: { page: query.page, limit: query.limit, total },
      };
      return response;
    });

    crmApp.post('/outreach/compose', async (request) => {
      const body = ComposeOutreachBodySchema.parse(request.body);
      const result = await composeOutreachEmail(crmApp.db, {
        organizationId: request.authUser!.organizationId,
        userId: request.authUser!.id,
        input: body,
        encryptionKey: crmApp.env.ENCRYPTION_KEY,
        callProvider: options.aiCallProvider,
      });
      const response: ApiSuccessResponse<typeof result> = { data: result };
      return response;
    });

    crmApp.post('/outreach/send', async (request, reply) => {
      const body = SendOutreachBodySchema.parse(request.body);
      const result = await sendOutreachEmail(
        crmApp.db,
        request.authUser!.organizationId,
        request.authUser!.id,
        body,
        {
          encryptionKey: crmApp.env.ENCRYPTION_KEY,
          smtpSender: options.smtpSender,
        },
      );
      const response: ApiSuccessResponse<typeof result> = { data: result };
      return reply.code(201).send(response);
    });

    crmApp.delete('/outreach/emails/:id', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const result = await deleteOutreachEmail(crmApp.db, request.authUser!.organizationId, id);
      const response: ApiSuccessResponse<typeof result> = { data: result };
      return response;
    });

    // Proposals
    crmApp.get('/proposals', async (request) => {
      const query = ListProposalsQuerySchema.parse(request.query);
      const rows = await listProposals(crmApp.db, request.authUser!.organizationId, query);
      const response: ApiSuccessResponse<typeof rows> = { data: rows };
      return response;
    });

    crmApp.post('/proposals', async (request, reply) => {
      const body = CreateProposalBodySchema.parse(request.body);
      const created = await createProposal(crmApp.db, request.authUser!.organizationId, body);
      const response: ApiSuccessResponse<typeof created> = { data: created };
      return reply.code(201).send(response);
    });

    crmApp.patch('/proposals/:id', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = UpdateProposalBodySchema.parse(request.body);
      const updated = await updateProposal(crmApp.db, request.authUser!.organizationId, id, body);
      const response: ApiSuccessResponse<typeof updated> = { data: updated };
      return response;
    });

    // Clinic Playbooks
    crmApp.get('/playbooks', async (request) => {
      const query = ListPlaybooksQuerySchema.parse(request.query);
      const rows = await listPlaybooks(crmApp.db, request.authUser!.organizationId, query);
      const response: ApiSuccessResponse<typeof rows> = { data: rows };
      return response;
    });

    crmApp.post('/playbooks', async (request, reply) => {
      const body = CreatePlaybookBodySchema.parse(request.body);
      const created = await createPlaybook(crmApp.db, request.authUser!.organizationId, body);
      const response: ApiSuccessResponse<typeof created> = { data: created };
      return reply.code(201).send(response);
    });

    crmApp.patch('/playbooks/:id', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const body = UpdatePlaybookBodySchema.parse(request.body);
      const updated = await updatePlaybook(crmApp.db, request.authUser!.organizationId, id, body);
      const response: ApiSuccessResponse<typeof updated> = { data: updated };
      return response;
    });

    crmApp.delete('/playbooks/:id', async (request) => {
      const { id } = IdParamSchema.parse(request.params);
      const result = await deletePlaybook(crmApp.db, request.authUser!.organizationId, id);
      const response: ApiSuccessResponse<typeof result> = { data: result };
      return response;
    });

    // Sales Brain
    crmApp.get('/sales-brain/:contactId/history', async (request) => {
      const { contactId } = ContactIdParamSchema.parse(request.params);
      const rows = await getSalesBrainHistory(
        crmApp.db,
        request.authUser!.organizationId,
        contactId,
      );
      const response: ApiSuccessResponse<typeof rows> = { data: rows };
      return response;
    });

    crmApp.post('/sales-brain/:contactId/chat', async (request) => {
      const { contactId } = ContactIdParamSchema.parse(request.params);
      const body = SalesBrainChatBodySchema.parse(request.body);
      const result = await chatSalesBrain(crmApp.db, {
        organizationId: request.authUser!.organizationId,
        userId: request.authUser!.id,
        contactId,
        input: body,
        encryptionKey: crmApp.env.ENCRYPTION_KEY,
        callProvider: options.aiCallProvider,
      });
      const response: ApiSuccessResponse<typeof result> = { data: result };
      return response;
    });
  });
}
