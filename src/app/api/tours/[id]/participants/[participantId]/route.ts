import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { tourParticipants, tours } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { loadTourParticipantsDetailed } from "@/lib/tourAccess";
import { cleanText, isValidTourRole, parsePositiveInt } from "@/lib/validators";

export const dynamic = "force-dynamic";

const APPROVAL_STATUSES = ["pending", "approved", "rejected"] as const;
const TANDEM_MODES = ["solo", "member", "custom"] as const;

export async function PATCH(
  req: Request,
  { params }: { params: { id: string; participantId: string } }
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "Silakan login terlebih dahulu." }, { status: 401 });
    }

    const tourId = parsePositiveInt(params.id);
    const participantId = parsePositiveInt(params.participantId);
    if (!tourId || !participantId) {
      return NextResponse.json({ error: "Parameter tidak valid." }, { status: 400 });
    }

    const body = await req.json();
    const hasRoleOrApprovalPatch =
      body?.role !== undefined || body?.approval_status !== undefined;
    const hasTandemPatch = body?.tandem_mode !== undefined;

    if (!hasRoleOrApprovalPatch && !hasTandemPatch) {
      return NextResponse.json({ error: "Tidak ada perubahan yang dikirim." }, { status: 400 });
    }

    const db = getDb();
    const [tour] = await db
      .select({ id: tours.id, created_by: tours.created_by })
      .from(tours)
      .where(eq(tours.id, tourId))
      .limit(1);

    if (!tour) {
      return NextResponse.json({ error: "Jadwal touring tidak ditemukan." }, { status: 404 });
    }

    const [targetParticipant] = await db
      .select()
      .from(tourParticipants)
      .where(
        and(
          eq(tourParticipants.id, participantId),
          eq(tourParticipants.tour_id, tourId)
        )
      )
      .limit(1);

    if (!targetParticipant) {
      return NextResponse.json(
        { error: "Peserta tidak ditemukan di touring ini." },
        { status: 404 }
      );
    }

    const isCreatorOrAdmin =
      tour.created_by === currentUser.id || currentUser.role === "admin";
    const isSelf = targetParticipant.user_id === currentUser.id;

    if (hasRoleOrApprovalPatch && !isCreatorOrAdmin) {
      return NextResponse.json(
        { error: "Hanya Pembuat Acara atau Admin yang berhak memverifikasi / mengubah peran." },
        { status: 403 }
      );
    }

    if (hasTandemPatch && !isCreatorOrAdmin && !isSelf) {
      return NextResponse.json(
        { error: "Anda hanya dapat mengatur boncengan milik sendiri atau sebagai Admin." },
        { status: 403 }
      );
    }

    const updateFields: {
      role?: string;
      approval_status?: string;
      tandem_mode?: string;
      tandem_user_id?: number | null;
      tandem_name?: string | null;
      tandem_motor?: string | null;
      updated_at: Date;
    } = {
      updated_at: new Date(),
    };

    if (body?.role !== undefined) {
      if (!isValidTourRole(body.role)) {
        return NextResponse.json({ error: "Peran rombongan tidak valid." }, { status: 400 });
      }
      updateFields.role = body.role;
    }

    if (body?.approval_status !== undefined) {
      if (
        typeof body.approval_status !== "string" ||
        !(APPROVAL_STATUSES as readonly string[]).includes(body.approval_status)
      ) {
        return NextResponse.json(
          { error: "Status verifikasi tidak valid." },
          { status: 400 }
        );
      }
      updateFields.approval_status = body.approval_status;
    }

    if (hasTandemPatch) {
      const mode = String(body.tandem_mode);
      if (!(TANDEM_MODES as readonly string[]).includes(mode)) {
        return NextResponse.json(
          { error: "Mode boncengan tidak valid." },
          { status: 400 }
        );
      }
      updateFields.tandem_mode = mode;

      if (mode === "solo") {
        updateFields.tandem_user_id = null;
        updateFields.tandem_name = null;
        updateFields.tandem_motor = null;
      } else if (mode === "member") {
        const partnerId = parsePositiveInt(body?.tandem_user_id);
        if (!partnerId || partnerId === targetParticipant.user_id) {
          return NextResponse.json(
            { error: "Pilih member pasangan boncengan yang valid." },
            { status: 400 }
          );
        }
        updateFields.tandem_user_id = partnerId;
        updateFields.tandem_name = null;
        updateFields.tandem_motor = cleanText(body?.tandem_motor, 120) || null;
      } else {
        const customName = cleanText(body?.tandem_name, 80);
        if (!customName) {
          return NextResponse.json(
            { error: "Ketik nama pasangan boncengan terlebih dahulu." },
            { status: 400 }
          );
        }
        updateFields.tandem_user_id = null;
        updateFields.tandem_name = customName;
        updateFields.tandem_motor = cleanText(body?.tandem_motor, 120) || null;
      }
    }

    const [updated] = await db
      .update(tourParticipants)
      .set(updateFields)
      .where(
        and(
          eq(tourParticipants.id, participantId),
          eq(tourParticipants.tour_id, tourId)
        )
      )
      .returning();

    const { approved } = await loadTourParticipantsDetailed(tourId);
    return NextResponse.json({ participant: updated, participants: approved });
  } catch (error) {
    console.error("PATCH participant error:", error);
    return NextResponse.json(
      { error: "Gagal memperbarui data peserta." },
      { status: 500 }
    );
  }
}
