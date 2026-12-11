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
  phone: text("phone").notNull(),
  role: text("role").notNull().default("member"),
  last_seen_at: timestamp("last_seen_at", { withTimezone: true }),
  last_map_at: timestamp("last_map_at", { withTimezone: true }),
  tracking_token: text("tracking_token").unique(),
  created_at: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const tours = pgTable("tours", {
  id: serial("id").primaryKey(),
  tour_code: text("tour_code").notNull().unique(),
  title: text("title").notNull(),
  date: timestamp("date", { withTimezone: true }).notNull(),
  meeting_point: text("meeting_point").notNull(),
  destination: text("destination").notNull(),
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
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    is_sos: boolean("is_sos").notNull().default(false),
    sos_message: text("sos_message"),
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
export type PasswordResetOtpRecord = typeof passwordResetOtps.$inferSelect;
