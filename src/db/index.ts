import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema";

let cachedDb: NeonHttpDatabase<typeof schema> | null = null;

/**
 * Mengembalikan instance Drizzle ORM yang terhubung ke Neon PostgreSQL.
 * Dibuat lazy agar proses build Next.js di Vercel tidak gagal jika env belum dimuat saat static analysis.
 */
export function getDb(): NeonHttpDatabase<typeof schema> {
  if (cachedDb) return cachedDb;

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL belum dikonfigurasi. Tambahkan connection string Neon PostgreSQL pada environment variables."
    );
  }

  const sql = neon(databaseUrl);
  cachedDb = drizzle(sql, { schema });
  return cachedDb;
}
