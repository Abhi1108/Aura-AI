import { z } from 'zod';

/** Supported inbox channels for unified listing and thread lookup. */
export const InboxChannelSchema = z.enum(['whatsapp', 'instagram', 'facebook', 'email']);

/** Query parameters for listing unified omnichannel inbox threads. */
export const ListInboxQuerySchema = z.object({
  channel: z.enum(['all', 'whatsapp', 'instagram', 'facebook', 'email']).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  search: z.string().trim().max(200).optional(),
});

export type ListInboxQuery = z.infer<typeof ListInboxQuerySchema>;

/** Query parameters for fetching a single conversation thread and its messages. */
export const GetThreadQuerySchema = z.object({
  type: InboxChannelSchema,
  id: z.coerce.number().int().positive(),
});

export type GetThreadQuery = z.infer<typeof GetThreadQuerySchema>;

/** Request body for sending a reply across WhatsApp, Meta IG/FB, or Email. */
export const InboxReplyBodySchema = z
  .object({
    type: InboxChannelSchema,
    conversationId: z.coerce.number().int().positive().optional(),
    contactId: z.coerce.number().int().positive().optional(),
    to: z.string().trim().min(1).max(255).optional(),
    subject: z.string().trim().max(512).optional(),
    message: z.string().trim().min(1).max(4096).optional(),
    templateName: z.string().trim().min(1).max(160).optional(),
    templateLang: z.string().trim().min(2).max(32).optional(),
    templateParams: z.array(z.string().max(500)).max(20).optional(),
  })
  .refine((data) => Boolean(data.message || data.templateName), {
    message: 'Either message or templateName is required',
    path: ['message'],
  })
  .refine((data) => Boolean(data.conversationId || data.contactId || data.to), {
    message: 'conversationId, contactId, or destination address (to) is required',
    path: ['conversationId'],
  });

export type InboxReplyBody = z.infer<typeof InboxReplyBodySchema>;

/** Query parameters for listing Instagram/Facebook comments. */
export const ListMetaCommentsQuerySchema = z.object({
  channel: z.enum(['all', 'instagram', 'facebook']).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export type ListMetaCommentsQuery = z.infer<typeof ListMetaCommentsQuerySchema>;

/** Request body for replying to a Meta (IG/FB) comment. */
export const ReplyMetaCommentBodySchema = z.object({
  commentId: z.union([z.coerce.number().int().positive(), z.string().trim().min(1).max(191)]),
  channel: z.enum(['instagram', 'facebook']).optional(),
  message: z.string().trim().min(1).max(2000),
});

export type ReplyMetaCommentBody = z.infer<typeof ReplyMetaCommentBodySchema>;

/** Request body for toggling visibility (hidden state) on a Meta comment. */
export const SetMetaCommentVisibilityBodySchema = z.object({
  commentId: z.union([z.coerce.number().int().positive(), z.string().trim().min(1).max(191)]),
  hidden: z.boolean(),
});

export type SetMetaCommentVisibilityBody = z.infer<typeof SetMetaCommentVisibilityBodySchema>;
