import "dotenv/config";
import { neon } from "@neondatabase/serverless";

async function migrate() {
  const url = (process.env.DATABASE_URL ?? "").trim().replace(/^["']|["']$/g, "");
  if (!url) {
    throw new Error("DATABASE_URL tidak ditemukan.");
  }

  const sql = neon(url);
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at timestamp with time zone`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_map_at timestamp with time zone`;

  console.log("Migrasi v3 (last_seen_at & last_map_at) berhasil diterapkan ke Neon.");
}

migrate().catch((err) => {
  console.error("Migrasi v3 gagal:", err);
  process.exit(1);
});
