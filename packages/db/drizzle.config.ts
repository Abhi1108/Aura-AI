import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { defineConfig } from 'drizzle-kit';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env.v2') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL is required to run Drizzle Kit commands.');
}

function buildDbCredentials(rawUrl: string) {
  const caPath = (process.env.DB_SSL_CA_PATH || process.env.RDS_CA_BUNDLE_PATH || '').trim();
  const hasCaFile = Boolean(caPath && fs.existsSync(caPath));

  try {
    const parsed = new URL(rawUrl);
    const sslParam = (
      parsed.searchParams.get('ssl') ||
      parsed.searchParams.get('sslmode') ||
      parsed.searchParams.get('ssl-mode') ||
      ''
    ).toLowerCase();

    const wantsSsl =
      hasCaFile ||
      parsed.hostname.toLowerCase().endsWith('.rds.amazonaws.com') ||
      sslParam === 'true' ||
      sslParam === 'require' ||
      sslParam === 'required';

    if (wantsSsl && sslParam !== 'false' && sslParam !== 'disable' && sslParam !== 'disabled') {
      return {
        host: parsed.hostname,
        port: Number(parsed.port || 3306),
        user: decodeURIComponent(parsed.username),
        password: decodeURIComponent(parsed.password),
        database: parsed.pathname.replace(/^\//, ''),
        ssl: hasCaFile
          ? { ca: fs.readFileSync(caPath, 'utf8'), rejectUnauthorized: true }
          : { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true' },
      };
    }
  } catch {
    // Fall back to raw URL if parsing fails.
  }

  return { url: rawUrl };
}

export default defineConfig({
  dialect: 'mysql',
  schema: './src/schema/index.ts',
  out: './drizzle',
  dbCredentials: buildDbCredentials(databaseUrl),
  strict: true,
  verbose: true,
});
