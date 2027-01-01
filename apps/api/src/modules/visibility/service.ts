import {
  and,
  asc,
  branches,
  contacts,
  eq,
  inArray,
  organizationIntegrations,
  organizations,
  sql,
  visibilityAuditAiQuestions,
  visibilityAuditAiResults,
  visibilityAuditKeywords,
  visibilityAuditSummary,
  type AuraDatabase,
} from '@aura/db';
import {
  DEFAULT_GEMINI_FAST_MODEL,
  runMeteredAiPrompt,
  type AiProviderExecutor,
  type AiProviderName,
} from '@aura/ai';
import { decryptSecret } from '../../lib/crypto';
import { AppError } from '../../plugins/error-handler';
import type {
  AiCheckBody,
  CreateAiQuestionBody,
  CreateKeywordBody,
  ScanKeywordsBody,
  VisibilityAiEngine,
} from './schema';

const ENGINE_CONFIG: Record<
  VisibilityAiEngine,
  { label: string; provider: AiProviderName; defaultModel: string; envKey: string }
> = {
  gemini: {
    label: 'Google Gemini',
    provider: 'gemini',
    defaultModel: DEFAULT_GEMINI_FAST_MODEL,
    envKey: 'GEMINI_API_KEY',
  },
};

const DEFAULT_AURA_MENTION_RE =
  /aura\s+(laser|skin|cosmetic|clinic)|dr\.?\s*aditya\s*shah|auralaserclinic|skinnonest/i;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function rankPoints(rank: number | null): number {
  if (!rank) return 0;
  return Math.max(0, (11 - rank) / 10);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function analyseAiResponse(
  text: string,
  citations: string[],
  orgName?: string | null,
  orgWebsite?: string | null,
): {
  mentioned: boolean;
  position: number | null;
  competitors: string[];
  snippet: string;
} {
  const body = text.trim();
  const domain = orgWebsite
    ? orgWebsite
        .replace(/^https?:\/\//i, '')
        .replace(/^www\./i, '')
        .split('/')[0]
        ?.toLowerCase()
    : 'auralaserclinic.com';

  const brandPatterns: RegExp[] = [DEFAULT_AURA_MENTION_RE];
  if (orgName && orgName.trim().length >= 3) {
    brandPatterns.push(new RegExp(escapeRegExp(orgName.trim()), 'i'));
  }

  const textMatched = brandPatterns.some((re) => re.test(body));
  const domainHit =
    Boolean(domain && body.toLowerCase().includes(domain)) ||
    citations.some((url) => Boolean(domain && url.toLowerCase().includes(domain)));

  const mentioned = textMatched || domainHit;

  let position: number | null = null;
  if (mentioned) {
    for (const line of body.split('\n')) {
      if (brandPatterns.some((re) => re.test(line))) {
        const match = /^\s*(?:[#*\-\s]*)(\d{1,2})[.)]\s/.exec(line);
        if (match?.[1]) {
          position = Number.parseInt(match[1], 10);
        }
        break;
      }
    }
  }

  const competitors: string[] = [];
  const boldRegex = /\*\*([^*]{3,60})\*\*/g;
  let boldMatch: RegExpExecArray | null;
  while ((boldMatch = boldRegex.exec(body)) !== null && competitors.length < 6) {
    const candidate = boldMatch[1]?.replace(/[:.]$/, '').trim();
    if (
      candidate &&
      !brandPatterns.some((re) => re.test(candidate)) &&
      !competitors.includes(candidate)
    ) {
      competitors.push(candidate);
    }
  }

  const snippet = body.replace(/\s+/g, ' ').trim().slice(0, 320);
  return { mentioned, position, competitors, snippet };
}

async function resolveProviderApiKey(
  db: AuraDatabase,
  organizationId: number,
  provider: string,
  envKey: string,
  encryptionKey: string,
): Promise<string | undefined> {
  const [integration] = await db
    .select({
      encryptedConfig: organizationIntegrations.encryptedConfig,
    })
    .from(organizationIntegrations)
    .where(
      and(
        eq(organizationIntegrations.organizationId, organizationId),
        eq(organizationIntegrations.provider, provider),
        eq(organizationIntegrations.isEnabled, true),
      ),
    )
    .limit(1);

  if (integration?.encryptedConfig) {
    try {
      const decrypted = decryptSecret(integration.encryptedConfig, encryptionKey);
      if (decrypted.trim().startsWith('{')) {
        const parsed = JSON.parse(decrypted) as { apiKey?: unknown };
        if (typeof parsed.apiKey === 'string' && parsed.apiKey.trim()) {
          return parsed.apiKey.trim();
        }
      } else if (decrypted.trim()) {
        return decrypted.trim();
      }
    } catch {
      // Fall back to environment key if stored credential cannot be decoded
    }
  }

  const envValue = process.env[envKey];
  return envValue && envValue.trim() ? envValue.trim() : undefined;
}

export interface VisibilityFixItem {
  id: string;
  branch: string;
  impact: 'High' | 'Medium';
  title: string;
  done: boolean;
}

/** Returns the tenant-scoped Visibility Audit dashboard state, scores, and fix checklist. */
export async function getVisibilityAuditDashboard(db: AuraDatabase, organizationId: number) {
  const [keywords, aiQuestions, aiResults, summaryRows, orgBranches] = await Promise.all([
    db
      .select()
      .from(visibilityAuditKeywords)
      .where(eq(visibilityAuditKeywords.organizationId, organizationId))
      .orderBy(
        sql`${visibilityAuditKeywords.currentRank} IS NULL`,
        asc(visibilityAuditKeywords.currentRank),
        asc(visibilityAuditKeywords.keyword),
      ),
    db
      .select()
      .from(visibilityAuditAiQuestions)
      .where(eq(visibilityAuditAiQuestions.organizationId, organizationId))
      .orderBy(asc(visibilityAuditAiQuestions.id)),
    db
      .select()
      .from(visibilityAuditAiResults)
      .where(eq(visibilityAuditAiResults.organizationId, organizationId)),
    db
      .select()
      .from(visibilityAuditSummary)
      .where(eq(visibilityAuditSummary.organizationId, organizationId))
      .limit(1),
    db
      .select({
        id: branches.id,
        name: branches.name,
        city: branches.city,
      })
      .from(branches)
      .where(eq(branches.organizationId, organizationId))
      .orderBy(asc(branches.id)),
  ]);

  const summaryRow = summaryRows[0];
  const doneFixIds = Array.isArray(summaryRow?.openFixes)
    ? summaryRow.openFixes.filter((item): item is string => typeof item === 'string')
    : [];

  const categories: Record<string, number> = {};
  for (const kw of keywords) {
    categories[kw.category] = (categories[kw.category] ?? 0) + 1;
  }

  const scanned = keywords.filter((kw) => Boolean(kw.source));
  const withRank = scanned.filter((kw) => kw.currentRank !== null && kw.currentRank > 0);

  const engineIds: VisibilityAiEngine[] = ['gemini'];

  const aiVisibility = engineIds.map((engineId) => {
    const meta = ENGINE_CONFIG[engineId];
    const rows = aiResults.filter((r) => r.engine === engineId);
    const answered = rows.filter((r) => r.answered);
    const mentions = answered.filter((r) => r.mentioned).length;
    return {
      id: engineId,
      engine: meta.label,
      configured: Boolean(process.env[meta.envKey]),
      asked: rows.length,
      answered: answered.length,
      mentions,
      pct: answered.length ? Math.round((mentions / answered.length) * 100) : 0,
      score: answered.length ? `${mentions}/${answered.length}` : null,
    };
  });

  const aiAnswered = aiVisibility.reduce((sum, item) => sum + item.answered, 0);
  const aiMentionsCount = aiVisibility.reduce((sum, item) => sum + item.mentions, 0);

  const branchNames = [
    ...new Set([
      ...orgBranches.map((b) => b.name),
      ...keywords.map((k) => k.branchName),
      ...aiQuestions.map((q) => q.branchName).filter((b): b is string => Boolean(b)),
    ]),
  ];

  const branchScores = branchNames.map((branchName) => {
    const matchedBranch = orgBranches.find(
      (b) => b.name.toLowerCase() === branchName.toLowerCase(),
    );
    const branchKeywords = keywords.filter((k) => k.branchName === branchName);
    const scannedBranch = branchKeywords.filter((k) => Boolean(k.source));
    const rankedBranch = scannedBranch.filter((k) => k.currentRank !== null && k.currentRank > 0);
    const qIds = new Set(
      aiQuestions.filter((q) => q.branchName === branchName).map((q) => q.id),
    );
    const branchAiRows = aiResults.filter((r) => qIds.has(r.questionId) && r.answered);
    const branchAiHits = branchAiRows.filter((r) => r.mentioned).length;
    const rated = scannedBranch.filter((k) => k.rating !== null);
    const rating = rated.length
      ? round1(rated.reduce((sum, k) => sum + Number(k.rating), 0) / rated.length)
      : null;
    const reviews = rated.length ? Math.max(...rated.map((k) => k.reviews ?? 0)) : null;

    const rankScore = scannedBranch.length
      ? scannedBranch.reduce((sum, k) => sum + rankPoints(k.currentRank), 0) / scannedBranch.length
      : null;
    const aiScore = branchAiRows.length ? branchAiHits / branchAiRows.length : null;
    const ratingScore = rating ? Math.min(1, Math.max(0, (rating - 3) / 2)) : null;

    const parts: Array<[number, number]> = [
      [rankScore, 0.6],
      [aiScore, 0.25],
      [ratingScore, 0.15],
    ].filter((pair): pair is [number, number] => pair[0] !== null);
    const totalWeight = parts.reduce((sum, [, weight]) => sum + weight, 0);
    const score = totalWeight
      ? Math.round((parts.reduce((sum, [val, weight]) => sum + val * weight, 0) / totalWeight) * 100)
      : null;

    return {
      branch: branchName,
      city: matchedBranch?.city ?? 'Vadodara',
      keywords: branchKeywords.length,
      scanned: scannedBranch.length,
      top3: rankedBranch.filter((k) => (k.currentRank ?? 999) <= 3).length,
      avgRank: rankedBranch.length
        ? round1(
            rankedBranch.reduce((sum, k) => sum + (k.currentRank ?? 0), 0) / rankedBranch.length,
          )
        : null,
      notRanked: scannedBranch.length - rankedBranch.length,
      rating,
      reviews,
      score,
      aiAnswers: branchAiRows.length ? `${branchAiHits}/${branchAiRows.length}` : null,
    };
  });

  const mapsScore = scanned.length
    ? scanned.reduce((sum, k) => sum + rankPoints(k.currentRank), 0) / scanned.length
    : null;
  const overallAiScore = aiAnswered ? aiMentionsCount / aiAnswered : null;
  const ratedRows = scanned.filter((k) => Number(k.rating) > 0);
  const overallRatingScore = ratedRows.length
    ? ratedRows.reduce((sum, k) => sum + Math.min(1, Math.max(0, (Number(k.rating) - 3) / 2)), 0) /
      ratedRows.length
    : null;
  const networkParts: Array<[number, number]> = [
    [mapsScore, 0.6],
    [overallAiScore, 0.25],
    [overallRatingScore, 0.15],
  ].filter((pair): pair is [number, number] => pair[0] !== null);
  const networkWeight = networkParts.reduce((sum, [, weight]) => sum + weight, 0);
  const networkVisibilityScore = networkWeight
    ? Math.round(
        (networkParts.reduce((sum, [val, weight]) => sum + val * weight, 0) / networkWeight) * 100,
      )
    : null;

  const generatedFixes: Array<Omit<VisibilityFixItem, 'done'>> = [];
  for (const b of branchScores) {
    if (b.scanned > 0 && b.avgRank !== null && b.avgRank > 5) {
      generatedFixes.push({
        id: `rank-${b.branch}`,
        branch: b.branch,
        impact: 'High',
        title: `${b.branch}: average Maps rank is #${b.avgRank} — strengthen Google profile`,
      });
    }
    if (b.rating !== null && b.rating < 4.5) {
      generatedFixes.push({
        id: `rating-${b.branch}`,
        branch: b.branch,
        impact: 'High',
        title: `${b.branch}: rating ${b.rating}★ — reply to reviews and request patient feedback`,
      });
    }
    if (b.scanned > 0 && b.notRanked > 0) {
      generatedFixes.push({
        id: `unranked-${b.branch}`,
        branch: b.branch,
        impact: 'Medium',
        title: `${b.branch}: ${b.notRanked} keyword(s) not in top Maps results`,
      });
    }
  }

  for (const kw of scanned.filter((k) => !k.currentRank || k.currentRank > 3).slice(0, 3)) {
    generatedFixes.push({
      id: `kw-${kw.id}`,
      branch: kw.branchName,
      impact: 'Medium',
      title: `"${kw.keyword}" is ${kw.currentRank ? `#${kw.currentRank}` : 'not ranking'} — optimize landing page & GBP`,
    });
  }

  for (const eng of aiVisibility.filter((e) => e.configured && e.answered > 0 && e.pct < 50)) {
    generatedFixes.push({
      id: `ai-${eng.id}`,
      branch: 'All',
      impact: 'Medium',
      title: `${eng.engine} mentions clinic in only ${eng.score} answers — add FAQ schema`,
    });
  }

  const openFixes: VisibilityFixItem[] = generatedFixes.map((fix) => ({
    ...fix,
    done: doneFixIds.includes(fix.id),
  }));

  const lastAuditAt = scanned.reduce<Date | null>((latest, kw) => {
    if (!kw.lastCheckedAt) return latest;
    if (!latest || kw.lastCheckedAt > latest) return kw.lastCheckedAt;
    return latest;
  }, summaryRow?.lastAuditAt ?? null);

  return {
    branches: orgBranches,
    categories,
    keywords,
    aiQuestions: aiQuestions.map((q) => ({
      ...q,
      results: Object.fromEntries(
        aiResults
          .filter((r) => r.questionId === q.id)
          .map((r) => [
            r.engine,
            {
              answered: r.answered,
              mentioned: r.mentioned,
              position: r.position,
              snippet: r.snippet,
              competitors: r.competitors ?? [],
              citations: r.citations ?? [],
              checkedAt: r.checkedAt,
            },
          ]),
      ),
    })),
    summary: {
      networkVisibilityScore,
      avgRank: withRank.length
        ? round1(withRank.reduce((sum, k) => sum + (k.currentRank ?? 0), 0) / withRank.length)
        : null,
      top3Count: withRank.filter((k) => (k.currentRank ?? 999) <= 3).length,
      top10Count: withRank.filter((k) => (k.currentRank ?? 999) <= 10).length,
      scannedKeywords: scanned.length,
      totalKeywords: keywords.length,
      notRankedCount: scanned.length - withRank.length,
      aiMentions: aiAnswered ? `${aiMentionsCount} of ${aiAnswered}` : null,
      aiAnswered,
      aiMentionsCount,
      lastAuditAt,
      branchScores,
      aiVisibility,
      openFixes,
      doneFixIds,
    },
  };
}

/** Creates or updates a tracked SEO/Maps keyword scoped to the organization. */
export async function upsertVisibilityKeyword(
  db: AuraDatabase,
  organizationId: number,
  input: CreateKeywordBody,
) {
  await db
    .insert(visibilityAuditKeywords)
    .values({
      organizationId,
      keyword: input.keyword,
      category: input.category,
      branchName: input.branchName,
      targetCity: input.targetCity,
    })
    .onDuplicateKeyUpdate({
      set: {
        category: input.category,
        branchName: input.branchName,
        targetCity: input.targetCity,
      },
    });

  const [saved] = await db
    .select()
    .from(visibilityAuditKeywords)
    .where(
      and(
        eq(visibilityAuditKeywords.organizationId, organizationId),
        eq(visibilityAuditKeywords.keyword, input.keyword),
      ),
    )
    .limit(1);

  return saved!;
}

/** Deletes a tracked keyword scoped to the organization; throws 404 if absent. */
export async function deleteVisibilityKeyword(
  db: AuraDatabase,
  organizationId: number,
  keywordId: number,
): Promise<{ deleted: true; id: number }> {
  const [existing] = await db
    .select({ id: visibilityAuditKeywords.id })
    .from(visibilityAuditKeywords)
    .where(
      and(
        eq(visibilityAuditKeywords.id, keywordId),
        eq(visibilityAuditKeywords.organizationId, organizationId),
      ),
    )
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'KEYWORD_NOT_FOUND', 'Tracked keyword not found');
  }

  await db
    .delete(visibilityAuditKeywords)
    .where(
      and(
        eq(visibilityAuditKeywords.id, keywordId),
        eq(visibilityAuditKeywords.organizationId, organizationId),
      ),
    );

  return { deleted: true, id: keywordId };
}

/** Creates or updates an AI visibility tracking question scoped to the organization. */
export async function upsertVisibilityAiQuestion(
  db: AuraDatabase,
  organizationId: number,
  input: CreateAiQuestionBody,
) {
  await db
    .insert(visibilityAuditAiQuestions)
    .values({
      organizationId,
      question: input.question,
      branchName: input.branchName,
    })
    .onDuplicateKeyUpdate({
      set: {
        branchName: input.branchName,
      },
    });

  const [saved] = await db
    .select()
    .from(visibilityAuditAiQuestions)
    .where(
      and(
        eq(visibilityAuditAiQuestions.organizationId, organizationId),
        eq(visibilityAuditAiQuestions.question, input.question),
      ),
    )
    .limit(1);

  return saved!;
}

export interface RunVisibilityAiCheckParams {
  organizationId: number;
  userId: number;
  input: AiCheckBody;
  encryptionKey: string;
  callProvider?: AiProviderExecutor;
}

/** Executes a metered, cached AI visibility check for a question and persists the result. */
export async function runVisibilityAiCheck(
  db: AuraDatabase,
  params: RunVisibilityAiCheckParams,
) {
  const { organizationId, userId, input, encryptionKey, callProvider } = params;

  const [questionRow] = await db
    .select()
    .from(visibilityAuditAiQuestions)
    .where(
      and(
        eq(visibilityAuditAiQuestions.id, input.questionId),
        eq(visibilityAuditAiQuestions.organizationId, organizationId),
      ),
    )
    .limit(1);

  if (!questionRow) {
    throw new AppError(404, 'QUESTION_NOT_FOUND', 'AI visibility question not found');
  }

  const [org] = await db
    .select({
      name: organizations.name,
      website: organizations.website,
    })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);

  const engineMeta = ENGINE_CONFIG[input.engine];
  const apiKey = callProvider
    ? undefined
    : await resolveProviderApiKey(
        db,
        organizationId,
        engineMeta.provider,
        engineMeta.envKey,
        encryptionKey,
      );

  const aiResult = await runMeteredAiPrompt(db, {
    organizationId,
    userId,
    channel: 'visibility_audit',
    provider: engineMeta.provider,
    model: engineMeta.defaultModel,
    prompt: questionRow.question,
    cacheTtlSeconds: input.cacheTtlSeconds,
    apiKey,
    callProvider,
    metadata: {
      engine: input.engine,
      questionId: questionRow.id,
    },
  });

  const answered = aiResult.text.trim().length > 0;
  const analysis = answered
    ? analyseAiResponse(aiResult.text, aiResult.citations, org?.name, org?.website)
    : {
        mentioned: false,
        position: null,
        competitors: [],
        snippet: 'No response returned by AI engine.',
      };

  const citations = aiResult.citations.slice(0, 8);
  const now = new Date();

  await db
    .insert(visibilityAuditAiResults)
    .values({
      organizationId,
      questionId: questionRow.id,
      engine: input.engine,
      answered,
      mentioned: analysis.mentioned,
      position: analysis.position,
      snippet: analysis.snippet,
      competitors: analysis.competitors,
      citations,
      checkedAt: now,
    })
    .onDuplicateKeyUpdate({
      set: {
        answered,
        mentioned: analysis.mentioned,
        position: analysis.position,
        snippet: analysis.snippet,
        competitors: analysis.competitors,
        citations,
        checkedAt: now,
      },
    });

  return {
    questionId: questionRow.id,
    engine: input.engine,
    answered,
    mentioned: analysis.mentioned,
    position: analysis.position,
    snippet: analysis.snippet,
    competitors: analysis.competitors,
    citations,
    cached: aiResult.cached,
    tokensUsed: aiResult.tokensUsed,
    checkedAt: now,
  };
}

function parseKeywordScanJson(rawText: string): {
  currentRank: number | null;
  mapsRank: number | null;
  organicRank: number | null;
  rankedUrl: string | null;
  matchedName: string | null;
  rating: string | null;
  reviews: number | null;
} {
  const cleaned = rawText
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();
  const match = /\{[\s\S]*\}/.exec(cleaned);
  if (!match) {
    return {
      currentRank: null,
      mapsRank: null,
      organicRank: null,
      rankedUrl: null,
      matchedName: null,
      rating: null,
      reviews: null,
    };
  }
  try {
    const parsed = JSON.parse(match[0]) as Record<string, unknown>;
    const toRank = (v: unknown) => {
      const n = Number(v);
      return Number.isInteger(n) && n >= 1 && n <= 100 ? n : null;
    };
    const mapsRank = toRank(parsed.mapsRank);
    const organicRank = toRank(parsed.organicRank);
    const currentRank = toRank(parsed.currentRank) ?? mapsRank ?? organicRank;
    const rawRating = Number(parsed.rating);
    const rating =
      Number.isFinite(rawRating) && rawRating >= 1 && rawRating <= 5
        ? rawRating.toFixed(1)
        : null;
    const rawReviews = Number(parsed.reviews);
    const reviews = Number.isInteger(rawReviews) && rawReviews >= 0 ? rawReviews : null;
    return {
      currentRank,
      mapsRank,
      organicRank,
      rankedUrl: typeof parsed.rankedUrl === 'string' ? parsed.rankedUrl.slice(0, 512) : null,
      matchedName: typeof parsed.matchedName === 'string' ? parsed.matchedName.slice(0, 255) : null,
      rating,
      reviews,
    };
  } catch {
    return {
      currentRank: null,
      mapsRank: null,
      organicRank: null,
      rankedUrl: null,
      matchedName: null,
      rating: null,
      reviews: null,
    };
  }
}

/**
 * Scans tracked visibility keywords using metered Gemini SEO/Maps evaluation
 * and updates rank deltas, history, and organization audit timestamp.
 */
export async function scanVisibilityKeywords(
  db: AuraDatabase,
  params: {
    organizationId: number;
    userId: number;
    input: ScanKeywordsBody;
    encryptionKey: string;
    callProvider?: AiProviderExecutor;
  },
) {
  const { organizationId, userId, input, encryptionKey, callProvider } = params;
  const filters = [eq(visibilityAuditKeywords.organizationId, organizationId)];
  if (input.keywordIds && input.keywordIds.length > 0) {
    filters.push(inArray(visibilityAuditKeywords.id, input.keywordIds));
  }

  const targetKeywords = await db
    .select()
    .from(visibilityAuditKeywords)
    .where(and(...filters))
    .orderBy(asc(visibilityAuditKeywords.id))
    .limit(20);

  if (targetKeywords.length === 0) {
    return { scanned: 0, tokensUsed: 0, items: [] };
  }

  const [org] = await db
    .select({ name: organizations.name, website: organizations.website })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);

  const engineMeta = ENGINE_CONFIG.gemini;
  const apiKey = callProvider
    ? undefined
    : await resolveProviderApiKey(
        db,
        organizationId,
        engineMeta.provider,
        engineMeta.envKey,
        encryptionKey,
      );

  const now = new Date();
  let totalTokensUsed = 0;
  const updatedItems: Array<{ id: number; keyword: string; currentRank: number | null }> = [];

  for (const kw of targetKeywords) {
    const prompt = [
      `Estimate Google Search & Google Maps local ranking position (1-20 or null if not ranked) for:`,
      `Business: ${org?.name ?? 'Aura Clinic'}`,
      org?.website ? `Website: ${org.website}` : null,
      `Branch: ${kw.branchName}, City: ${kw.targetCity}`,
      `Keyword: "${kw.keyword}" (${kw.category})`,
      'Reply strictly as JSON with keys: {"currentRank": number|null, "mapsRank": number|null, "organicRank": number|null, "matchedName": string|null, "rankedUrl": string|null, "rating": number|null, "reviews": number|null}.',
    ]
      .filter(Boolean)
      .join('\n');

    const aiRes = await runMeteredAiPrompt(db, {
      organizationId,
      userId,
      channel: 'visibility_keyword_scan',
      provider: engineMeta.provider,
      model: engineMeta.defaultModel,
      prompt,
      cacheTtlSeconds: input.cacheTtlSeconds,
      apiKey,
      callProvider,
      metadata: { keywordId: kw.id },
    });

    totalTokensUsed += aiRes.tokensUsed;
    const parsed = parseKeywordScanJson(aiRes.text);
    const prevRank = kw.currentRank;
    const rankChange =
      prevRank !== null && parsed.currentRank !== null ? prevRank - parsed.currentRank : 0;

    const history = Array.isArray(kw.history) ? [...kw.history] : [];
    history.push({
      rank: parsed.currentRank,
      source: 'gemini_audit',
      checkedAt: now.toISOString(),
    });

    await db
      .update(visibilityAuditKeywords)
      .set({
        previousRank: prevRank,
        currentRank: parsed.currentRank,
        rankChange,
        mapsRankPrev: kw.mapsRank,
        mapsRank: parsed.mapsRank,
        organicRankPrev: kw.organicRank,
        organicRank: parsed.organicRank,
        rankedUrl: parsed.rankedUrl,
        matchedName: parsed.matchedName ?? org?.name ?? null,
        rating: parsed.rating,
        reviews: parsed.reviews,
        source: 'gemini_audit',
        lastError: null,
        history: history.slice(-20),
        lastCheckedAt: now,
      })
      .where(
        and(
          eq(visibilityAuditKeywords.id, kw.id),
          eq(visibilityAuditKeywords.organizationId, organizationId),
        ),
      );

    updatedItems.push({ id: kw.id, keyword: kw.keyword, currentRank: parsed.currentRank });
  }

  await db
    .insert(visibilityAuditSummary)
    .values({
      organizationId,
      openFixes: [],
      lastAuditAt: now,
    })
    .onDuplicateKeyUpdate({ set: { lastAuditAt: now } });

  return {
    scanned: updatedItems.length,
    tokensUsed: totalTokensUsed,
    items: updatedItems,
  };
}

/** Toggles a fix ID in the organization's visibility_audit_summary checklist. */
export async function toggleVisibilityFix(
  db: AuraDatabase,
  organizationId: number,
  fixId: string,
): Promise<{ done: string[] }> {
  const [existing] = await db
    .select({
      id: visibilityAuditSummary.id,
      openFixes: visibilityAuditSummary.openFixes,
    })
    .from(visibilityAuditSummary)
    .where(eq(visibilityAuditSummary.organizationId, organizationId))
    .limit(1);

  const currentDone = Array.isArray(existing?.openFixes)
    ? existing.openFixes.filter((item): item is string => typeof item === 'string')
    : [];

  const updated = currentDone.includes(fixId)
    ? currentDone.filter((item) => item !== fixId)
    : [...currentDone, fixId];

  if (!existing) {
    await db.insert(visibilityAuditSummary).values({
      organizationId,
      openFixes: updated,
      lastAuditAt: new Date(),
    });
  } else {
    await db
      .update(visibilityAuditSummary)
      .set({ openFixes: updated })
      .where(
        and(
          eq(visibilityAuditSummary.id, existing.id),
          eq(visibilityAuditSummary.organizationId, organizationId),
        ),
      );
  }

  return { done: updated };
}

export interface PublicAuditShareReport {
  company: string | null;
  website: string | null;
  brandAuditReport: string | null;
  createdAt: Date;
}

/**
 * Looks up a shared brand audit report by opaque share token.
 * Explicitly omits all private contact PII (email, phone, WhatsApp, personal notes).
 */
export async function getPublicAuditShareReport(
  db: AuraDatabase,
  token: string,
): Promise<PublicAuditShareReport> {
  const [record] = await db
    .select({
      company: contacts.company,
      website: contacts.website,
      brandAuditReport: contacts.brandAuditReport,
      createdAt: contacts.createdAt,
    })
    .from(contacts)
    .where(eq(contacts.auditShareToken, token))
    .limit(1);

  if (!record) {
    throw new AppError(404, 'AUDIT_REPORT_NOT_FOUND', 'Shared audit report not found');
  }

  return {
    company: record.company,
    website: record.website,
    brandAuditReport: record.brandAuditReport,
    createdAt: record.createdAt,
  };
}
