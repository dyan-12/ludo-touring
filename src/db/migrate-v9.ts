import "dotenv/config";
import { neon } from "@neondatabase/serverless";

async function migrateV9() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL tidak ditemukan di environment.");
  }

  const sql = neon(url);

  await sql`ALTER TABLE tours ADD COLUMN IF NOT EXISTS meeting_lat double precision`;
  await sql`ALTER TABLE tours ADD COLUMN IF NOT EXISTS meeting_lng double precision`;
  await sql`ALTER TABLE tours ADD COLUMN IF NOT EXISTS return_mode boolean NOT NULL DEFAULT false`;

  console.log("Migration v9 selesai: kolom titik kumpul & mode pulang siap.");
}

migrateV9().catch((err) => {
  console.error("Migration v9 gagal:", err);
  process.exit(1);
});
