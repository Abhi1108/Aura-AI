const DEFAULT_GRAPH_VERSION = 'v25.0';

/** Explicit credentials required for Meta Graph API (Instagram / Facebook Messenger) calls. */
export interface MetaCredentials {
  accessToken: string;
  graphVersion?: string;
}

/** Input for sending an outbound Instagram DM or Facebook Messenger message. */
export interface SendMetaDmInput extends MetaCredentials {
  recipientId: string;
  text: string;
  messagingType?: 'RESPONSE' | 'UPDATE' | 'MESSAGE_TAG';
}

/** Input for replying to an Instagram or Facebook post comment. */
export interface ReplyToMetaCommentInput extends MetaCredentials {
  channel: 'instagram' | 'facebook';
  commentId: string;
  message: string;
}

/** Input for toggling a like on a Meta comment. */
export interface ToggleMetaCommentLikeInput extends MetaCredentials {
  commentId: string;
  like?: boolean;
}

/** Input for hiding or unhiding a Meta comment. */
export interface SetMetaCommentVisibilityInput extends MetaCredentials {
  commentId: string;
  hidden: boolean;
}

/** Standardized result wrapper for Meta Graph API operations. */
export type MetaApiResult<T> =
  | {
      ok: true;
      data: T;
      raw: Record<string, unknown>;
    }
  | {
      ok: false;
      status?: number;
      errorCode?: string | null;
      error: string;
      raw?: Record<string, unknown>;
    };

interface MetaGraphResponse {
  id?: string;
  message_id?: string;
  recipient_id?: string;
  success?: boolean;
  error?: {
    message?: string;
    code?: number | string;
    error_user_msg?: string;
  };
}

async function callMetaGraph(
  accessToken: string,
  graphVersion: string | undefined,
  path: string,
  method: 'POST' | 'DELETE',
  body: Record<string, unknown> | undefined,
  fetchImpl: typeof fetch,
): Promise<{ ok: true; raw: MetaGraphResponse } | { ok: false; status?: number; errorCode?: string | null; error: string; raw?: Record<string, unknown> }> {
  const token = accessToken.trim();
  if (!token) {
    return { ok: false, error: 'Meta page access token is required' };
  }

  const version = graphVersion?.trim() || DEFAULT_GRAPH_VERSION;
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const url = `https://graph.facebook.com/${encodeURIComponent(version)}${cleanPath}`;

  try {
    const response = await fetchImpl(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

    const raw = (await response.json().catch(() => ({}))) as MetaGraphResponse;
    if (!response.ok || raw.error) {
      return {
        ok: false,
        status: response.status,
        errorCode: raw.error?.code != null ? String(raw.error.code) : null,
        error:
          raw.error?.error_user_msg ||
          raw.error?.message ||
          `Meta Graph API request failed (${response.status})`,
        raw: raw as Record<string, unknown>,
      };
    }

    return { ok: true, raw };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error calling Meta Graph API',
    };
  }
}

/** Sends a direct message via Facebook Messenger or Instagram Messaging API. */
export async function sendMetaDm(
  input: SendMetaDmInput,
  fetchImpl: typeof fetch = fetch,
): Promise<MetaApiResult<{ messageId: string | null; recipientId: string | null }>> {
  const recipientId = input.recipientId.trim();
  const text = input.text.trim();
  if (!recipientId || !text) {
    return { ok: false, error: 'Recipient ID and message text are required' };
  }

  const res = await callMetaGraph(
    input.accessToken,
    input.graphVersion,
    '/me/messages',
    'POST',
    {
      recipient: { id: recipientId },
      message: { text },
      messaging_type: input.messagingType ?? 'RESPONSE',
    },
    fetchImpl,
  );

  if (!res.ok) return res;

  return {
    ok: true,
    data: {
      messageId: res.raw.message_id ?? null,
      recipientId: res.raw.recipient_id ?? recipientId,
    },
    raw: res.raw as Record<string, unknown>,
  };
}

/** Replies publicly to an Instagram or Facebook post comment. */
export async function replyToMetaComment(
  input: ReplyToMetaCommentInput,
  fetchImpl: typeof fetch = fetch,
): Promise<MetaApiResult<{ replyId: string | null }>> {
  const commentId = input.commentId.trim();
  const message = input.message.trim();
  if (!commentId || !message) {
    return { ok: false, error: 'Comment ID and reply message are required' };
  }

  const endpoint = input.channel === 'instagram' ? 'replies' : 'comments';
  const res = await callMetaGraph(
    input.accessToken,
    input.graphVersion,
    `/${encodeURIComponent(commentId)}/${endpoint}`,
    'POST',
    { message },
    fetchImpl,
  );

  if (!res.ok) return res;

  return {
    ok: true,
    data: { replyId: res.raw.id ?? null },
    raw: res.raw as Record<string, unknown>,
  };
}

/** Likes or unlikes a Facebook or Instagram comment via Meta Graph API. */
export async function toggleMetaCommentLike(
  input: ToggleMetaCommentLikeInput,
  fetchImpl: typeof fetch = fetch,
): Promise<MetaApiResult<{ liked: boolean }>> {
  const commentId = input.commentId.trim();
  if (!commentId) {
    return { ok: false, error: 'Comment ID is required' };
  }

  const shouldLike = input.like ?? true;
  const res = await callMetaGraph(
    input.accessToken,
    input.graphVersion,
    `/${encodeURIComponent(commentId)}/likes`,
    shouldLike ? 'POST' : 'DELETE',
    undefined,
    fetchImpl,
  );

  if (!res.ok) return res;

  return {
    ok: true,
    data: { liked: shouldLike },
    raw: res.raw as Record<string, unknown>,
  };
}

/** Hides or unhides a Facebook or Instagram comment via Meta Graph API. */
export async function setMetaCommentVisibility(
  input: SetMetaCommentVisibilityInput,
  fetchImpl: typeof fetch = fetch,
): Promise<MetaApiResult<{ hidden: boolean }>> {
  const commentId = input.commentId.trim();
  if (!commentId) {
    return { ok: false, error: 'Comment ID is required' };
  }

  const res = await callMetaGraph(
    input.accessToken,
    input.graphVersion,
    `/${encodeURIComponent(commentId)}`,
    'POST',
    { is_hidden: input.hidden },
    fetchImpl,
  );

  if (!res.ok) return res;

  return {
    ok: true,
    data: { hidden: input.hidden },
    raw: res.raw as Record<string, unknown>,
  };
}
