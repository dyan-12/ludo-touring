import { eq, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { generateTrackingToken, getCurrentUser, hashPassword } from "@/lib/auth";
import {
  cleanPhone,
  cleanText,
  cleanUsername,
  isValidEmail,
  isValidUsername,
} from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Silakan login terlebih dahulu." }, { status: 401 });
    }
    if (currentUser.role !== "admin") {
      return NextResponse.json({ error: "Khusus akun Admin." }, { status: 403 });
    }

    const body = await req.json();
    const name = cleanText(body?.name, 80);
    const username = cleanUsername(body?.username);
    const email = cleanText(body?.email, 180).toLowerCase();
    const password = typeof body?.password === "string" ? body.password : "";
    const motorType = cleanText(body?.motor_type, 80);
    const phone = cleanPhone(body?.phone);
    const role = body?.role === "admin" ? "admin" : "member";

    if (!name || name.length < 2) {
      return NextResponse.json({ error: "Nama member minimal 2 karakter." }, { status: 400 });
    }
    if (!isValidUsername(username)) {
      return NextResponse.json(
        { error: "Username wajib 3-30 karakter (huruf kecil, angka, titik, underscore)." },
        { status: 400 }
      );
    }
    if (!isValidEmail(email)) {
      return NextResponse.json({ error: "Format email tidak valid." }, { status: 400 });
    }
    if (password.length < 6) {
      return NextResponse.json({ error: "Password minimal 6 karakter." }, { status: 400 });
    }
    if (!motorType) {
      return NextResponse.json({ error: "Jenis motor wajib diisi." }, { status: 400 });
    }
    if (phone.length < 8) {
      return NextResponse.json({ error: "Nomor HP/WA wajib diisi." }, { status: 400 });
    }

    const db = getDb();
    const existing = await db
      .select({ id: users.id, email: users.email, username: users.username })
      .from(users)
      .where(or(eq(users.email, email), eq(users.username, username)))
      .limit(1);

    if (existing.length > 0) {
      return NextResponse.json(
        {
          error:
            existing[0].username === username
              ? "Username sudah digunakan."
              : "Email sudah terdaftar.",
        },
        { status: 409 }
      );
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
        phone,
        role,
        tracking_token: generateTrackingToken(),
      })
      .returning({
        id: users.id,
        name: users.name,
        username: users.username,
        email: users.email,
        motor_type: users.motor_type,
        phone: users.phone,
        role: users.role,
        tracking_token: users.tracking_token,
        created_at: users.created_at,
      });

    return NextResponse.json({ member: created }, { status: 201 });
  } catch (error) {
    console.error("POST /api/admin/members error:", error);
    return NextResponse.json(
      { error: "Gagal mendaftarkan member baru." },
      { status: 500 }
    );
  }
}
