import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { cleanPhone, cleanText } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getCurrentUser();
    return NextResponse.json({ user });
  } catch (error) {
    console.error("GET /api/auth/me error:", error);
    return NextResponse.json({ user: null });
  }
}

export async function PATCH(req: Request) {
  try {
    const current = await getCurrentUser();
    if (!current) {
      return NextResponse.json({ error: "Silakan login terlebih dahulu." }, { status: 401 });
    }

    const body = await req.json();
    const name = cleanText(body?.name, 80);
    const motorType = cleanText(body?.motor_type, 80);
    const phone = cleanPhone(body?.phone);

    if (!name || name.length < 2) {
      return NextResponse.json({ error: "Nama minimal 2 karakter." }, { status: 400 });
    }
    if (!motorType) {
      return NextResponse.json({ error: "Jenis motor wajib diisi." }, { status: 400 });
    }
    if (phone.length < 8) {
      return NextResponse.json({ error: "Nomor HP wajib diisi." }, { status: 400 });
    }

    const db = getDb();
    const [updated] = await db
      .update(users)
      .set({
        name,
        motor_type: motorType,
        phone,
      })
      .where(eq(users.id, current.id))
      .returning({
        id: users.id,
        name: users.name,
        email: users.email,
        motor_type: users.motor_type,
        phone: users.phone,
        created_at: users.created_at,
      });

    return NextResponse.json({ user: updated });
  } catch (error) {
    console.error("PATCH /api/auth/me error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui profil pengendara." },
      { status: 500 }
    );
  }
}
