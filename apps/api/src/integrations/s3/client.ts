import crypto from 'node:crypto';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/** Resolved AWS S3 storage configuration from environment variables. */
export interface S3StorageConfig {
  bucket: string;
  region: string;
  publicBaseUrl?: string;
}

/** Input parameters for issuing a pre-signed media upload URL. */
export interface CreatePresignedUploadInput {
  organizationId: number;
  folder: 'logos' | 'recordings' | 'brochures' | 'attachments';
  filename: string;
  contentType: string;
  expiresInSeconds?: number;
}

/** Pre-signed S3 upload response returned to authenticated clients. */
export interface PresignedUploadResult {
  uploadUrl: string;
  objectKey: string;
  publicUrl: string;
  expiresInSeconds: number;
}

/** Reads S3 configuration from environment variables; returns null when unconfigured. */
export function resolveS3Config(env: NodeJS.ProcessEnv = process.env): S3StorageConfig | null {
  const bucket = env.AWS_S3_BUCKET?.trim();
  if (!bucket) return null;

  const region = env.AWS_REGION?.trim() || 'ap-southeast-2';
  const publicBaseUrl = env.AWS_S3_PUBLIC_URL?.trim()?.replace(/\/+$/, '');
  return { bucket, region, publicBaseUrl };
}

function sanitizeFilename(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? 'file';
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'upload.bin';
}

/** Generates a scoped S3 pre-signed PUT URL for clinic media/recording uploads. */
export async function createPresignedS3Upload(
  config: S3StorageConfig,
  input: CreatePresignedUploadInput,
): Promise<PresignedUploadResult> {
  const client = new S3Client({ region: config.region });
  const safeName = sanitizeFilename(input.filename);
  const uniquePrefix = crypto.randomBytes(6).toString('hex');
  const objectKey = `orgs/${input.organizationId}/${input.folder}/${uniquePrefix}-${safeName}`;
  const expiresInSeconds = input.expiresInSeconds ?? 900;

  const command = new PutObjectCommand({
    Bucket: config.bucket,
    Key: objectKey,
    ContentType: input.contentType,
  });

  const uploadUrl = await getSignedUrl(client, command, { expiresIn: expiresInSeconds });
  const publicUrl = config.publicBaseUrl
    ? `${config.publicBaseUrl}/${objectKey}`
    : `https://${config.bucket}.s3.${config.region}.amazonaws.com/${objectKey}`;

  return {
    uploadUrl,
    objectKey,
    publicUrl,
    expiresInSeconds,
  };
}
