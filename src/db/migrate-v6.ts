import "dotenv/config";
import { neon } from "@neondatabase/serverless";

async function migrateV6() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL tidak ditemukan di environment.");
  }

  const sql = neon(url);

  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS lat double precision`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS lng double precision`;

  await sql`
    CREATE TABLE IF NOT EXISTS personal_expenses (
      id serial PRIMARY KEY,
      tour_id integer NOT NULL REFERENCES tours(id) ON DELETE CASCADE,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title text NOT NULL,
      amount integer NOT NULL,
      created_by integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `;

  console.log("Migration v6 selesai: users.lat/lng & personal_expenses siap.");
}

migrateV6().catch((err) => {
  console.error("Migration v6 gagal:", err);
  process.exit(1);
});
