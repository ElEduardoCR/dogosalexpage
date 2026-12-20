import "server-only";
import { Pool, type PoolClient } from "pg";

/**
 * Pool de Postgres hacia la MISMA base del sistema Dogos El Alex (Supabase).
 * Usa DATABASE_URL (pooler en modo transacción, puerto 6543, ideal para
 * serverless en Vercel). Nunca se expone al navegador.
 */
declare global {
  var __dogosPool: Pool | undefined;
}

function createPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("Falta DATABASE_URL en las variables de entorno.");
  }
  const pool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    ssl: connectionString.includes("supabase.co")
      ? { rejectUnauthorized: false }
      : undefined,
  });
  // Si el servidor cierra una conexión inactiva, no tumbar la función (sólo registrar)
  pool.on("error", (err) => console.error("pg pool error", err.message));
  return pool;
}

export function db(): Pool {
  if (!globalThis.__dogosPool) globalThis.__dogosPool = createPool();
  return globalThis.__dogosPool;
}

export async function withTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await db().connect();
  try {
    await client.query("begin");
    const out = await fn(client);
    await client.query("commit");
    return out;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
