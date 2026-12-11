import "dotenv/config";
import crypto from "crypto";
import { neon } from "@neondatabase/serverless";

async function migrate() {
  const url = (process.env.DATABASE_URL ?? "").trim().replace(/^["']|["']$/g, "");
  if (!url) {
    throw new Error("DATABASE_URL tidak ditemukan.");
  }

  const sql = neon(url);

  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS tracking_token text`;
  await sql`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'users_tracking_token_unique'
      ) THEN
        ALTER TABLE users ADD CONSTRAINT users_tracking_token_unique UNIQUE (tracking_token);
      END IF;
    END $$;
  `;

  const rows = (await sql`SELECT id FROM users WHERE tracking_token IS NULL`) as Array<{
    id: number;
  }>;
  for (const row of rows) {
    const token = crypto.randomBytes(12).toString("hex");
    await sql`UPDATE users SET tracking_token = ${token} WHERE id = ${row.id}`;
  }

  console.log(`Migrasi v4 (tracking_token) selesai. Diperbarui ${rows.length} akun.`);
}

migrate().catch((err) => {
  console.error("Migrasi v4 gagal:", err);
  process.exit(1);
});
