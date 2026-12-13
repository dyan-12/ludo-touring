import "dotenv/config";
import { neon } from "@neondatabase/serverless";

async function migrate() {
  const url = (process.env.DATABASE_URL ?? "").trim().replace(/^["']|["']$/g, "");
  if (!url) {
    throw new Error("DATABASE_URL tidak ditemukan.");
  }

  const sql = neon(url);

  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url text`;
  await sql`ALTER TABLE tour_participants ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'approved'`;
  await sql`
    CREATE TABLE IF NOT EXISTS participation_payments (
      id serial PRIMARY KEY,
      tour_id integer NOT NULL REFERENCES tours(id) ON DELETE CASCADE,
      from_user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      amount integer NOT NULL,
      note text,
      created_at timestamp with time zone NOT NULL DEFAULT now()
    )
  `;

  console.log("Migrasi v5 (avatar_url, approval_status, participation_payments) selesai.");
}

migrate().catch((err) => {
  console.error("Migrasi v5 gagal:", err);
  process.exit(1);
});
