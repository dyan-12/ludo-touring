import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  username: text("username").unique(),
  email: text("email").notNull().unique(),
  password_hash: text("password_hash").notNull(),
  motor_type: text("motor_type").notNull(),
  plate_number: text("plate_number"),
  phone: text("phone").notNull(),
  role: text("role").notNull().default("member"),
  default_tandem_mode: text("default_tandem_mode").notNull().default("solo"),
  default_tandem_user_id: integer("default_tandem_user_id"),
  default_tandem_name: text("default_tandem_name"),
  last_seen_at: timestamp("last_seen_at", { withTimezone: true }),
  last_map_at: timestamp("last_map_at", { withTimezone: true }),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  tracking_token: text("tracking_token").unique(),
  avatar_url: text("avatar_url"),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const tours = pgTable("tours", {
  id: serial("id").primaryKey(),
  tour_code: text("tour_code").notNull().unique(),
  title: text("title").notNull(),
  date: timestamp("date", { withTimezone: true }).notNull(),
  meeting_point: text("meeting_point").notNull(),
  destination: text("destination").notNull(),
  dest_lat: doublePrecision("dest_lat"),
  dest_lng: doublePrecision("dest_lng"),
  meeting_lat: doublePrecision("meeting_lat"),
  meeting_lng: doublePrecision("meeting_lng"),
  return_mode: boolean("return_mode").notNull().default(false),
  distance_km: integer("distance_km").notNull(),
  status: text("status").notNull().default("upcoming"),
  created_by: integer("created_by")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const tourParticipants = pgTable(
  "tour_participants",
  {
    id: serial("id").primaryKey(),
    tour_id: integer("tour_id")
      .notNull()
      .references(() => tours.id, { onDelete: "cascade" }),
    user_id: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("Member"),
    approval_status: text("approval_status").notNull().default("approved"), // "pending" | "approved" | "rejected"
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    is_sos: boolean("is_sos").notNull().default(false),
    sos_message: text("sos_message"),
    tandem_mode: text("tandem_mode").notNull().default("solo"),
    tandem_user_id: integer("tandem_user_id"),
    tandem_name: text("tandem_name"),
    tandem_motor: text("tandem_motor"),
    updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    tourUserUnique: uniqueIndex("tour_participants_tour_user_idx").on(
      table.tour_id,
      table.user_id
    ),
  })
);

export const expenses = pgTable("expenses", {
  id: serial("id").primaryKey(),
  tour_id: integer("tour_id")
    .notNull()
    .references(() => tours.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  amount: integer("amount").notNull(),
  paid_by: integer("paid_by")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const participationPayments = pgTable("participation_payments", {
  id: serial("id").primaryKey(),
  tour_id: integer("tour_id")
    .notNull()
    .references(() => tours.id, { onDelete: "cascade" }),
  from_user_id: integer("from_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  to_user_id: integer("to_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  amount: integer("amount").notNull(),
  note: text("note"),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const personalExpenses = pgTable("personal_expenses", {
  id: serial("id").primaryKey(),
  tour_id: integer("tour_id")
    .notNull()
    .references(() => tours.id, { onDelete: "cascade" }),
  user_id: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  amount: integer("amount").notNull(),
  created_by: integer("created_by")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updated_at: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const passwordResetOtps = pgTable("password_reset_otps", {
  id: serial("id").primaryKey(),
  user_id: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  channel: text("channel").notNull(), // "email" | "whatsapp"
  otp_hash: text("otp_hash").notNull(),
  expires_at: timestamp("expires_at", { withTimezone: true }).notNull(),
  used_at: timestamp("used_at", { withTimezone: true }),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export type UserRecord = typeof users.$inferSelect;
export type TourRecord = typeof tours.$inferSelect;
export type TourParticipantRecord = typeof tourParticipants.$inferSelect;
export type ExpenseRecord = typeof expenses.$inferSelect;
export type ParticipationPaymentRecord = typeof participationPayments.$inferSelect;
export type PersonalExpenseRecord = typeof personalExpenses.$inferSelect;
export type PasswordResetOtpRecord = typeof passwordResetOtps.$inferSelect;
