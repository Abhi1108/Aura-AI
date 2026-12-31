import { drizzle, type MySql2Database } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import mysql, { type Pool } from 'mysql2/promise';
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

/** Creates a pooled MySQL 8.0 connection bound to the Drizzle schema. */
export function createDbConnection(databaseUrl: string): DbConnection {
  const pool = mysql.createPool({
    uri: databaseUrl,
    connectionLimit: 15,
    waitForConnections: true,
    queueLimit: 0,
    enableKeepAlive: true,
    timezone: 'Z',
    ...(isLoopbackDatabaseUrl(databaseUrl) ? { allowPublicKeyRetrieval: true } : {}),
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
