import { desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { expenses, tourParticipants, tours, users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { ONLINE_WINDOW_MS } from "@/lib/tourAccess";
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
        avatar_url: users.avatar_url,
        last_seen_at: users.last_seen_at,
        last_map_at: users.last_map_at,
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
    const tourCountMap = new Map<
      number,
      { count: number; pending: number; sos: number }
    >();
    const activeTourUserIds = new Set<number>();

    if (tourIds.length > 0) {
      const pRows = await db
        .select({
          tour_id: tourParticipants.tour_id,
          user_id: tourParticipants.user_id,
          approval_status: tourParticipants.approval_status,
          is_sos: tourParticipants.is_sos,
        })
        .from(tourParticipants)
        .where(inArray(tourParticipants.tour_id, tourIds));

      const activeTourSet = new Set(
        tourRows
          .filter((t) => t.status === "ongoing" || t.status === "upcoming")
          .map((t) => t.id)
      );

      for (const row of pRows) {
        const prev = tourCountMap.get(row.tour_id) ?? {
          count: 0,
          pending: 0,
          sos: 0,
        };
        if (row.approval_status === "approved") {
          prev.count += 1;
          if (row.is_sos) prev.sos += 1;
          if (activeTourSet.has(row.tour_id)) {
            activeTourUserIds.add(row.user_id);
          }
        } else if (row.approval_status === "pending") {
          prev.pending += 1;
        }
        tourCountMap.set(row.tour_id, prev);
      }
    }

    const pendingRequests = await db
      .select({
        participant_id: tourParticipants.id,
        tour_id: tourParticipants.tour_id,
        user_id: tourParticipants.user_id,
        updated_at: tourParticipants.updated_at,
        tour_code: tours.tour_code,
        tour_title: tours.title,
        member_name: users.name,
        member_username: users.username,
        motor_type: users.motor_type,
        phone: users.phone,
      })
      .from(tourParticipants)
      .innerJoin(tours, eq(tourParticipants.tour_id, tours.id))
      .innerJoin(users, eq(tourParticipants.user_id, users.id))
      .where(eq(tourParticipants.approval_status, "pending"))
      .orderBy(desc(tourParticipants.id));

    const nowMs = Date.now();

    const enrichedMembers = memberList.map((m) => {
      const seenRecently =
        m.last_seen_at !== null &&
        nowMs - new Date(m.last_seen_at).getTime() <= ONLINE_WINDOW_MS;
      const mapRecently =
        m.last_map_at !== null &&
        nowMs - new Date(m.last_map_at).getTime() <= ONLINE_WINDOW_MS;
      const inActiveTour = activeTourUserIds.has(m.id);
      const isOnline = seenRecently || mapRecently;

      let onlineDetail: string | null = null;
      if (mapRecently) {
        onlineDetail = "Buka Map";
      } else if (seenRecently && inActiveTour) {
        onlineDetail = "Ikut Touring";
      } else if (seenRecently) {
        onlineDetail = "Buka App";
      }

      return {
        ...m,
        is_online: isOnline,
        online_detail: onlineDetail,
        in_active_tour: inActiveTour,
      };
    });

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
        pending_joins: pendingRequests.length,
      },
      members: enrichedMembers,
      tours: tourRows.map((t) => ({
        ...t,
        participant_count: tourCountMap.get(t.id)?.count ?? 0,
        pending_count: tourCountMap.get(t.id)?.pending ?? 0,
        sos_count: tourCountMap.get(t.id)?.sos ?? 0,
      })),
      pending_requests: pendingRequests,
    });
  } catch (error) {
    console.error("GET /api/admin/overview error:", error);
    return NextResponse.json(
      { error: "Gagal memuat data dashboard admin." },
      { status: 500 }
    );
  }
}
