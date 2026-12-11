import { asc, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { expenses, tourParticipants, tours, users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { calculateSettlement } from "@/lib/settlements";
import { isValidTourStatus, parsePositiveInt } from "@/lib/validators";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const tourId = parsePositiveInt(params.id);
    if (!tourId) {
      return NextResponse.json({ error: "ID touring tidak valid." }, { status: 400 });
    }

    const db = getDb();
    const [tour] = await db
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
        created_at: tours.created_at,
        creator_name: users.name,
      })
      .from(tours)
      .innerJoin(users, eq(tours.created_by, users.id))
      .where(eq(tours.id, tourId))
      .limit(1);

    if (!tour) {
      return NextResponse.json({ error: "Jadwal touring tidak ditemukan." }, { status: 404 });
    }

    const participantRows = await db
      .select({
        id: tourParticipants.id,
        tour_id: tourParticipants.tour_id,
        user_id: tourParticipants.user_id,
        role: tourParticipants.role,
        lat: tourParticipants.lat,
        lng: tourParticipants.lng,
        is_sos: tourParticipants.is_sos,
        sos_message: tourParticipants.sos_message,
        updated_at: tourParticipants.updated_at,
        name: users.name,
        motor_type: users.motor_type,
        phone: users.phone,
      })
      .from(tourParticipants)
      .innerJoin(users, eq(tourParticipants.user_id, users.id))
      .where(eq(tourParticipants.tour_id, tourId))
      .orderBy(asc(tourParticipants.id));

    const expenseRows = await db
      .select({
        id: expenses.id,
        tour_id: expenses.tour_id,
        title: expenses.title,
        amount: expenses.amount,
        paid_by: expenses.paid_by,
        created_at: expenses.created_at,
        payer_name: users.name,
      })
      .from(expenses)
      .innerJoin(users, eq(expenses.paid_by, users.id))
      .where(eq(expenses.tour_id, tourId))
      .orderBy(desc(expenses.created_at), desc(expenses.id));

    const settlement = calculateSettlement(
      participantRows.map((p) => ({
        user_id: p.user_id,
        name: p.name,
        motor_type: p.motor_type,
      })),
      expenseRows
    );

    return NextResponse.json({
      tour,
      participants: participantRows,
      expenses: expenseRows,
      settlement,
    });
  } catch (error) {
    console.error("GET /api/tours/[id] error:", error);
    return NextResponse.json(
      { error: "Gagal memuat detail touring." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: Request,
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

    const body = await req.json();
    if (!isValidTourStatus(body?.status)) {
      return NextResponse.json({ error: "Status touring tidak valid." }, { status: 400 });
    }

    const db = getDb();
    const [existing] = await db
      .select({ id: tours.id, created_by: tours.created_by })
      .from(tours)
      .where(eq(tours.id, tourId))
      .limit(1);

    if (!existing) {
      return NextResponse.json({ error: "Jadwal touring tidak ditemukan." }, { status: 404 });
    }
    if (existing.created_by !== currentUser.id && currentUser.role !== "admin") {
      return NextResponse.json(
        { error: "Hanya Pembuat Acara atau Admin yang berhak mengubah status touring." },
        { status: 403 }
      );
    }

    const [updated] = await db
      .update(tours)
      .set({ status: body.status })
      .where(eq(tours.id, tourId))
      .returning();

    return NextResponse.json({ tour: updated });
  } catch (error) {
    console.error("PATCH /api/tours/[id] error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui status touring." },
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
    const [existing] = await db
      .select({ id: tours.id, created_by: tours.created_by })
      .from(tours)
      .where(eq(tours.id, tourId))
      .limit(1);

    if (!existing) {
      return NextResponse.json({ error: "Jadwal touring tidak ditemukan." }, { status: 404 });
    }
    if (existing.created_by !== currentUser.id && currentUser.role !== "admin") {
      return NextResponse.json(
        { error: "Hanya Pembuat Acara atau Admin yang dapat menghapus jadwal touring." },
        { status: 403 }
      );
    }

    await db.delete(tours).where(eq(tours.id, tourId));
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/tours/[id] error:", error);
    return NextResponse.json(
      { error: "Gagal menghapus jadwal touring." },
      { status: 500 }
    );
  }
}
