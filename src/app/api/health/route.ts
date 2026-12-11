import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "ludo-touring",
    db_configured: Boolean(process.env.DATABASE_URL),
    auth_secret_configured: Boolean(
      process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET
    ),
    timestamp: new Date().toISOString(),
  });
}
