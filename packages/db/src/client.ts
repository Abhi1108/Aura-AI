import fs from 'node:fs';
import { drizzle, type MySql2Database } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import mysql, { type Pool, type SslOptions } from 'mysql2/promise';
import * as schema from './schema/index';

export type AuraDatabase = MySql2Database<typeof schema>;
export type DbPool = Pool;

export interface DbConnection {
  pool: DbPool;
  db: AuraDatabase;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function isLoopbackDatabaseUrl(databaseUrl: string): boolean {
  try {
    const parsed = new URL(databaseUrl);
    return (
      LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase()) &&
      parsed.searchParams.get('allowPublicKeyRetrieval') !== 'false' &&
      !parsed.searchParams.has('ssl')
    );
  } catch {
    return false;
  }
}

function resolveSslOptions(databaseUrl: string): SslOptions | undefined {
  const caPath = (process.env.DB_SSL_CA_PATH || process.env.RDS_CA_BUNDLE_PATH || '').trim();
  if (caPath && fs.existsSync(caPath)) {
    return {
      ca: fs.readFileSync(caPath, 'utf8'),
      rejectUnauthorized: true,
    };
  }

  try {
    const parsed = new URL(databaseUrl);
    const host = parsed.hostname.toLowerCase();
    const sslParam = (
      parsed.searchParams.get('ssl') ||
      parsed.searchParams.get('sslmode') ||
      parsed.searchParams.get('ssl-mode') ||
      ''
    ).toLowerCase();

    if (sslParam === 'false' || sslParam === 'disable' || sslParam === 'disabled') {
      return undefined;
    }

    const wantsSsl =
      sslParam === 'true' ||
      sslParam === 'require' ||
      sslParam === 'required' ||
      sslParam === 'verify_ca' ||
      sslParam === 'verify_identity' ||
      sslParam === 'no-verify' ||
      host.endsWith('.rds.amazonaws.com');

    if (!wantsSsl) {
      return undefined;
    }

    return {
      rejectUnauthorized:
        process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true' ||
        sslParam === 'verify_ca' ||
        sslParam === 'verify_identity',
    };
  } catch {
    return undefined;
  }
}

/** Creates a pooled MySQL 8.0 connection bound to the Drizzle schema. */
export function createDbConnection(databaseUrl: string): DbConnection {
  const ssl = resolveSslOptions(databaseUrl);
  const pool = mysql.createPool({
    uri: databaseUrl,
    connectionLimit: 15,
    waitForConnections: true,
    queueLimit: 0,
    enableKeepAlive: true,
    timezone: 'Z',
    ...(ssl ? { ssl } : {}),
    ...(!ssl && isLoopbackDatabaseUrl(databaseUrl) ? { allowPublicKeyRetrieval: true } : {}),
  });

  const db = drizzle(pool, { schema, mode: 'default' });
  return { pool, db };
}

/** Verifies MySQL connectivity with a lightweight ping query. */
export async function pingDb(pool: Pool): Promise<boolean> {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}

/** Applies Drizzle SQL migrations from the specified folder. */
export async function runMigrations(db: AuraDatabase, migrationsFolder: string): Promise<void> {
  await migrate(db, { migrationsFolder });
}

/** Gracefully closes the underlying MySQL connection pool. */
export async function closeDbPool(pool: Pool): Promise<void> {
  await pool.end();
}
