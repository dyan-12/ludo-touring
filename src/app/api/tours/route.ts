import { and, desc, eq, ilike, inArray, like, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { tourParticipants, tours, users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import {
  cleanText,
  isValidTourStatus,
  parseCoordinate,
  parsePositiveInt,
} from "@/lib/validators";

export const dynamic = "force-dynamic";

async function generateNextTourCode(): Promise<string> {
  const db = getDb();
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;
  const prefix = `LT-${ym}-`;

  const existing = await db
    .select({ tour_code: tours.tour_code })
    .from(tours)
    .where(like(tours.tour_code, `${prefix}%`));

  let maxSeq = 0;
  for (const row of existing) {
    const tail = row.tour_code.slice(prefix.length);
    const num = Number.parseInt(tail, 10);
    if (!Number.isNaN(num) && num > maxSeq) {
      maxSeq = num;
    }
  }

  return `${prefix}${String(maxSeq + 1).padStart(3, "0")}`;
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const q = cleanText(searchParams.get("q") ?? "", 100);
    const statusParam = searchParams.get("status") ?? "all";
    const page = Math.max(1, Number.parseInt(searchParams.get("page") ?? "1", 10) || 1);
    const limit = Math.min(24, Math.max(1, Number.parseInt(searchParams.get("limit") ?? "8", 10) || 8));
    const offset = (page - 1) * limit;

    const currentUser = await getCurrentUser();
    const db = getDb();

    const conditions = [];
    if (statusParam !== "all" && isValidTourStatus(statusParam)) {
      conditions.push(eq(tours.status, statusParam));
    }
    if (q) {
      const pattern = `%${q}%`;
      conditions.push(
        or(
          ilike(tours.title, pattern),
          ilike(tours.meeting_point, pattern),
          ilike(tours.destination, pattern),
          ilike(tours.tour_code, pattern)
        )
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [countRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(tours)
      .where(whereClause);

    const total = countRow?.count ?? 0;

    const tourRows = await db
      .select({
        id: tours.id,
        tour_code: tours.tour_code,
        title: tours.title,
        date: tours.date,
        meeting_point: tours.meeting_point,
        destination: tours.destination,
        dest_lat: tours.dest_lat,
        dest_lng: tours.dest_lng,
        meeting_lat: tours.meeting_lat,
        meeting_lng: tours.meeting_lng,
        return_mode: tours.return_mode,
        distance_km: tours.distance_km,
        status: tours.status,
        created_by: tours.created_by,
        created_at: tours.created_at,
        creator_name: users.name,
      })
      .from(tours)
      .innerJoin(users, eq(tours.created_by, users.id))
      .where(whereClause)
      .orderBy(desc(tours.date), desc(tours.id))
      .limit(limit)
      .offset(offset);

    const tourIds = tourRows.map((t) => t.id);

    const participantStats = new Map<
      number,
      {
        count: number;
        pendingCount: number;
        sosCount: number;
        isJoined: boolean;
        myRole: string | null;
        myApprovalStatus: string | null;
      }
    >();

    if (tourIds.length > 0) {
      const pRows = await db
        .select({
          tour_id: tourParticipants.tour_id,
          user_id: tourParticipants.user_id,
          role: tourParticipants.role,
          approval_status: tourParticipants.approval_status,
          is_sos: tourParticipants.is_sos,
        })
        .from(tourParticipants)
        .where(inArray(tourParticipants.tour_id, tourIds));

      for (const p of pRows) {
        const prev = participantStats.get(p.tour_id) ?? {
          count: 0,
          pendingCount: 0,
          sosCount: 0,
          isJoined: false,
          myRole: null,
          myApprovalStatus: null,
        };
        if (p.approval_status === "approved") {
          prev.count += 1;
          if (p.is_sos) prev.sosCount += 1;
        } else if (p.approval_status === "pending") {
          prev.pendingCount += 1;
        }
        if (currentUser && p.user_id === currentUser.id) {
          prev.myApprovalStatus = p.approval_status;
          if (p.approval_status === "approved") {
            prev.isJoined = true;
            prev.myRole = p.role;
          }
        }
        participantStats.set(p.tour_id, prev);
      }
    }

    const [totalAllRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(tours);
    const [activeAllRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(tours)
      .where(or(eq(tours.status, "upcoming"), eq(tours.status, "ongoing")));

    let joinedCount = 0;
    if (currentUser) {
      const [joinedRow] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(tourParticipants)
        .where(
          and(
            eq(tourParticipants.user_id, currentUser.id),
            eq(tourParticipants.approval_status, "approved")
          )
        );
      joinedCount = joinedRow?.count ?? 0;
    }

    const items = tourRows.map((t) => {
      const stats = participantStats.get(t.id) ?? {
        count: 0,
        pendingCount: 0,
        sosCount: 0,
        isJoined: false,
        myRole: null,
        myApprovalStatus: null,
      };
      return {
        ...t,
        participant_count: stats.count,
        pending_count: stats.pendingCount,
        sos_count: stats.sosCount,
        is_joined: stats.isJoined,
        my_role: stats.myRole,
        my_approval_status: stats.myApprovalStatus,
      };
    });

    return NextResponse.json({
      tours: items,
      pagination: {
        page,
        limit,
        total,
        total_pages: Math.max(1, Math.ceil(total / limit)),
      },
      metrics: {
        total_tours: totalAllRow?.count ?? 0,
        active_tours: activeAllRow?.count ?? 0,
        joined_tours: joinedCount,
      },
    });
  } catch (error) {
    console.error("GET /api/tours error:", error);
    const pgCode =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: unknown }).code)
        : undefined;
    const message =
      error instanceof Error && error.message.includes("DATABASE_URL")
        ? "DATABASE_URL belum diatur di Environment Variables server."
        : "Gagal memuat daftar jadwal touring.";
    return NextResponse.json({ error: message, code: pgCode }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json(
        { error: "Silakan login terlebih dahulu untuk membuat jadwal touring." },
        { status: 401 }
      );
    }

    const body = await req.json();
    const title = cleanText(body?.title, 120);
    const meetingPoint = cleanText(body?.meeting_point, 160);
    const destination = cleanText(body?.destination, 160);
    const destLat =
      body?.dest_lat !== undefined && body?.dest_lat !== null && body?.dest_lat !== ""
        ? parseCoordinate(body.dest_lat, -90, 90)
        : null;
    const destLng =
      body?.dest_lng !== undefined && body?.dest_lng !== null && body?.dest_lng !== ""
        ? parseCoordinate(body.dest_lng, -180, 180)
        : null;
    const meetingLat =
      body?.meeting_lat !== undefined &&
      body?.meeting_lat !== null &&
      body?.meeting_lat !== ""
        ? parseCoordinate(body.meeting_lat, -90, 90)
        : null;
    const meetingLng =
      body?.meeting_lng !== undefined &&
      body?.meeting_lng !== null &&
      body?.meeting_lng !== ""
        ? parseCoordinate(body.meeting_lng, -180, 180)
        : null;
    const distanceKm = parsePositiveInt(body?.distance_km);
    const dateRaw = typeof body?.date === "string" ? body.date : "";
    const parsedDate = new Date(dateRaw);
    const status = isValidTourStatus(body?.status) ? body.status : "upcoming";

    if (!title || title.length < 3) {
      return NextResponse.json(
        { error: "Judul touring minimal 3 karakter." },
        { status: 400 }
      );
    }
    if (Number.isNaN(parsedDate.getTime())) {
      return NextResponse.json(
        { error: "Tanggal & jam keberangkatan tidak valid." },
        { status: 400 }
      );
    }
    if (!meetingPoint) {
      return NextResponse.json(
        { error: "Titik kumpul wajib diisi." },
        { status: 400 }
      );
    }
    if (!destination) {
      return NextResponse.json(
        { error: "Tujuan akhir wajib diisi." },
        { status: 400 }
      );
    }
    if (!distanceKm || distanceKm > 10000) {
      return NextResponse.json(
        { error: "Jarak tempuh (km) harus berupa angka bulat positif." },
        { status: 400 }
      );
    }

    const db = getDb();

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const tourCode = await generateNextTourCode();
      try {
        const [created] = await db
          .insert(tours)
          .values({
            tour_code: tourCode,
            title,
            date: parsedDate,
            meeting_point: meetingPoint,
            destination,
            dest_lat: destLat,
            dest_lng: destLng,
            meeting_lat: meetingLat,
            meeting_lng: meetingLng,
            distance_km: distanceKm,
            status,
            created_by: currentUser.id,
          })
          .returning();

        await db.insert(tourParticipants).values({
          tour_id: created.id,
          user_id: currentUser.id,
          role: "Road Captain",
          approval_status: "approved",
          is_sos: false,
        });

        return NextResponse.json({ tour: created }, { status: 201 });
      } catch (err: unknown) {
        const pgCode =
          typeof err === "object" && err !== null && "code" in err
            ? String((err as { code?: unknown }).code)
            : "";
        if (pgCode === "23505" && attempt < 2) {
          continue;
        }
        throw err;
      }
    }

    return NextResponse.json(
      { error: "Gagal membuat kode touring unik. Silakan coba lagi." },
      { status: 500 }
    );
  } catch (error) {
    console.error("POST /api/tours error:", error);
    return NextResponse.json(
      { error: "Gagal menyimpan jadwal touring baru." },
      { status: 500 }
    );
  }
}
