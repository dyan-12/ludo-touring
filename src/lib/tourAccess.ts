import { and, asc, desc, eq } from "drizzle-orm";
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

const ONLINE_WINDOW_MS = 180 * 1000;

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

export async function loadTourParticipantsDetailed(tourId: number) {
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
      updated_at: tourParticipants.updated_at,
      name: users.name,
      motor_type: users.motor_type,
      phone: users.phone,
      avatar_url: users.avatar_url,
      last_seen_at: users.last_seen_at,
      last_map_at: users.last_map_at,
    })
    .from(tourParticipants)
    .innerJoin(users, eq(tourParticipants.user_id, users.id))
    .where(eq(tourParticipants.tour_id, tourId))
    .orderBy(asc(tourParticipants.id));

  const enriched = rows.map((row) => ({
    id: row.id,
    tour_id: row.tour_id,
    user_id: row.user_id,
    role: row.role,
    approval_status: row.approval_status,
    lat: row.lat,
    lng: row.lng,
    is_sos: row.is_sos,
    sos_message: row.sos_message,
    updated_at: row.updated_at,
    name: row.name,
    motor_type: row.motor_type,
    phone: row.phone,
    avatar_url: row.avatar_url,
    is_online: isParticipantOnline({
      last_seen_at: row.last_seen_at,
      last_map_at: row.last_map_at,
      updated_at: row.updated_at,
    }),
  }));

  return {
    approved: enriched.filter((p) => p.approval_status === "approved"),
    pending: enriched.filter((p) => p.approval_status === "pending"),
  };
}

export async function loadTourFinance(tourId: number) {
  const db = getDb();
  const { approved } = await loadTourParticipantsDetailed(tourId);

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
