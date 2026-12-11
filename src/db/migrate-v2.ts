import "dotenv/config";
import { neon } from "@neondatabase/serverless";

async function migrate() {
  const url = (process.env.DATABASE_URL ?? "").trim().replace(/^["']|["']$/g, "");
  if (!url) {
    throw new Error("DATABASE_URL tidak ditemukan.");
  }

  const sql = neon(url);

  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS username text`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'member'`;
  await sql`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'users_username_unique'
      ) THEN
        ALTER TABLE users ADD CONSTRAINT users_username_unique UNIQUE (username);
      END IF;
    END $$;
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS password_reset_otps (
      id serial PRIMARY KEY,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      channel text NOT NULL,
      otp_hash text NOT NULL,
      expires_at timestamp with time zone NOT NULL,
      used_at timestamp with time zone,
      created_at timestamp with time zone NOT NULL DEFAULT now()
    )
  `;

  console.log("Migrasi non-destruktif v2 berhasil diterapkan ke Neon.");
}

migrate().catch((err) => {
  console.error("Migrasi v2 gagal:", err);
  process.exit(1);
});
