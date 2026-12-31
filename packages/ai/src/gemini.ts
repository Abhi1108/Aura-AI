import crypto from 'node:crypto';
import {
  aiResponseCache,
  and,
  eq,
  gt,
  gte,
  orgQuotas,
  sql,
  usageLedger,
  type AuraDatabase,
} from '@aura/db';
import { HumanMessage, SystemMessage, type BaseMessage } from '@langchain/core/messages';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { AiGatewayError } from './errors';

export const SUPPORTED_AI_PROVIDERS = ['gemini'] as const;
export type AiProviderName = (typeof SUPPORTED_AI_PROVIDERS)[number];

export const DEFAULT_GEMINI_FAST_MODEL = 'gemini-2.5-flash';
export const DEFAULT_GEMINI_SMART_MODEL = 'gemini-2.5-pro';

/** Result returned by a Gemini LangChain or custom test executor. */
export interface AiProviderResult {
  text: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  citations?: string[];
  raw?: Record<string, unknown>;
}

/** Input passed to the Gemini LangChain runner or test executor. */
export interface AiProviderCallInput {
  provider: AiProviderName;
  model: string;
  prompt: string;
  systemPrompt?: string;
  apiKey?: string;
  timeoutMs: number;
  temperature?: number;
}

/** Pluggable executor signature allowing deterministic unit tests around metered calls. */
export type AiProviderExecutor = (input: AiProviderCallInput) => Promise<AiProviderResult>;

/** Parameters accepted by {@link runMeteredAiPrompt}. */
export interface RunMeteredAiPromptParams {
  organizationId: number;
  userId?: number | null;
  channel: string;
  provider?: AiProviderName | string;
  model?: string;
  prompt: string;
  systemPrompt?: string;
  cacheTtlSeconds?: number;
  apiKey?: string;
  timeoutMs?: number;
  temperature?: number;
  metadata?: Record<string, unknown>;
  callProvider?: AiProviderExecutor;
}

/** Standardized response returned by {@link runMeteredAiPrompt}. */
export interface MeteredAiPromptResult {
  text: string;
  cached: boolean;
  tokensUsed: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
  provider: AiProviderName;
  model: string;
  cacheKey: string;
  citations: string[];
}

const DEFAULT_TIMEOUT_MS = 28_000;

interface ModelRate {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
}

const GEMINI_MODEL_RATES: Record<string, ModelRate> = {
  'gemini-2.5-flash': { inputPerMillionUsd: 0.15, outputPerMillionUsd: 0.6 },
  'gemini-2.5-pro': { inputPerMillionUsd: 1.25, outputPerMillionUsd: 10.0 },
  'gemini-2.0-flash': { inputPerMillionUsd: 0.1, outputPerMillionUsd: 0.4 },
};

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Normalizes prompt text so semantically identical whitespace hits the same cache key. */
export function normalizeAiPrompt(prompt: string, systemPrompt?: string): string {
  const combined = systemPrompt ? `${systemPrompt}\n${prompt}` : prompt;
  return combined.trim().replace(/\s+/g, ' ');
}

/** Computes a deterministic SHA-256 cache key from provider, model, and normalized prompt. */
export function buildAiCacheKey(provider: string, model: string, normalizedPrompt: string): string {
  return sha256Hex(`${provider.toLowerCase()}:${model}:${normalizedPrompt}`);
}

/** Estimates token count (~4 chars/token) when a provider omits usage metadata. */
function estimateTokensFromText(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

/** Estimates USD cost for Gemini prompt and completion tokens. */
export function estimateAiCostUsd(
  model: string,
  promptTokens: number,
  completionTokens: number,
): number {
  const rate = GEMINI_MODEL_RATES[model] ?? GEMINI_MODEL_RATES[DEFAULT_GEMINI_FAST_MODEL]!;
  const cost =
    (promptTokens / 1_000_000) * rate.inputPerMillionUsd +
    (completionTokens / 1_000_000) * rate.outputPerMillionUsd;
  return Number(cost.toFixed(6));
}

function getCurrentMonthStart(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
}

/** Creates a configured LangChain Gemini chat model instance. */
export function createGeminiChatModel(options: {
  apiKey: string;
  model?: string;
  temperature?: number;
}): ChatGoogleGenerativeAI {
  return new ChatGoogleGenerativeAI({
    apiKey: options.apiKey,
    model: options.model?.trim() || DEFAULT_GEMINI_FAST_MODEL,
    temperature: options.temperature ?? 0.3,
  });
}

function extractMessageText(content: unknown): string {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  return content
    .map((part) => {
      if (typeof part === 'string') return part;
      if (typeof part === 'object' && part !== null && 'text' in part) {
        const text = (part as { text?: unknown }).text;
        return typeof text === 'string' ? text : '';
      }
      return '';
    })
    .join('\n')
    .trim();
}

function extractCitations(metadata: Record<string, unknown> | undefined): string[] {
  if (!metadata) return [];
  const grounding = metadata.groundingMetadata as
    | { groundingChunks?: Array<{ web?: { uri?: string } }> }
    | undefined;
  if (!grounding?.groundingChunks) return [];
  return grounding.groundingChunks
    .map((chunk) => chunk.web?.uri)
    .filter((uri): uri is string => Boolean(uri));
}

async function executeGeminiLangChain(input: AiProviderCallInput): Promise<AiProviderResult> {
  if (!input.apiKey) {
    throw new AiGatewayError(503, 'AI_PROVIDER_NOT_CONFIGURED', 'Gemini API key is not configured');
  }

  const chatModel = createGeminiChatModel({
    apiKey: input.apiKey,
    model: input.model,
    temperature: input.temperature,
  });

  const messages: BaseMessage[] = [];
  if (input.systemPrompt) {
    messages.push(new SystemMessage(input.systemPrompt));
  }
  messages.push(new HumanMessage(input.prompt));

  try {
    const response = await chatModel.invoke(messages, {
      signal: AbortSignal.timeout(input.timeoutMs),
    });

    const text = extractMessageText(response.content);
    const usage = response.usage_metadata;
    const responseMeta =
      typeof response.response_metadata === 'object' && response.response_metadata !== null
        ? (response.response_metadata as Record<string, unknown>)
        : undefined;

    return {
      text,
      promptTokens: usage?.input_tokens,
      completionTokens: usage?.output_tokens,
      totalTokens: usage?.total_tokens,
      citations: extractCitations(responseMeta),
      raw: responseMeta,
    };
  } catch (err) {
    if (err instanceof AiGatewayError) throw err;
    const message = err instanceof Error ? err.message : 'Gemini request failed';
    if (/429|rate.?limit|quota/i.test(message)) {
      throw new AiGatewayError(429, 'PROVIDER_RATE_LIMITED', message);
    }
    throw new AiGatewayError(502, 'AI_PROVIDER_ERROR', message);
  }
}

/**
 * Central LangChain-backed Gemini gateway enforcing smart response caching,
 * monthly token hard-stops (`org_quotas`), and `usage_ledger` metering.
 */
export async function runMeteredAiPrompt(
  db: AuraDatabase,
  params: RunMeteredAiPromptParams,
): Promise<MeteredAiPromptResult> {
  const requestedProvider = (params.provider ?? 'gemini').trim().toLowerCase();
  if (requestedProvider !== 'gemini') {
    throw new AiGatewayError(
      400,
      'AI_PROVIDER_UNSUPPORTED',
      `Only Gemini is supported as an AI provider (received "${requestedProvider}")`,
    );
  }

  const provider: AiProviderName = 'gemini';
  const model = params.model?.trim() || DEFAULT_GEMINI_FAST_MODEL;
  const normalizedPrompt = normalizeAiPrompt(params.prompt, params.systemPrompt);
  const cacheKey = buildAiCacheKey(provider, model, normalizedPrompt);
  const cacheTtlSeconds = Math.max(0, Math.floor(params.cacheTtlSeconds ?? 0));
  const now = new Date();

  if (cacheTtlSeconds > 0) {
    const [cached] = await db
      .select({
        id: aiResponseCache.id,
        responseText: aiResponseCache.responseText,
      })
      .from(aiResponseCache)
      .where(
        and(
          eq(aiResponseCache.organizationId, params.organizationId),
          eq(aiResponseCache.cacheKey, cacheKey),
          gt(aiResponseCache.expiresAt, now),
        ),
      )
      .limit(1);

    if (cached) {
      const savedTokens =
        estimateTokensFromText(normalizedPrompt) + estimateTokensFromText(cached.responseText);

      await db
        .update(aiResponseCache)
        .set({
          tokensSaved: sql`${aiResponseCache.tokensSaved} + ${savedTokens}`,
        })
        .where(
          and(
            eq(aiResponseCache.id, cached.id),
            eq(aiResponseCache.organizationId, params.organizationId),
          ),
        );

      return {
        text: cached.responseText,
        cached: true,
        tokensUsed: 0,
        promptTokens: 0,
        completionTokens: 0,
        estimatedCostUsd: 0,
        provider,
        model,
        cacheKey,
        citations: [],
      };
    }
  }

  const [quota] = await db
    .select({
      monthlyTokenLimit: orgQuotas.monthlyTokenLimit,
      hardStopEnabled: orgQuotas.hardStopEnabled,
    })
    .from(orgQuotas)
    .where(eq(orgQuotas.organizationId, params.organizationId))
    .limit(1);

  if (quota?.hardStopEnabled) {
    const monthStart = getCurrentMonthStart(now);
    const [usageRow] = await db
      .select({
        monthlyTokens: sql<number>`COALESCE(SUM(${usageLedger.totalTokens}), 0)`,
      })
      .from(usageLedger)
      .where(
        and(
          eq(usageLedger.organizationId, params.organizationId),
          gte(usageLedger.createdAt, monthStart),
        ),
      );

    const usedTokens = Number(usageRow?.monthlyTokens ?? 0);
    if (usedTokens >= quota.monthlyTokenLimit) {
      throw new AiGatewayError(429, 'AI_QUOTA_EXCEEDED', 'Monthly AI token quota reached');
    }
  }

  const executor = params.callProvider ?? executeGeminiLangChain;
  const result = await executor({
    provider,
    model,
    prompt: params.prompt,
    systemPrompt: params.systemPrompt,
    apiKey: params.apiKey,
    timeoutMs: params.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    temperature: params.temperature,
  });

  const promptTokens = result.promptTokens ?? estimateTokensFromText(normalizedPrompt);
  const completionTokens = result.completionTokens ?? estimateTokensFromText(result.text);
  const totalTokens = result.totalTokens ?? promptTokens + completionTokens;
  const estimatedCostUsd = estimateAiCostUsd(model, promptTokens, completionTokens);

  await db.insert(usageLedger).values({
    organizationId: params.organizationId,
    userId: params.userId ?? null,
    channel: params.channel,
    provider,
    model,
    promptTokens,
    completionTokens,
    totalTokens,
    voiceSeconds: 0,
    estimatedCostUsd: estimatedCostUsd.toFixed(6),
    metadata: {
      ...(params.metadata ?? {}),
      cacheKey,
    },
  });

  if (cacheTtlSeconds > 0 && result.text.trim().length > 0) {
    const expiresAt = new Date(Date.now() + cacheTtlSeconds * 1000);
    await db
      .insert(aiResponseCache)
      .values({
        organizationId: params.organizationId,
        cacheKey,
        provider,
        model,
        responseText: result.text,
        tokensSaved: 0,
        expiresAt,
      })
      .onDuplicateKeyUpdate({
        set: {
          provider,
          model,
          responseText: result.text,
          expiresAt,
        },
      });
  }

  return {
    text: result.text,
    cached: false,
    tokensUsed: totalTokens,
    promptTokens,
    completionTokens,
    estimatedCostUsd,
    provider,
    model,
    cacheKey,
    citations: result.citations ?? [],
  };
}
