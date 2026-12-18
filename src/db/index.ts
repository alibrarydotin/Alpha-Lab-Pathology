import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
  var _dbOfflineWarned: boolean | undefined;
}

function createOfflinePool(): Pool {
  if (!global._dbOfflineWarned) {
    global._dbOfflineWarned = true;
    console.warn('[AI Studio] SQL_HOST is not configured — database offline. Provision Cloud SQL to enable persistence.');
  }
  const fail = () =>
    Promise.reject(new Error('Database not configured (SQL_HOST is not set). Provision Cloud SQL to connect.'));
  return {
    query: fail,
    connect: fail,
    end: async () => {},
    on: () => {},
  } as unknown as Pool;
}

export const createPool = (): Pool => {
  if (!process.env['SQL_HOST']) {
    return createOfflinePool();
  }
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env['SQL_HOST']);
}

export const pool = createPool();
export const db = drizzle(pool, { schema });
