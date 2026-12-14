import bcrypt from "bcryptjs";
import crypto from "crypto";
import { eq } from "drizzle-orm";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { users } from "@/db/schema";

export const SESSION_COOKIE_NAME = "ludo_touring_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 14; // 14 hari

export interface SessionPayload {
  userId: number;
  email: string;
  name: string;
  role: string;
}

export interface SafeUser {
  id: number;
  name: string;
  username: string | null;
  email: string;
  motor_type: string;
  plate_number?: string | null;
  phone: string;
  role: string;
  default_tandem_mode?: string;
  default_tandem_user_id?: number | null;
  default_tandem_name?: string | null;
  tracking_token?: string | null;
  avatar_url?: string | null;
  created_at: Date;
}

export function generateTrackingToken(): string {
  return crypto.randomBytes(12).toString("hex");
}

function getJwtSecret(): Uint8Array {
  const secret = process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("NEXTAUTH_SECRET wajib diisi pada environment produksi.");
    }
    return new TextEncoder().encode("ludo-touring-local-dev-secret-key-min-32");
  }
  return new TextEncoder().encode(secret);
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function signSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({
    userId: payload.userId,
    email: payload.email,
    name: payload.name,
    role: payload.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(getJwtSecret());
}

export async function verifySessionToken(
  token: string
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    const userId = Number(payload.userId);
    if (!Number.isInteger(userId) || userId <= 0) return null;
    return {
      userId,
      email: String(payload.email ?? ""),
      name: String(payload.name ?? ""),
      role: String(payload.role ?? "member"),
    };
  } catch {
    return null;
  }
}

export function setSessionCookie(token: string) {
  cookies().set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export function clearSessionCookie() {
  cookies().set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export async function getCurrentUser(): Promise<SafeUser | null> {
  const token = cookies().get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const session = await verifySessionToken(token);
  if (!session) return null;

  const db = getDb();
  const [user] = await db
    .select({
      id: users.id,
      name: users.name,
      username: users.username,
      email: users.email,
      motor_type: users.motor_type,
      plate_number: users.plate_number,
      phone: users.phone,
      role: users.role,
      default_tandem_mode: users.default_tandem_mode,
      default_tandem_user_id: users.default_tandem_user_id,
      default_tandem_name: users.default_tandem_name,
      tracking_token: users.tracking_token,
      avatar_url: users.avatar_url,
      created_at: users.created_at,
    })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1);

  if (user && !user.tracking_token) {
    const freshToken = generateTrackingToken();
    await db
      .update(users)
      .set({ tracking_token: freshToken })
      .where(eq(users.id, user.id));
    return { ...user, tracking_token: freshToken };
  }

  return user ?? null;
}
