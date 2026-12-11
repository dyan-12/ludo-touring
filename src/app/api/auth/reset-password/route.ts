import { and, desc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { passwordResetOtps, users } from "@/db/schema";
import { hashPassword, verifyPassword } from "@/lib/auth";
import { cleanText, getPhoneVariants } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const identifier = cleanText(body?.identifier, 180);
    const otp = cleanText(body?.otp, 10).replace(/\s+/g, "");
    const newPassword =
      typeof body?.new_password === "string" ? body.new_password : "";

    if (!identifier || !otp) {
      return NextResponse.json(
        { error: "Identitas akun dan kode OTP 6 digit wajib diisi." },
        { status: 400 }
      );
    }
    if (newPassword.length < 6) {
      return NextResponse.json(
        { error: "Password baru minimal 6 karakter." },
        { status: 400 }
      );
    }

    const normalizedLower = identifier.toLowerCase();
    const phoneVariants = getPhoneVariants(identifier);
    const conditions = [
      eq(users.email, normalizedLower),
      eq(users.username, normalizedLower),
    ];
    if (phoneVariants.length > 0) {
      conditions.push(inArray(users.phone, phoneVariants));
    }

    const db = getDb();
    const [user] = await db
      .select()
      .from(users)
      .where(or(...conditions))
      .limit(1);

    if (!user) {
      return NextResponse.json(
        { error: "Akun tidak ditemukan." },
        { status: 404 }
      );
    }

    const [latestOtp] = await db
      .select()
      .from(passwordResetOtps)
      .where(
        and(
          eq(passwordResetOtps.user_id, user.id),
          isNull(passwordResetOtps.used_at),
          gt(passwordResetOtps.expires_at, new Date())
        )
      )
      .orderBy(desc(passwordResetOtps.created_at), desc(passwordResetOtps.id))
      .limit(1);

    if (!latestOtp) {
      return NextResponse.json(
        { error: "Kode OTP tidak ditemukan atau sudah kedaluwarsa. Minta kode baru." },
        { status: 400 }
      );
    }

    const validOtp = await verifyPassword(otp, latestOtp.otp_hash);
    if (!validOtp) {
      return NextResponse.json(
        { error: "Kode OTP yang Anda masukkan salah." },
        { status: 400 }
      );
    }

    const passwordHash = await hashPassword(newPassword);
    await db
      .update(users)
      .set({ password_hash: passwordHash })
      .where(eq(users.id, user.id));

    await db
      .update(passwordResetOtps)
      .set({ used_at: new Date() })
      .where(eq(passwordResetOtps.id, latestOtp.id));

    return NextResponse.json({
      ok: true,
      message: "Password berhasil diperbarui! Silakan login dengan password baru.",
    });
  } catch (error) {
    console.error("POST /api/auth/reset-password error:", error);
    return NextResponse.json(
      { error: "Gagal mengatur ulang password." },
      { status: 500 }
    );
  }
}
