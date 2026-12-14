import { eq, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { generateTrackingToken, hashPassword, setSessionCookie, signSessionToken } from "@/lib/auth";
import {
  cleanPhone,
  cleanText,
  cleanUsername,
  isValidEmail,
  isValidUsername,
  parsePositiveInt,
} from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const name = cleanText(body?.name, 80);
    const username = cleanUsername(body?.username);
    const email = cleanText(body?.email, 180).toLowerCase();
    const password = typeof body?.password === "string" ? body.password : "";
    const motorType = cleanText(body?.motor_type, 80);
    const plateNumber = cleanText(body?.plate_number, 32).toUpperCase() || null;
    const phone = cleanPhone(body?.phone);
    const rawTandemMode = String(body?.default_tandem_mode ?? "solo");
    const defaultTandemMode =
      rawTandemMode === "member" || rawTandemMode === "custom"
        ? rawTandemMode
        : "solo";
    const defaultTandemUserId =
      defaultTandemMode === "member"
        ? parsePositiveInt(body?.default_tandem_user_id)
        : null;
    const defaultTandemName =
      defaultTandemMode === "custom"
        ? cleanText(body?.default_tandem_name, 80) || null
        : null;

    if (!name || name.length < 2) {
      return NextResponse.json(
        { error: "Nama lengkap minimal 2 karakter." },
        { status: 400 }
      );
    }
    if (!isValidUsername(username)) {
      return NextResponse.json(
        {
          error:
            "Username wajib 3-30 karakter (huruf kecil, angka, titik, atau underscore).",
        },
        { status: 400 }
      );
    }
    if (!isValidEmail(email)) {
      return NextResponse.json(
        { error: "Format email tidak valid." },
        { status: 400 }
      );
    }
    if (password.length < 6) {
      return NextResponse.json(
        { error: "Password minimal 6 karakter." },
        { status: 400 }
      );
    }
    if (!motorType) {
      return NextResponse.json(
        { error: "Jenis motor wajib diisi (contoh: Yamaha NMAX 155)." },
        { status: 400 }
      );
    }
    if (phone.length < 8) {
      return NextResponse.json(
        { error: "Nomor HP/WhatsApp wajib diisi dengan benar." },
        { status: 400 }
      );
    }

    const db = getDb();
    const existing = await db
      .select({ id: users.id, email: users.email, username: users.username })
      .from(users)
      .where(or(eq(users.email, email), eq(users.username, username)))
      .limit(1);

    if (existing.length > 0) {
      const conflictMsg =
        existing[0].username === username
          ? "Username sudah dipakai rider lain. Pilih username lain."
          : "Email sudah terdaftar. Silakan masuk dengan akun tersebut.";
      return NextResponse.json({ error: conflictMsg }, { status: 409 });
    }

    const passwordHash = await hashPassword(password);
    const [created] = await db
      .insert(users)
      .values({
        name,
        username,
        email,
        password_hash: passwordHash,
        motor_type: motorType,
        plate_number: plateNumber,
        phone,
        role: "member",
        default_tandem_mode:
          defaultTandemMode === "member" && !defaultTandemUserId
            ? "solo"
            : defaultTandemMode === "custom" && !defaultTandemName
            ? "solo"
            : defaultTandemMode,
        default_tandem_user_id: defaultTandemUserId,
        default_tandem_name: defaultTandemName,
        tracking_token: generateTrackingToken(),
      })
      .returning({
        id: users.id,
        name: users.name,
        username: users.username,
        email: users.email,
        motor_type: users.motor_type,
        plate_number: users.plate_number,
        phone: users.phone,
        role: users.role,
        default_tandem_mode: users.default_tandem_mode,
        default_tandem_user_id: users.default_tandem_user_id,
        default_tandem_name: users.default_tandem_name,
        tracking_token: users.tracking_token,
        created_at: users.created_at,
      });

    const token = await signSessionToken({
      userId: created.id,
      email: created.email,
      name: created.name,
      role: created.role,
    });
    setSessionCookie(token);

    return NextResponse.json({ user: created }, { status: 201 });
  } catch (error) {
    console.error("Register error:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat mendaftarkan akun." },
      { status: 500 }
    );
  }
}
