import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema";

let cachedDb: NeonHttpDatabase<typeof schema> | null = null;

function sanitizeDatabaseUrl(raw: string | undefined): string {
  if (!raw) return "";
  return raw.trim().replace(/^["']|["']$/g, "");
}

/**
 * Mengembalikan instance Drizzle ORM yang terhubung ke Neon PostgreSQL.
 * Membersihkan tanda kutip jika env disalin bersama kutip dari .env, dan dibuat lazy agar build aman.
 */
export function getDb(): NeonHttpDatabase<typeof schema> {
  if (cachedDb) return cachedDb;

  const databaseUrl = sanitizeDatabaseUrl(process.env.DATABASE_URL);
  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL belum dikonfigurasi. Tambahkan connection string Neon PostgreSQL pada environment variables."
    );
  }

  const sql = neon(databaseUrl);
  cachedDb = drizzle(sql, { schema });
  return cachedDb;
}
