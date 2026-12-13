import "dotenv/config";
import { neon } from "@neondatabase/serverless";

async function migrateV7() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL tidak ditemukan di environment.");
  }

  const sql = neon(url);
  await sql`ALTER TABLE tours ADD COLUMN IF NOT EXISTS dest_lat double precision`;
  await sql`ALTER TABLE tours ADD COLUMN IF NOT EXISTS dest_lng double precision`;
  console.log("Migration v7 selesai: tours.dest_lat & tours.dest_lng siap.");
}

migrateV7().catch((err) => {
  console.error("Migration v7 gagal:", err);
  process.exit(1);
});
