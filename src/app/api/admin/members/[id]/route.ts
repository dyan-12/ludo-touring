import { and, eq, ne, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser, hashPassword } from "@/lib/auth";
import {
  cleanPhone,
  cleanText,
  cleanUsername,
  isValidEmail,
  isValidUsername,
  parsePositiveInt,
} from "@/lib/validators";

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
    const updateData: {
      name?: string;
      username?: string;
      email?: string;
      phone?: string;
      motor_type?: string;
      role?: string;
      password_hash?: string;
    } = {};

    if (typeof body?.name === "string") {
      const name = cleanText(body.name, 80);
      if (name.length < 2) {
        return NextResponse.json({ error: "Nama minimal 2 karakter." }, { status: 400 });
      }
      updateData.name = name;
    }

    if (typeof body?.username === "string") {
      const username = cleanUsername(body.username);
      if (!isValidUsername(username)) {
        return NextResponse.json(
          { error: "Username wajib 3-30 karakter (huruf kecil, angka, titik, underscore)." },
          { status: 400 }
        );
      }
      updateData.username = username;
    }

    if (typeof body?.email === "string") {
      const email = cleanText(body.email, 180).toLowerCase();
      if (!isValidEmail(email)) {
        return NextResponse.json({ error: "Format email tidak valid." }, { status: 400 });
      }
      updateData.email = email;
    }

    if (typeof body?.phone === "string") {
      const phone = cleanPhone(body.phone);
      if (phone.length < 8) {
        return NextResponse.json({ error: "Nomor HP/WA tidak valid." }, { status: 400 });
      }
      updateData.phone = phone;
    }

    if (typeof body?.motor_type === "string") {
      const motorType = cleanText(body.motor_type, 80);
      if (!motorType) {
        return NextResponse.json({ error: "Jenis motor wajib diisi." }, { status: 400 });
      }
      updateData.motor_type = motorType;
    }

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

    // Cek duplikasi username / email jika diubah
    const conflictChecks = [];
    if (updateData.username) {
      conflictChecks.push(eq(users.username, updateData.username));
    }
    if (updateData.email) {
      conflictChecks.push(eq(users.email, updateData.email));
    }
    if (conflictChecks.length > 0) {
      const conflicts = await db
        .select({ id: users.id, username: users.username, email: users.email })
        .from(users)
        .where(and(ne(users.id, targetId), or(...conflictChecks)))
        .limit(1);

      if (conflicts.length > 0) {
        return NextResponse.json(
          {
            error:
              conflicts[0].username === updateData.username
                ? "Username sudah dipakai member lain."
                : "Email sudah dipakai member lain.",
          },
          { status: 409 }
        );
      }
    }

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
