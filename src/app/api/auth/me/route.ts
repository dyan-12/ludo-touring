import { and, eq, ne } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import {
  cleanPhone,
  cleanText,
  cleanUsername,
  isValidUsername,
} from "@/lib/validators";

export const dynamic = "force-dynamic";

function sanitizeAvatarUrl(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === "") return null;
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed) &&
    trimmed.length <= 260_000
  ) {
    return trimmed;
  }
  if (/^https:\/\/\S+$/i.test(trimmed) && trimmed.length <= 500) {
    return trimmed;
  }
  return undefined;
}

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
      return NextResponse.json(
        { error: "Silakan login terlebih dahulu." },
        { status: 401 }
      );
    }

    const body = await req.json();
    const avatarUrl = sanitizeAvatarUrl(body?.avatar_url);

    // Jika hanya update foto profil
    if (
      avatarUrl !== undefined &&
      body?.name === undefined &&
      body?.motor_type === undefined &&
      body?.phone === undefined
    ) {
      const db = getDb();
      const [updated] = await db
        .update(users)
        .set({ avatar_url: avatarUrl })
        .where(eq(users.id, current.id))
        .returning({
          id: users.id,
          name: users.name,
          username: users.username,
          email: users.email,
          motor_type: users.motor_type,
          phone: users.phone,
          role: users.role,
          tracking_token: users.tracking_token,
          avatar_url: users.avatar_url,
          created_at: users.created_at,
        });
      return NextResponse.json({ user: updated });
    }

    const name = cleanText(body?.name, 80);
    const motorType = cleanText(body?.motor_type, 80);
    const phone = cleanPhone(body?.phone);
    const usernameInput =
      typeof body?.username === "string" ? cleanUsername(body.username) : null;

    if (!name || name.length < 2) {
      return NextResponse.json(
        { error: "Nama minimal 2 karakter." },
        { status: 400 }
      );
    }
    if (!motorType) {
      return NextResponse.json(
        { error: "Jenis motor wajib diisi." },
        { status: 400 }
      );
    }
    if (phone.length < 8) {
      return NextResponse.json(
        { error: "Nomor HP/WA wajib diisi." },
        { status: 400 }
      );
    }

    const db = getDb();
    let nextUsername = current.username;

    if (usernameInput !== null && usernameInput !== "") {
      if (!isValidUsername(usernameInput)) {
        return NextResponse.json(
          {
            error:
              "Username wajib 3-30 karakter (huruf kecil, angka, titik, atau underscore).",
          },
          { status: 400 }
        );
      }

      const taken = await db
        .select({ id: users.id })
        .from(users)
        .where(
          and(eq(users.username, usernameInput), ne(users.id, current.id))
        )
        .limit(1);

      if (taken.length > 0) {
        return NextResponse.json(
          { error: "Username sudah dipakai rider lain." },
          { status: 409 }
        );
      }
      nextUsername = usernameInput;
    }

    const updatePayload: {
      name: string;
      username: string | null;
      motor_type: string;
      phone: string;
      avatar_url?: string | null;
    } = {
      name,
      username: nextUsername,
      motor_type: motorType,
      phone,
    };
    if (avatarUrl !== undefined) {
      updatePayload.avatar_url = avatarUrl;
    }

    const [updated] = await db
      .update(users)
      .set(updatePayload)
      .where(eq(users.id, current.id))
      .returning({
        id: users.id,
        name: users.name,
        username: users.username,
        email: users.email,
        motor_type: users.motor_type,
        phone: users.phone,
        role: users.role,
        tracking_token: users.tracking_token,
        avatar_url: users.avatar_url,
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
