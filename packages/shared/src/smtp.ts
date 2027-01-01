import nodemailer from 'nodemailer';

/** Resolved SMTP credentials and sender metadata. */
export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromEmail: string;
  fromName?: string;
}

/** Input parameters for dispatching a transactional/outreach email over SMTP. */
export interface SendSmtpEmailInput {
  config: SmtpConfig;
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  headers?: Record<string, string>;
}

/** Standardized SMTP delivery result. */
export type SmtpSendResult =
  | {
      ok: true;
      messageId: string | null;
      accepted: string[];
    }
  | {
      ok: false;
      error: string;
    };

/** Pluggable SMTP transport function signature (allows deterministic tests). */
export type SmtpSender = (input: SendSmtpEmailInput) => Promise<SmtpSendResult>;

function readNonEmptyString(val: unknown): string | undefined {
  return typeof val === 'string' && val.trim() ? val.trim() : undefined;
}

/**
 * Resolves SMTP configuration from decrypted tenant JSON config, falling back to
 * `process.env.SMTP_*`. Returns `null` when SMTP is unconfigured.
 */
export function resolveSmtpConfig(
  config: Record<string, unknown> | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): SmtpConfig | null {
  const host =
    readNonEmptyString(config?.smtpHost ?? config?.host) ?? readNonEmptyString(env.SMTP_HOST);
  const user =
    readNonEmptyString(config?.smtpUser ?? config?.user ?? config?.username) ??
    readNonEmptyString(env.SMTP_USER);
  const pass =
    readNonEmptyString(config?.smtpPass ?? config?.pass ?? config?.password) ??
    readNonEmptyString(env.SMTP_PASS);

  if (!host || !user || !pass) {
    return null;
  }

  const rawPort = Number(config?.smtpPort ?? config?.port ?? env.SMTP_PORT ?? 587);
  const port = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 587;
  const rawSecure = config?.smtpSecure ?? config?.secure ?? env.SMTP_SECURE;
  const secure =
    typeof rawSecure === 'boolean'
      ? rawSecure
      : typeof rawSecure === 'string'
        ? rawSecure.trim().toLowerCase() === 'true'
        : port === 465;

  const fromEmail =
    readNonEmptyString(config?.smtpFrom ?? config?.fromEmail ?? config?.from) ??
    readNonEmptyString(env.SMTP_FROM) ??
    user;
  const fromName =
    readNonEmptyString(config?.smtpFromName ?? config?.fromName) ??
    readNonEmptyString(env.SMTP_FROM_NAME);

  return {
    host,
    port,
    secure,
    user,
    pass,
    fromEmail,
    fromName,
  };
}

/** Formats plain email copy into a clean minimal HTML body preserving line breaks. */
export function plainTextToEmailHtml(text: string): string {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<div style="font-family:Inter,Arial,sans-serif;font-size:14px;line-height:1.55;color:#111827;white-space:pre-wrap;">${escaped.replace(/\n/g, '<br/>')}</div>`;
}

/** Sends an email through Nodemailer SMTP with bounded timeouts. */
export async function sendSmtpEmail(input: SendSmtpEmailInput): Promise<SmtpSendResult> {
  const { config } = input;
  const fromHeader = config.fromName
    ? `"${config.fromName.replace(/"/g, '')}" <${config.fromEmail}>`
    : config.fromEmail;

  try {
    const transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: {
        user: config.user,
        pass: config.pass,
      },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });

    const info = await transporter.sendMail({
      from: fromHeader,
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html ?? plainTextToEmailHtml(input.text),
      ...(input.replyTo ? { replyTo: input.replyTo } : {}),
      ...(input.headers ? { headers: input.headers } : {}),
    });

    const accepted = Array.isArray(info.accepted)
      ? info.accepted.map((item) => String(item))
      : [];

    return {
      ok: true,
      messageId: typeof info.messageId === 'string' ? info.messageId : null,
      accepted,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'SMTP delivery failed',
    };
  }
}
