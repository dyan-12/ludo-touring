import { TOUR_ROLES, TOUR_STATUSES, type TourRole, type TourStatus } from "./constants";

export function cleanText(value: unknown, maxLength = 160): string {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\s+/g, " ").slice(0, maxLength);
}

export function cleanUsername(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 30);
}

export function isValidUsername(username: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{2,29}$/.test(username);
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 180;
}

export function cleanPhone(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/[^0-9+-\s]/g, "").trim().slice(0, 24);
}

/**
 * Menghasilkan variasi nomor HP Indonesia (08..., 628..., +628...) untuk pencocokan login & OTP WhatsApp.
 */
export function getPhoneVariants(raw: string): string[] {
  const digits = raw.replace(/[^0-9]/g, "");
  if (digits.length < 8) return [];
  const variants = new Set<string>([raw.trim(), digits]);

  if (digits.startsWith("0")) {
    const rest = digits.slice(1);
    variants.add(`62${rest}`);
    variants.add(`+62${rest}`);
  } else if (digits.startsWith("62")) {
    const rest = digits.slice(2);
    variants.add(`0${rest}`);
    variants.add(`+${digits}`);
  }
  return Array.from(variants);
}

export function normalizeWhatsAppTarget(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, "");
  if (digits.startsWith("0")) return `62${digits.slice(1)}`;
  return digits;
}

export function isValidTourRole(role: unknown): role is TourRole {
  return typeof role === "string" && (TOUR_ROLES as readonly string[]).includes(role);
}

export function isValidTourStatus(status: unknown): status is TourStatus {
  return typeof status === "string" && (TOUR_STATUSES as readonly string[]).includes(status);
}

export function parsePositiveInt(value: unknown): number | null {
  const num = Number(value);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num <= 0) return null;
  return num;
}

export function parseCoordinate(
  value: unknown,
  min: number,
  max: number
): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Number(num.toFixed(6));
}

export function isNonZeroCoordinatePair(
  lat: number | null,
  lng: number | null
): boolean {
  if (lat === null || lng === null) return false;
  return !(Math.abs(lat) < 0.00001 && Math.abs(lng) < 0.00001);
}
