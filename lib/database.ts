import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { postgresSettings } from "./storeConfig";

type CachedPool = { pool: Pool; key: string; checked?: Promise<void> };
const globalDatabase = globalThis as typeof globalThis & { ebookDatabase?: CachedPool };

function cachedPool() {
  const settings = postgresSettings();
  const key = `${settings.environment}:${settings.connectionString}`;
  if (!globalDatabase.ebookDatabase || globalDatabase.ebookDatabase.key !== key) {
    if (globalDatabase.ebookDatabase) void globalDatabase.ebookDatabase.pool.end();
    const pool = new Pool({
      connectionString: settings.connectionString,
      max: 5,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
      statement_timeout: 15000,
      application_name: `ebook-${settings.environment}`
    });
    pool.on("error", (error: Error & { code?: string }) => {
      console.error("教材数据库空闲连接异常", error.code || "CONNECTION_ERROR");
    });
    globalDatabase.ebookDatabase = { pool, key };
  }
  return globalDatabase.ebookDatabase;
}

export async function databasePool() {
  const cached = cachedPool();
  if (!cached.checked) {
    cached.checked = cached.pool.query<{ environment: string; database: string }>(
      "select environment, current_database() as database from ebook.platform_state where singleton = true"
    ).then(({ rows }) => {
      const settings = postgresSettings();
      if (rows.length !== 1 || rows[0].environment !== settings.environment || rows[0].database !== settings.expectedName) {
        throw new Error("数据库环境标记不匹配，已拒绝访问");
      }
    }).catch((error) => { cached.checked = undefined; throw error; });
  }
  await cached.checked;
  return cached.pool;
}

export async function query<Row extends QueryResultRow = QueryResultRow>(text: string, values: unknown[] = []) {
  return (await databasePool()).query<Row>(text, values);
}

export async function transaction<T>(operation: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await (await databasePool()).connect();
  try {
    await client.query("BEGIN");
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export async function closeDatabase() {
  const cached = globalDatabase.ebookDatabase;
  globalDatabase.ebookDatabase = undefined;
  if (cached) await cached.pool.end();
}
