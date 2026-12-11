import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { hashPassword, setSessionCookie, signSessionToken } from "@/lib/auth";
import { cleanPhone, cleanText, isValidEmail } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const name = cleanText(body?.name, 80);
    const email = cleanText(body?.email, 180).toLowerCase();
    const password = typeof body?.password === "string" ? body.password : "";
    const motorType = cleanText(body?.motor_type, 80);
    const phone = cleanPhone(body?.phone);

    if (!name || name.length < 2) {
      return NextResponse.json(
        { error: "Nama lengkap minimal 2 karakter." },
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
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existing.length > 0) {
      return NextResponse.json(
        { error: "Email sudah terdaftar. Silakan masuk dengan akun tersebut." },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(password);
    const [created] = await db
      .insert(users)
      .values({
        name,
        email,
        password_hash: passwordHash,
        motor_type: motorType,
        phone,
      })
      .returning({
        id: users.id,
        name: users.name,
        email: users.email,
        motor_type: users.motor_type,
        phone: users.phone,
        created_at: users.created_at,
      });

    const token = await signSessionToken({
      userId: created.id,
      email: created.email,
      name: created.name,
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
