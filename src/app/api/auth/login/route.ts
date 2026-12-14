import { and, eq, inArray, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { tourParticipants, tours, users } from "@/db/schema";
import { setSessionCookie, signSessionToken, verifyPassword } from "@/lib/auth";
import { cleanText, getPhoneVariants } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const rawIdentifier = cleanText(body?.identifier ?? body?.email, 180);
    const password = typeof body?.password === "string" ? body.password : "";

    if (!rawIdentifier || !password) {
      return NextResponse.json(
        { error: "Username / Email / No. WA dan password wajib diisi." },
        { status: 400 }
      );
    }

    const normalizedLower = rawIdentifier.toLowerCase();
    const phoneVariants = getPhoneVariants(rawIdentifier);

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
        { error: "Akun atau password tidak sesuai." },
        { status: 401 }
      );
    }

    const isMatch = await verifyPassword(password, user.password_hash);
    if (!isMatch) {
      return NextResponse.json(
        { error: "Akun atau password tidak sesuai." },
        { status: 401 }
      );
    }

    const token = await signSessionToken({
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });
    setSessionCookie(token);

    const now = new Date();
    await db
      .update(users)
      .set({ last_seen_at: now })
      .where(eq(users.id, user.id));

    const activeTours = await db
      .select({ id: tours.id })
      .from(tours)
      .where(or(eq(tours.status, "ongoing"), eq(tours.status, "upcoming")));
    if (activeTours.length > 0) {
      await db
        .update(tourParticipants)
        .set({ updated_at: now })
        .where(
          and(
            eq(tourParticipants.user_id, user.id),
            inArray(
              tourParticipants.tour_id,
              activeTours.map((t) => t.id)
            )
          )
        );
    }

    return NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        email: user.email,
        motor_type: user.motor_type,
        plate_number: user.plate_number,
        phone: user.phone,
        role: user.role,
        default_tandem_mode: user.default_tandem_mode,
        default_tandem_user_id: user.default_tandem_user_id,
        default_tandem_name: user.default_tandem_name,
        tracking_token: user.tracking_token,
        avatar_url: user.avatar_url,
        created_at: user.created_at,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat masuk ke akun." },
      { status: 500 }
    );
  }
}
