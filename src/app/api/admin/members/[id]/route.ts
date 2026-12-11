import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser, hashPassword } from "@/lib/auth";
import { parsePositiveInt } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Silakan login terlebih dahulu." }, { status: 401 });
    }
    if (currentUser.role !== "admin") {
      return NextResponse.json({ error: "Khusus akun Admin." }, { status: 403 });
    }

    const targetId = parsePositiveInt(params.id);
    if (!targetId) {
      return NextResponse.json({ error: "ID member tidak valid." }, { status: 400 });
    }

    const body = await req.json();
    const updateData: { role?: string; password_hash?: string } = {};

    if (body?.role === "admin" || body?.role === "member") {
      if (targetId === currentUser.id && body.role !== "admin") {
        return NextResponse.json(
          { error: "Anda tidak dapat menurunkan peran admin Anda sendiri." },
          { status: 400 }
        );
      }
      updateData.role = body.role;
    }

    if (typeof body?.new_password === "string" && body.new_password.length > 0) {
      if (body.new_password.length < 6) {
        return NextResponse.json(
          { error: "Password baru minimal 6 karakter." },
          { status: 400 }
        );
      }
      updateData.password_hash = await hashPassword(body.new_password);
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json(
        { error: "Tidak ada perubahan yang dikirim." },
        { status: 400 }
      );
    }

    const db = getDb();
    const [updated] = await db
      .update(users)
      .set(updateData)
      .where(eq(users.id, targetId))
      .returning({
        id: users.id,
        name: users.name,
        username: users.username,
        email: users.email,
        motor_type: users.motor_type,
        phone: users.phone,
        role: users.role,
        created_at: users.created_at,
      });

    if (!updated) {
      return NextResponse.json({ error: "Member tidak ditemukan." }, { status: 404 });
    }

    return NextResponse.json({ member: updated });
  } catch (error) {
    console.error("PATCH /api/admin/members/[id] error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui data member." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Silakan login terlebih dahulu." }, { status: 401 });
    }
    if (currentUser.role !== "admin") {
      return NextResponse.json({ error: "Khusus akun Admin." }, { status: 403 });
    }

    const targetId = parsePositiveInt(params.id);
    if (!targetId) {
      return NextResponse.json({ error: "ID member tidak valid." }, { status: 400 });
    }
    if (targetId === currentUser.id) {
      return NextResponse.json(
        { error: "Anda tidak dapat menghapus akun Anda sendiri." },
        { status: 400 }
      );
    }

    const db = getDb();
    await db.delete(users).where(eq(users.id, targetId));
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/admin/members/[id] error:", error);
    return NextResponse.json(
      { error: "Gagal menghapus member." },
      { status: 500 }
    );
  }
}
