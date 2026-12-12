import pg from "pg";
import { env } from "./env.js";

const { Pool } = pg;

export const pool = new Pool({ connectionString: env.databaseUrl, max: 10 });

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<pg.QueryResult<T>> {
  return pool.query<T>(text, params);
}

export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    client.release();
    return result;
  } catch (err) {
    // A failed rollback must not mask the original error, and a dead
    // connection must not go back into the pool.
    await client.query("rollback").catch(() => undefined);
    client.release(err as Error);
    throw err;
  }
}

export async function closePool(): Promise<void> {
  await pool.end();
}
