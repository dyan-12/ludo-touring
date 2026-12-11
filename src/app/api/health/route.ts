import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";

export const dynamic = "force-dynamic";

function redactSecrets(message: string): string {
  return message.replace(/postgres(ql)?:\/\/\S+/gi, "[REDACTED_URL]");
}

export async function GET() {
  const dbConfigured = Boolean(process.env.DATABASE_URL?.trim());
  const authSecretConfigured = Boolean(
    process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET
  );
  const waOtpConfigured = Boolean(process.env.FONNTE_TOKEN?.trim());
  const emailOtpConfigured = Boolean(process.env.RESEND_API_KEY?.trim());

  let dbConnected = false;
  let dbError: string | null = null;

  if (dbConfigured) {
    try {
      const db = getDb();
      await db.execute(sql`SELECT 1`);
      dbConnected = true;
    } catch (error) {
      dbError = redactSecrets(
        error instanceof Error ? error.message : "Unknown database error"
      );
    }
  }

  return NextResponse.json({
    ok: true,
    service: "ludo-touring",
    db_configured: dbConfigured,
    db_connected: dbConnected,
    db_error: dbError,
    auth_secret_configured: authSecretConfigured,
    wa_otp_configured: waOtpConfigured,
    email_otp_configured: emailOtpConfigured,
    timestamp: new Date().toISOString(),
  });
}
