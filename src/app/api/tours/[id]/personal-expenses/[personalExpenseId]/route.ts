import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { personalExpenses, tourParticipants } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { getTourAccessContext, loadTourFinance } from "@/lib/tourAccess";

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string; personalExpenseId: string } }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Silakan login terlebih dahulu." }, { status: 401 });
    }

    const tourId = Number(params.id);
    const itemId = Number(params.personalExpenseId);
    if (
      !Number.isInteger(tourId) ||
      tourId <= 0 ||
      !Number.isInteger(itemId) ||
      itemId <= 0
    ) {
      return NextResponse.json({ error: "Parameter tidak valid." }, { status: 400 });
    }

    const access = await getTourAccessContext(tourId, user);
    if (!access.found) {
      return NextResponse.json({ error: "Touring tidak ditemukan." }, { status: 404 });
    }

    const canManage =
      user.role === "admin" || access.myParticipant?.role === "Bendahara";
    if (!canManage) {
      return NextResponse.json(
        { error: "Hanya Admin atau Bendahara yang dapat mengedit pengeluaran pribadi." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const title = String(body.title ?? "").trim();
    const amount = Number(body.amount);
    const targetUserId = body.user_id !== undefined ? Number(body.user_id) : undefined;

    if (!title || title.length > 120) {
      return NextResponse.json(
        { error: "Keterangan pengeluaran wajib diisi (maks 120 karakter)." },
        { status: 400 }
      );
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json(
        { error: "Nominal harus lebih besar dari 0." },
        { status: 400 }
      );
    }

    const db = getDb();
    if (targetUserId !== undefined) {
      if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
        return NextResponse.json({ error: "Member tidak valid." }, { status: 400 });
      }
      const [memberRow] = await db
        .select({ id: tourParticipants.id })
        .from(tourParticipants)
        .where(
          and(
            eq(tourParticipants.tour_id, tourId),
            eq(tourParticipants.user_id, targetUserId),
            eq(tourParticipants.approval_status, "approved")
          )
        )
        .limit(1);
      if (!memberRow) {
        return NextResponse.json(
          { error: "Member belum terdaftar di touring ini." },
          { status: 400 }
        );
      }
    }

    const updated = await db
      .update(personalExpenses)
      .set({
        title,
        amount: Math.round(amount),
        ...(targetUserId !== undefined ? { user_id: targetUserId } : {}),
        updated_at: new Date(),
      })
      .where(
        and(
          eq(personalExpenses.id, itemId),
          eq(personalExpenses.tour_id, tourId)
        )
      )
      .returning({ id: personalExpenses.id });

    if (updated.length === 0) {
      return NextResponse.json(
        { error: "Data pengeluaran pribadi tidak ditemukan." },
        { status: 404 }
      );
    }

    const finance = await loadTourFinance(tourId);
    return NextResponse.json({ finance });
  } catch (err) {
    console.error("PATCH /api/tours/[id]/personal-expenses/[personalExpenseId] error:", err);
    return NextResponse.json(
      { error: "Gagal memperbarui pengeluaran pribadi." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: { id: string; personalExpenseId: string } }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Silakan login terlebih dahulu." }, { status: 401 });
    }

    const tourId = Number(params.id);
    const itemId = Number(params.personalExpenseId);
    if (
      !Number.isInteger(tourId) ||
      tourId <= 0 ||
      !Number.isInteger(itemId) ||
      itemId <= 0
    ) {
      return NextResponse.json({ error: "Parameter tidak valid." }, { status: 400 });
    }

    const access = await getTourAccessContext(tourId, user);
    if (!access.found) {
      return NextResponse.json({ error: "Touring tidak ditemukan." }, { status: 404 });
    }

    const canManage =
      user.role === "admin" || access.myParticipant?.role === "Bendahara";
    if (!canManage) {
      return NextResponse.json(
        { error: "Hanya Admin atau Bendahara yang dapat menghapus pengeluaran pribadi." },
        { status: 403 }
      );
    }

    const db = getDb();
    const deleted = await db
      .delete(personalExpenses)
      .where(
        and(
          eq(personalExpenses.id, itemId),
          eq(personalExpenses.tour_id, tourId)
        )
      )
      .returning({ id: personalExpenses.id });

    if (deleted.length === 0) {
      return NextResponse.json(
        { error: "Data pengeluaran pribadi tidak ditemukan." },
        { status: 404 }
      );
    }

    const finance = await loadTourFinance(tourId);
    return NextResponse.json({ finance });
  } catch (err) {
    console.error("DELETE /api/tours/[id]/personal-expenses/[personalExpenseId] error:", err);
    return NextResponse.json(
      { error: "Gagal menghapus pengeluaran pribadi." },
      { status: 500 }
    );
  }
}
