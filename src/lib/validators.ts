import { TOUR_ROLES, TOUR_STATUSES, type TourRole, type TourStatus } from "./constants";

export function cleanText(value: unknown, maxLength = 160): string {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\s+/g, " ").slice(0, maxLength);
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 180;
}

export function cleanPhone(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/[^0-9+-\s]/g, "").trim().slice(0, 24);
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
