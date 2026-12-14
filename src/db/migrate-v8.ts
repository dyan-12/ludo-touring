import "dotenv/config";
import { neon } from "@neondatabase/serverless";

async function migrateV8() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL tidak ditemukan di environment.");
  }

  const sql = neon(url);

  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS plate_number text`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS default_tandem_mode text NOT NULL DEFAULT 'solo'`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS default_tandem_user_id integer`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS default_tandem_name text`;

  await sql`ALTER TABLE tour_participants ADD COLUMN IF NOT EXISTS tandem_mode text NOT NULL DEFAULT 'solo'`;
  await sql`ALTER TABLE tour_participants ADD COLUMN IF NOT EXISTS tandem_user_id integer`;
  await sql`ALTER TABLE tour_participants ADD COLUMN IF NOT EXISTS tandem_name text`;
  await sql`ALTER TABLE tour_participants ADD COLUMN IF NOT EXISTS tandem_motor text`;

  console.log("Migration v8 selesai: kolom boncengan/pasangan siap.");
}

migrateV8().catch((err) => {
  console.error("Migration v8 gagal:", err);
  process.exit(1);
});
