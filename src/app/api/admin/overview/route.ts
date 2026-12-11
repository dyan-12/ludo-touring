import { desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { expenses, tourParticipants, tours, users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { cleanText } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Silakan login terlebih dahulu." }, { status: 401 });
    }
    if (currentUser.role !== "admin") {
      return NextResponse.json(
        { error: "Akses ditolak. Halaman ini khusus akun Admin." },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const q = cleanText(searchParams.get("q") ?? "", 100);
    const db = getDb();

    const memberCondition = q
      ? or(
          ilike(users.name, `%${q}%`),
          ilike(users.username, `%${q}%`),
          ilike(users.email, `%${q}%`),
          ilike(users.motor_type, `%${q}%`),
          ilike(users.phone, `%${q}%`)
        )
      : undefined;

    const memberList = await db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        email: users.email,
        motor_type: users.motor_type,
        phone: users.phone,
        role: users.role,
        created_at: users.created_at,
      })
      .from(users)
      .where(memberCondition)
      .orderBy(desc(users.id))
      .limit(100);

    const tourRows = await db
      .select({
        id: tours.id,
        tour_code: tours.tour_code,
        title: tours.title,
        date: tours.date,
        meeting_point: tours.meeting_point,
        destination: tours.destination,
        distance_km: tours.distance_km,
        status: tours.status,
        created_by: tours.created_by,
        creator_name: users.name,
      })
      .from(tours)
      .innerJoin(users, eq(tours.created_by, users.id))
      .orderBy(desc(tours.date), desc(tours.id))
      .limit(50);

    const tourIds = tourRows.map((t) => t.id);
    const tourCountMap = new Map<number, { count: number; sos: number }>();
    if (tourIds.length > 0) {
      const pRows = await db
        .select({
          tour_id: tourParticipants.tour_id,
          is_sos: tourParticipants.is_sos,
        })
        .from(tourParticipants)
        .where(inArray(tourParticipants.tour_id, tourIds));
      for (const row of pRows) {
        const prev = tourCountMap.get(row.tour_id) ?? { count: 0, sos: 0 };
        prev.count += 1;
        if (row.is_sos) prev.sos += 1;
        tourCountMap.set(row.tour_id, prev);
      }
    }

    const [totalMembersRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users);
    const [totalAdminsRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.role, "admin"));
    const [totalToursRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(tours);
    const [activeToursRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(tours)
      .where(or(eq(tours.status, "upcoming"), eq(tours.status, "ongoing")));
    const [sosRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(tourParticipants)
      .where(eq(tourParticipants.is_sos, true));
    const [expenseRow] = await db
      .select({ total: sql<number>`coalesce(sum(${expenses.amount}), 0)::int` })
      .from(expenses);

    return NextResponse.json({
      metrics: {
        total_members: totalMembersRow?.count ?? 0,
        total_admins: totalAdminsRow?.count ?? 0,
        total_tours: totalToursRow?.count ?? 0,
        active_tours: activeToursRow?.count ?? 0,
        active_sos: sosRow?.count ?? 0,
        total_expenses: expenseRow?.total ?? 0,
      },
      members: memberList,
      tours: tourRows.map((t) => ({
        ...t,
        participant_count: tourCountMap.get(t.id)?.count ?? 0,
        sos_count: tourCountMap.get(t.id)?.sos ?? 0,
      })),
    });
  } catch (error) {
    console.error("GET /api/admin/overview error:", error);
    return NextResponse.json(
      { error: "Gagal memuat data dashboard admin." },
      { status: 500 }
    );
  }
}
