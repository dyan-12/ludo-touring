import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { tourParticipants, tours } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { parseCoordinate, parsePositiveInt } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json(
        { error: "Silakan login terlebih dahulu untuk bergabung ke rombongan." },
        { status: 401 }
      );
    }

    const tourId = parsePositiveInt(params.id);
    if (!tourId) {
      return NextResponse.json({ error: "ID touring tidak valid." }, { status: 400 });
    }

    let lat: number | null = null;
    let lng: number | null = null;
    try {
      const body = await req.json();
      lat = parseCoordinate(body?.lat, -90, 90);
      lng = parseCoordinate(body?.lng, -180, 180);
    } catch {
      // Body opsional
    }

    const db = getDb();
    const [tour] = await db
      .select({ id: tours.id, status: tours.status, created_by: tours.created_by })
      .from(tours)
      .where(eq(tours.id, tourId))
      .limit(1);

    if (!tour) {
      return NextResponse.json({ error: "Jadwal touring tidak ditemukan." }, { status: 404 });
    }

    const initialApproval =
      currentUser.role === "admin" || tour.created_by === currentUser.id
        ? "approved"
        : "pending";

    const [existing] = await db
      .select()
      .from(tourParticipants)
      .where(
        and(
          eq(tourParticipants.tour_id, tourId),
          eq(tourParticipants.user_id, currentUser.id)
        )
      )
      .limit(1);

    if (existing) {
      if (existing.approval_status === "rejected") {
        const [rejoined] = await db
          .update(tourParticipants)
          .set({ approval_status: initialApproval, updated_at: new Date() })
          .where(eq(tourParticipants.id, existing.id))
          .returning();
        return NextResponse.json({
          participant: rejoined,
          pending_approval: rejoined.approval_status === "pending",
        });
      }
      return NextResponse.json({
        participant: existing,
        already_joined: existing.approval_status === "approved",
        pending_approval: existing.approval_status === "pending",
      });
    }

    const [created] = await db
      .insert(tourParticipants)
      .values({
        tour_id: tourId,
        user_id: currentUser.id,
        role: "Member",
        approval_status: initialApproval,
        lat,
        lng,
        is_sos: false,
      })
      .returning();

    return NextResponse.json(
      {
        participant: created,
        pending_approval: created.approval_status === "pending",
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/tours/[id]/join error:", error);
    return NextResponse.json(
      { error: "Gagal bergabung ke rombongan touring." },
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

    const tourId = parsePositiveInt(params.id);
    if (!tourId) {
      return NextResponse.json({ error: "ID touring tidak valid." }, { status: 400 });
    }

    const db = getDb();
    const [tour] = await db
      .select({ created_by: tours.created_by })
      .from(tours)
      .where(eq(tours.id, tourId))
      .limit(1);

    if (!tour) {
      return NextResponse.json({ error: "Jadwal touring tidak ditemukan." }, { status: 404 });
    }

    if (tour.created_by === currentUser.id) {
      return NextResponse.json(
        { error: "Pembuat acara tidak dapat keluar dari rombongan sendiri." },
        { status: 400 }
      );
    }

    await db
      .delete(tourParticipants)
      .where(
        and(
          eq(tourParticipants.tour_id, tourId),
          eq(tourParticipants.user_id, currentUser.id)
        )
      );

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/tours/[id]/join error:", error);
    return NextResponse.json(
      { error: "Gagal keluar dari rombongan." },
      { status: 500 }
    );
  }
}
