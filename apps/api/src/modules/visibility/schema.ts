import { z } from 'zod';

/** Supported AI search engines for Visibility Audit brand-mention checks. */
export const VISIBILITY_AI_ENGINES = ['gemini'] as const;

export type VisibilityAiEngine = (typeof VISIBILITY_AI_ENGINES)[number];

/** Request body for creating or updating a tracked SEO/Maps keyword. */
export const CreateKeywordSchema = z
  .object({
    keyword: z.string().trim().min(1).max(191),
    category: z.string().trim().min(1).max(80).default('General Dermatology'),
    branchName: z.string().trim().min(1).max(100).optional(),
    branch: z.string().trim().min(1).max(100).optional(),
    targetCity: z.string().trim().min(1).max(100).default('Vadodara'),
  })
  .transform((val) => ({
    keyword: val.keyword,
    category: val.category,
    branchName: val.branchName ?? val.branch ?? 'Alkapuri',
    targetCity: val.targetCity,
  }));

export type CreateKeywordBody = z.infer<typeof CreateKeywordSchema>;

/** Route param schema for numeric keyword IDs. */
export const KeywordIdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

/** Request body for adding a tracked AI visibility question. */
export const CreateAiQuestionSchema = z
  .object({
    question: z.string().trim().min(3).max(191),
    branchName: z.string().trim().min(1).max(100).nullable().optional(),
    branch: z.string().trim().min(1).max(100).nullable().optional(),
  })
  .transform((val) => ({
    question: val.question,
    branchName: val.branchName ?? val.branch ?? null,
  }));

export type CreateAiQuestionBody = z.infer<typeof CreateAiQuestionSchema>;

/** Request body for running an AI engine mention check on a tracked question. */
export const AiCheckBodySchema = z.object({
  questionId: z.coerce.number().int().positive(),
  engine: z.enum(VISIBILITY_AI_ENGINES),
  cacheTtlSeconds: z.coerce.number().int().min(0).max(2_592_000).default(3600),
});

export type AiCheckBody = z.infer<typeof AiCheckBodySchema>;

/** Request body for toggling a visibility audit fix item in the org checklist. */
export const ToggleFixBodySchema = z.object({
  fixId: z.string().trim().min(1).max(128),
});

export type ToggleFixBody = z.infer<typeof ToggleFixBodySchema>;

/** Route param schema for public audit share tokens. */
export const AuditShareTokenParamSchema = z.object({
  token: z.string().trim().min(8).max(96),
});

/** Request body for scanning tracked SEO/Maps keywords. */
export const ScanKeywordsBodySchema = z.object({
  keywordIds: z.array(z.coerce.number().int().positive()).max(50).optional(),
  cacheTtlSeconds: z.coerce.number().int().min(0).max(86_400).default(3600),
});

export type ScanKeywordsBody = z.infer<typeof ScanKeywordsBodySchema>;
