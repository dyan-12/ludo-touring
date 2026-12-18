import { and, asc, desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb } from "@/db";
import {
  expenses,
  participationPayments,
  personalExpenses,
  tourParticipants,
  tours,
  users,
} from "@/db/schema";
import type { SafeUser } from "./auth";
import { calculateSettlement } from "./settlements";

export const ONLINE_WINDOW_MS = 15 * 60 * 1000;

export function isParticipantOnline(params: {
  last_seen_at: Date | string | null;
  last_map_at: Date | string | null;
  updated_at: Date | string | null;
}): boolean {
  const nowMs = Date.now();
  const candidates = [
    params.last_seen_at,
    params.last_map_at,
    params.updated_at,
  ];
  for (const ts of candidates) {
    if (!ts) continue;
    const ms = new Date(ts).getTime();
    if (!Number.isNaN(ms) && nowMs - ms <= ONLINE_WINDOW_MS) {
      return true;
    }
  }
  return false;
}

export async function getTourAccessContext(tourId: number, user: SafeUser) {
  const db = getDb();
  const [tour] = await db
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
    .where(eq(tours.id, tourId))
    .limit(1);

  if (!tour) {
    return { found: false as const };
  }

  const [myParticipant] = await db
    .select()
    .from(tourParticipants)
    .where(
      and(
        eq(tourParticipants.tour_id, tourId),
        eq(tourParticipants.user_id, user.id)
      )
    )
    .limit(1);

  const isCreatorOrAdmin =
    user.role === "admin" || tour.created_by === user.id;
  const isApprovedMember = myParticipant?.approval_status === "approved";
  const allowed = isCreatorOrAdmin || isApprovedMember;

  return {
    found: true as const,
    tour,
    myParticipant: myParticipant ?? null,
    isCreatorOrAdmin,
    isApprovedMember,
    allowed,
  };
}

export async function loadTourParticipantsDetailed(
  tourId: number,
  options?: { includeAvatars?: boolean }
) {
  const includeAvatars = options?.includeAvatars !== false;
  const db = getDb();
  const rows = await db
    .select({
      id: tourParticipants.id,
      tour_id: tourParticipants.tour_id,
      user_id: tourParticipants.user_id,
      role: tourParticipants.role,
      approval_status: tourParticipants.approval_status,
      lat: tourParticipants.lat,
      lng: tourParticipants.lng,
      is_sos: tourParticipants.is_sos,
      sos_message: tourParticipants.sos_message,
      tandem_mode: tourParticipants.tandem_mode,
      tandem_user_id: tourParticipants.tandem_user_id,
      tandem_name: tourParticipants.tandem_name,
      tandem_motor: tourParticipants.tandem_motor,
      updated_at: tourParticipants.updated_at,
      name: users.name,
      motor_type: users.motor_type,
      plate_number: users.plate_number,
      phone: users.phone,
      avatar_url: includeAvatars ? users.avatar_url : sql<string | null>`null`,
      last_seen_at: users.last_seen_at,
      last_map_at: users.last_map_at,
      user_lat: users.lat,
      user_lng: users.lng,
      default_tandem_mode: users.default_tandem_mode,
      default_tandem_user_id: users.default_tandem_user_id,
      default_tandem_name: users.default_tandem_name,
    })
    .from(tourParticipants)
    .innerJoin(users, eq(tourParticipants.user_id, users.id))
    .where(eq(tourParticipants.tour_id, tourId))
    .orderBy(asc(tourParticipants.id));

  // Siapkan lookup user terdaftar bila pasangan default/per-tour adalah member terdaftar
  const allUsersRows = await db
    .select({
      id: users.id,
      name: users.name,
      motor_type: users.motor_type,
      plate_number: users.plate_number,
      avatar_url: includeAvatars ? users.avatar_url : sql<string | null>`null`,
      lat: users.lat,
      lng: users.lng,
      last_seen_at: users.last_seen_at,
      last_map_at: users.last_map_at,
    })
    .from(users);

  const userDirMap = new Map<number, (typeof allUsersRows)[number]>();
  for (const u of allUsersRows) {
    userDirMap.set(u.id, u);
  }

  const baseEnriched = rows.map((row) => {
    const rawOnline = isParticipantOnline({
      last_seen_at: row.last_seen_at,
      last_map_at: row.last_map_at,
      updated_at: row.updated_at,
    });
    const resolvedMode =
      row.tandem_mode && row.tandem_mode !== "solo"
        ? row.tandem_mode
        : row.default_tandem_mode || "solo";
    const resolvedPartnerId =
      row.tandem_mode !== "solo"
        ? row.tandem_user_id
        : row.default_tandem_user_id;
    const resolvedCustomName =
      row.tandem_mode !== "solo"
        ? row.tandem_name
        : row.default_tandem_name;
    const defaultMotorWithPlate = row.plate_number
      ? `${row.motor_type} Plat ${row.plate_number}`
      : row.motor_type;
    const resolvedMotor =
      row.tandem_motor && row.tandem_motor.trim()
        ? row.tandem_motor.trim()
        : defaultMotorWithPlate;

    return {
      id: row.id,
      tour_id: row.tour_id,
      user_id: row.user_id,
      role: row.role,
      approval_status: row.approval_status,
      lat: row.lat ?? row.user_lat ?? null,
      lng: row.lng ?? row.user_lng ?? null,
      is_sos: row.is_sos,
      sos_message: row.sos_message,
      updated_at: row.updated_at,
      name: row.name,
      motor_type: row.motor_type,
      plate_number: row.plate_number,
      phone: row.phone,
      avatar_url: row.avatar_url,
      last_seen_at: row.last_seen_at,
      last_map_at: row.last_map_at,
      is_online: rawOnline,
      raw_online: rawOnline,
      tandem_mode: resolvedMode,
      tandem_user_id: resolvedPartnerId ?? null,
      tandem_name: resolvedCustomName ?? null,
      tandem_motor: resolvedMotor,
    };
  });

  // Hubungkan pasangan mutual (misal A pilih B -> B juga terhubung dengan A)
  const byUserId = new Map<number, (typeof baseEnriched)[number]>();
  for (const item of baseEnriched) {
    if (item.approval_status === "approved") {
      byUserId.set(item.user_id, item);
    }
  }

  const finalEnriched = baseEnriched.map((item) => {
    let partnerUserId =
      item.tandem_mode === "member" ? item.tandem_user_id : null;
    let effectiveMode = item.tandem_mode;

    if (!partnerUserId && item.approval_status === "approved") {
      for (const other of baseEnriched) {
        if (
          other.approval_status === "approved" &&
          other.user_id !== item.user_id &&
          other.tandem_mode === "member" &&
          other.tandem_user_id === item.user_id
        ) {
          partnerUserId = other.user_id;
          effectiveMode = "member";
          break;
        }
      }
    }

    let partnerName: string | null =
      effectiveMode === "custom" ? item.tandem_name : null;
    let partnerAvatar: string | null = null;
    let partnerOnline = false;
    let effectiveLat = item.lat;
    let effectiveLng = item.lng;
    let effectiveOnline = item.raw_online;
    let tandemViaOnlinePartner = false;
    let effectiveUpdatedAt = item.updated_at;
    let motorLabel = item.tandem_motor;

    if (effectiveMode === "member" && partnerUserId && partnerUserId !== item.user_id) {
      const partnerInTour = byUserId.get(partnerUserId);
      const partnerDir = userDirMap.get(partnerUserId);
      if (partnerInTour) {
        partnerName = partnerInTour.name;
        partnerAvatar = partnerInTour.avatar_url ?? null;
        partnerOnline = partnerInTour.raw_online;

        if (!motorLabel || motorLabel === item.motor_type) {
          if (partnerInTour.tandem_motor) {
            motorLabel = partnerInTour.tandem_motor;
          }
        }

        const pLat = partnerInTour.lat;
        const pLng = partnerInTour.lng;
        const iTs = new Date(item.updated_at).getTime();
        const pTs = new Date(partnerInTour.updated_at).getTime();

        // Jika salah satu offline, ikuti radar & lokasi pasangan yang online
        if (!item.raw_online && partnerInTour.raw_online) {
          effectiveOnline = true;
          tandemViaOnlinePartner = true;
          if (pLat !== null && pLng !== null) {
            effectiveLat = pLat;
            effectiveLng = pLng;
            effectiveUpdatedAt = partnerInTour.updated_at;
          }
        } else if (item.raw_online && !partnerInTour.raw_online) {
          effectiveOnline = true;
        } else if (pLat !== null && pLng !== null && (effectiveLat === null || pTs > iTs)) {
          effectiveLat = pLat;
          effectiveLng = pLng;
          effectiveUpdatedAt = partnerInTour.updated_at;
        }
      } else if (partnerDir) {
        partnerName = partnerDir.name;
        partnerAvatar = partnerDir.avatar_url ?? null;
        const dirOnline = isParticipantOnline({
          last_seen_at: partnerDir.last_seen_at,
          last_map_at: partnerDir.last_map_at,
          updated_at: partnerDir.last_seen_at,
        });
        partnerOnline = dirOnline;
        if (!item.raw_online && dirOnline) {
          effectiveOnline = true;
          tandemViaOnlinePartner = true;
          if (partnerDir.lat !== null && partnerDir.lng !== null) {
            effectiveLat = partnerDir.lat;
            effectiveLng = partnerDir.lng;
          }
        }
      }
    }

    return {
      id: item.id,
      tour_id: item.tour_id,
      user_id: item.user_id,
      role: item.role,
      approval_status: item.approval_status,
      lat: effectiveLat,
      lng: effectiveLng,
      is_sos: item.is_sos,
      sos_message: item.sos_message,
      updated_at: effectiveUpdatedAt,
      name: item.name,
      motor_type: item.motor_type,
      plate_number: item.plate_number,
      phone: item.phone,
      avatar_url: item.avatar_url,
      is_online: effectiveOnline,
      raw_online: item.raw_online,
      tandem_mode: effectiveMode,
      tandem_user_id: partnerUserId,
      tandem_name: partnerName,
      tandem_partner_avatar: partnerAvatar,
      tandem_partner_online: partnerOnline,
      tandem_motor: motorLabel,
      tandem_via_partner: tandemViaOnlinePartner,
    };
  });

  return {
    approved: finalEnriched.filter((p) => p.approval_status === "approved"),
    pending: finalEnriched.filter((p) => p.approval_status === "pending"),
  };
}

export async function loadTourFinance(tourId: number) {
  const db = getDb();
  const { approved } = await loadTourParticipantsDetailed(tourId, {
    includeAvatars: false,
  });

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

  const fromUser = alias(users, "from_user");
  const toUser = alias(users, "to_user");

  const contributionRows = await db
    .select({
      id: participationPayments.id,
      tour_id: participationPayments.tour_id,
      from_user_id: participationPayments.from_user_id,
      to_user_id: participationPayments.to_user_id,
      from_name: fromUser.name,
      to_name: toUser.name,
      amount: participationPayments.amount,
      note: participationPayments.note,
      created_at: participationPayments.created_at,
    })
    .from(participationPayments)
    .innerJoin(fromUser, eq(participationPayments.from_user_id, fromUser.id))
    .innerJoin(toUser, eq(participationPayments.to_user_id, toUser.id))
    .where(eq(participationPayments.tour_id, tourId))
    .orderBy(desc(participationPayments.created_at), desc(participationPayments.id));

  const memberUser = alias(users, "member_user");
  const creatorUser = alias(users, "creator_user");

  const personalExpenseRows = await db
    .select({
      id: personalExpenses.id,
      tour_id: personalExpenses.tour_id,
      user_id: personalExpenses.user_id,
      member_name: memberUser.name,
      member_phone: memberUser.phone,
      member_motor: memberUser.motor_type,
      title: personalExpenses.title,
      amount: personalExpenses.amount,
      created_by: personalExpenses.created_by,
      created_by_name: creatorUser.name,
      created_at: personalExpenses.created_at,
      updated_at: personalExpenses.updated_at,
    })
    .from(personalExpenses)
    .innerJoin(memberUser, eq(personalExpenses.user_id, memberUser.id))
    .innerJoin(creatorUser, eq(personalExpenses.created_by, creatorUser.id))
    .where(eq(personalExpenses.tour_id, tourId))
    .orderBy(desc(personalExpenses.created_at), desc(personalExpenses.id));

  const settlement = calculateSettlement(
    approved.map((p) => ({
      user_id: p.user_id,
      name: p.name,
      motor_type: p.motor_type,
      phone: p.phone,
    })),
    expenseRows,
    contributionRows
  );

  return {
    expenses: expenseRows,
    contributions: contributionRows,
    personal_expenses: personalExpenseRows,
    settlement,
  };
}
