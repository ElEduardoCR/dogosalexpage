// Base PostgreSQL en memoria. Carga las migraciones reales de los dos repositorios y datos ficticios.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { createRequire } from "node:module";
const here = fileURLToPath(new URL(".", import.meta.url));
const req = createRequire(import.meta.url);
const { prepareValue } = req("../node_modules/pg/lib/utils.js");
const { types } = req("../node_modules/pg");
const pos = process.env.POS_MIGRATIONS || join(here, "../../dogos_el_alex/supabase/migrations");
const web = join(here, "../db/migrations");
async function createTestPool() {
  let server = await PGlite.create({ extensions: { pgcrypto } });
  await server.exec(
    "create role anon; create role authenticated; create publication supabase_realtime; set timezone='America/Chihuahua';",
  );
  const apply = async (file) => {
    try {
      await server.exec(readFileSync(file, "utf8"));
    } catch (e) {
      throw new Error("SQL failed " + file + " " + e.message + " " + (e.detail || "") + " " + (e.hint || ""));
    }
  };
  for (const f of readdirSync(pos)
    .filter((f) => /^0\d\d_.*\.sql$/.test(f))
    .sort()) {
    if (f.startsWith("008_")) await apply(join(here, "menu.sql"));
    await apply(join(pos, f));
  }
  for (const f of readdirSync(web)
    .filter((f) => /^\d+_.*\.sql$/.test(f))
    .sort())
    await apply(join(web, f));
  await apply(join(here, "open.sql"));
  // Serialize values and parse results just like pg, including pre-stringified JSONB.
  const { rows } = await server.query("select oid::int from pg_type where typname not like $1", ["pg_%"]);
  const serializers = Object.fromEntries(rows.map(({ oid }) => [oid, (x) => prepareValue(x)]));
  const parsers = Object.fromEntries(rows.map(({ oid }) => [oid, types.getTypeParser(oid)]));
  const run = async (text, params = []) => {
    const r = await server.query(text, params, { serializers, parsers });
    return { ...r, rowCount: r.rows.length || r.affectedRows || 0 };
  };
  let queue = Promise.resolve();
  const acquire = async () => {
    const prev = queue;
    let release;
    queue = new Promise((r) => (release = r));
    await prev;
    return { query: run, release };
  };
  const query = async (...args) => {
    const c = await acquire();
    try {
      return await run(...args);
    } finally {
      c.release();
    }
  };
  return { query, connect: acquire, end: () => server.close(), server };
}

for (const key of [
  "DATABASE_URL",
  "SMS_PROVIDER",
  "DESCOPE_PROJECT_ID",
  "NEXT_PUBLIC_RESTAURANT_LAT",
  "NEXT_PUBLIC_RESTAURANT_LNG",
  "WHATSAPP_ORDER_NOTIFICATIONS",
])
  delete process.env[key];
process.env.NODE_ENV = "production";
globalThis.__dogosPool = await createTestPool();
